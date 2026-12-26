import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
    baseSites,
    corpseSettings,
    fireTower,
    foresterHouse,
    initialGroundItem,
    supplyChest,
    workshopCrate,
} from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isPickupSnapshot,
    isTakeDryingRackCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    advanceWetness,
    foresterRackId,
    isPositionVisible,
    removeGutter,
    resolveMovement,
    stationGutterId,
    takeDryingRack,
    transferChestItem,
    transferWeapon,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/src/saved-chunk-loot.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';
import { SoloWorldStore } from '../../apps/server/src/solo-world-store.ts';

const { fork, clearing, woodpile, porch, rack } = foresterHouse;
const playerId = 'solo';
const itemId = 'forester-rack:1';
const command = { type: 'take-drying-rack', protocolVersion, inventoryVersion, itemId };
const firstRack = { kind: 'dryingRack', itemId } as const;
const isRack = ({ item }: ItemLocation) => item.kind === firstRack.kind;
const snapshot = (position: WorldPosition = rack, owner = playerId) =>
    createMovementSnapshot(
        'world',
        1,
        {
            playerId: owner,
            position,
            stamina: 1,
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
        },
        null,
    );

const starter = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
const equipped = (locations: readonly ItemLocation[], owner: string) =>
    transferWeapon({ type: 'equip-weapon', locations, playerId: owner, itemId: owner + ':axe' });
const makeRoom = (locations: readonly ItemLocation[], owner: string): readonly ItemLocation[] =>
    equipped(locations, owner).map(location =>
        location.type === 'container' && location.item.kind === 'crowbar'
            ? { ...location, cell: { column: 0, row: 2 } }
            : location,
    );
const ready = makeRoom(starter, playerId);
const take = (locations: readonly ItemLocation[]) =>
    takeDryingRack({ locations, playerId, itemId });

test('both trails, the old sign and the original v1 loot remain walkable in both directions', () => {
    expect(fireTower.destinations[1].position).toEqual({ xMeters: -304, yMeters: 205 });
    const chunks = loadWorldChunks({ positions: [rack], previousChunks: [] });
    const chunk = chunks.find(part => part.chunkX === -5 && part.chunkY === 3);
    if (!chunk) throw new Error('Missing forester chunk');

    const loot = generateChunkLoot(chunk);
    expect(loot).toMatchObject([
        {
            kind: 'knife',
            itemId: 'chunk-loot-v1:-5:3:weapon',
            position: { xMeters: -330, yMeters: 184 },
        },
        {
            kind: 'ammo9mm',
            itemId: 'chunk-loot-v1:-5:3:ammo',
            quantity: 8,
            position: { xMeters: -330, yMeters: 186 },
        },
    ]);
    const { obstacles } = chunk;
    const sign = foresterHouse.position;
    for (const route of [
        [sign, fork, clearing, rack],
        [fork, woodpile, porch, rack],
        [
            sign,
            woodpile,
            porch,
            { xMeters: -330, yMeters: 205 },
            ...loot.map(item => item.position),
        ],
    ]) {
        for (const [index, to] of route.entries()) {
            const from = route[index - 1];
            if (from === undefined) continue;

            expect(resolveMovement(from, to, obstacles)).toEqual(to);
            expect(resolveMovement(to, from, obstacles)).toEqual(from);
        }
    }

    const light = { phase: 'night', target: rack, obstacles } as const;
    expect(isPositionVisible({ ...light, observer: porch })).toBe(false);
    expect(
        isPositionVisible({
            ...light,
            observer: porch,
            flashlight: { angleRadians: -Math.PI / 2 },
        }),
    ).toBe(true);
    expect(
        isPositionVisible({
            ...light,
            observer: { ...rack, yMeters: 196.6 },
            flashlight: { angleRadians: Math.PI / 2 },
        }),
    ).toBe(false);
});

test('the canopy is dry right up to its edge and joins the floor without a gap', () => {
    const rain = (position: WorldPosition) =>
        advanceWetness({ position, weather: 'rain', wetnessMs: 12_000, elapsedWorldMs: 3000 });
    expect(rain(woodpile)).toBe(6000);
    expect(rain({ ...woodpile, xMeters: -306.99 })).toBe(15_000);
    expect(rain({ ...porch, yMeters: 202.5 })).toBe(6000);
    expect(rain({ ...porch, yMeters: 206.51 })).toBe(15_000);
    expect(rain(rack)).toBe(6000);
    expect(rain(fork)).toBe(15_000);
});

test('the host enforces wall, reach, life, carry budget and a contiguous square', () => {
    const attempt = (position: WorldPosition, locations = ready, health = 100) => {
        const pickup = new LocalWorldPickup(locations);
        pickup.receiveSupplyUse('a', command);
        pickup.step(new Map([['a', snapshot(position)]]), () => health);

        return pickup.takePendingSave();
    };

    expect(attempt({ ...rack, yMeters: 196.6 })).toBeNull();
    expect(attempt({ ...rack, yMeters: 199.51 })).toBeNull();
    expect(attempt(rack, ready, 0)).toBeNull();
    expect(attempt(rack, equipped(starter, playerId))).toBeNull();
    const heavy = starter.map(location =>
        location.type === 'container' && location.cell.column > 1
            ? { ...location, cell: { column: location.cell.column - 2, row: 2 } }
            : location,
    );
    expect(attempt(rack, heavy)).toBeNull();
    expect(attempt({ ...rack, yMeters: 199.5 })?.filter(isRack)).toEqual([
        { type: 'container', item: firstRack, playerId, cell: { column: 2, row: 0 } },
    ]);
});

test('the rack and the gutter have independent, validated identities across saves and snapshots', () => {
    const state = snapshot();
    const pickup = new LocalWorldPickup(ready);
    const before = pickup.snapshot(state);
    expect(isPickupSnapshot(before)).toBe(true);
    expect(before.foresterRackId).toBe(itemId);
    expect(pickup.snapshot(snapshot(fireTower.position))).not.toHaveProperty('foresterRackId');
    expect(new LocalWorldPickup().snapshot(state)).not.toHaveProperty('foresterRackId');
    expect(isTakeDryingRackCommand(command)).toBe(true);
    expect(isTakeDryingRackCommand({ ...command, inventoryVersion: 0 })).toBe(false);
    for (const id of [
        'forester-rack:0',
        'forester-rack:01',
        'forester-rack:9007199254740992',
        'station-gutter:1',
        42,
    ]) {
        expect(isTakeDryingRackCommand({ ...command, itemId: id })).toBe(false);
        expect(isPickupSnapshot({ ...before, foresterRackId: id })).toBe(false);
    }

    const carried = take(ready);
    const owner = new LocalWorldPickup(carried);
    const after = owner.snapshot(state);
    expect(isPickupSnapshot(after)).toBe(true);
    expect(isPickupSnapshot({ ...after, foresterRackId: 'forester-rack:2' })).toBe(false);
    expect(
        isPickupSnapshot({
            ...before,
            foresterRackId: null,
            groundItem: { ...firstRack, position: rack },
        }),
    ).toBe(false);
    const legacy = owner.snapshot(state, { supportsDryingRack: false });
    expect(legacy).not.toHaveProperty('foresterRackId');
    expect(legacy.items).toEqual(before.items);
    expect(owner.weightGrams(playerId)).toBe(2300);

    const restore = (rows: readonly unknown[]) => readSavedItems(JSON.stringify(rows), playerId);
    const both = removeGutter({ locations: carried, playerId, itemId: 'station-gutter:1' });
    expect(stationGutterId(restore(both))).toBeNull();
    expect(foresterRackId(restore(both))).toBeNull();
    const expired = { type: 'expired', item: { ...firstRack, itemId: 'forester-rack:2' } } as const;
    expect(() => restore([...carried, expired])).toThrow('invalid item');
    expect(() => restore([...starter.slice(1), expired])).toThrow('invalid item');
    expect(() =>
        restore([...starter, { ...expired, item: { ...firstRack, itemId: 'station-gutter:1' } }]),
    ).toThrow('invalid item');
    expect(() => restore([...starter, { ...expired, storageId: workshopCrate.id }])).toThrow(
        'invalid item',
    );
});

test('storage at the workshop or the base keeps the hooks empty while the owner is away', () => {
    const { id: siteId, chestSlots } = baseSites[0];
    const wood = (batch: number, index: number) => ({
        kind: 'plank' as const,
        itemId: `deadwood:restock:${String(batch)}:plank:${String(index)}`,
    });
    const structures: ItemLocation[] = [1, 2].flatMap(index => [
        { type: 'foundation' as const, siteId, item: wood(1, index) },
        { type: 'chest' as const, siteId, slot: 'west' as const, item: wood(2, index) },
    ]);
    const target = {
        player: snapshot(chestSlots[0].position).player,
        siteId,
        slot: 'west' as const,
        itemId,
    };
    const stored = transferChestItem({
        ...target,
        type: 'store-in-chest',
        locations: [...structures, ...take(ready)],
    });
    const chest = readSavedItems(JSON.stringify(stored), playerId);
    expect(chest.filter(isRack)).toEqual([
        { type: 'storage', storageId: supplyChest.id, item: firstRack },
    ]);
    expect(take(chest)).toBe(chest);
    const carried = transferChestItem({ ...target, type: 'take-from-chest', locations: chest });
    const loot = chunkLootForKey('-1,0');
    const pickup = new LocalWorldPickup([...carried, ...loot.map(initialChunkLootLocation)]);
    const atCrate = snapshot(workshopCrate.position);
    pickup.receiveStoreItem('a', { ...command, type: 'store-item', storageId: workshopCrate.id });
    pickup.step(new Map([['a', atCrate]]));
    const crate = readSavedItems(JSON.stringify(pickup.takePendingSave()), playerId, loot);
    expect(crate.filter(isRack)).toEqual([
        { type: 'storage', storageId: workshopCrate.id, item: firstRack },
    ]);
    expect(take(crate)).toBe(crate);
    pickup.confirmSave();
    expect(pickup.snapshot(atCrate).storage?.items).toContainEqual(firstRack);
    expect(
        pickup.snapshot(atCrate, { supportsDryingRack: false }).storage?.items,
    ).not.toContainEqual(firstRack);
    expect(pickup.snapshot(snapshot()).foresterRackId).toBeNull();
});

test.each([false, true])(
    'commit a single rack for two tabs, including a queued repeat (failure: %s)',
    failure => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-rack-'));
        const path = join(directory, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const owner = seed.initialWorld.playerId;
        const locations = [
            ...makeRoom(seed.initialItemLocations, owner),
            ...chunkLootForKey('-5,3').map(initialChunkLootLocation),
        ];
        seed.saveCombat(seed.initialCombat, locations, rack);
        seed.close();
        if (failure) {
            const db = new DatabaseSync(path);
            db.exec(
                "CREATE TRIGGER reject_rack BEFORE UPDATE OF item_location ON solo_world BEGIN SELECT RAISE(ABORT, 'rack failure'); END",
            );
            db.close();
        }

        const store = new SoloWorldStore(path);
        try {
            expect(store.initialItemLocations).toEqual(locations);
            expect(store.initialWorld.position).toEqual(rack);
            const state = snapshot(rack, owner);
            const sessions = new Map([
                ['a', state],
                ['b', state],
            ]);
            const pickup = new LocalWorldPickup(store.initialItemLocations);
            for (const tab of sessions.keys()) pickup.receiveSupplyUse(tab, command);

            pickup.step(sessions);
            const next = pickup.takePendingSave();
            if (!next) throw new Error('Missing rack commit');

            expect(next.filter(isRack)).toMatchObject([{ type: 'container', item: firstRack }]);
            pickup.receiveSupplyUse('a', command);
            expect(pickup.snapshot(state).foresterRackId).toBe(itemId);
            if (failure) {
                expect(() => {
                    store.saveItemLocations(next);
                }).toThrow('rack failure');
                expect(pickup.snapshot(state).items).not.toContainEqual(
                    expect.objectContaining(firstRack),
                );
            } else {
                store.saveItemLocations(next);
                pickup.confirmSave();
                pickup.step(sessions);
                expect(pickup.takePendingSave()).toBeNull();
                expect(pickup.snapshot(state).foresterRackId).toBeNull();
            }

            store.close();
            const restored = new SoloWorldStore(path);
            restored.close();
            expect(restored.initialItemLocations).toEqual(failure ? locations : next);
            expect(foresterRackId(restored.initialItemLocations)).toBe(failure ? itemId : null);
        } finally {
            store.close();
            rmSync(directory, { recursive: true, force: true });
        }
    },
);

test.each([false, true])(
    'only an unrecovered rack is replaced when the body expires (returned: %s)',
    returned => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-rack-'));
        const path = join(directory, 'world.sqlite');
        const diedAtMs = 1000;
        const expiresAtMs = diedAtMs + corpseSettings.lifetimeMs;
        let nowMs = diedAtMs;
        const open = () => new SoloWorldStore(path, () => nowMs);
        let store = open();

        try {
            const owner = store.initialWorld.playerId;
            const body = {
                corpseId: 'body',
                playerId: owner,
                position: rack,
                diedAtMs,
                expiresAtMs,
            };
            const state = snapshot(rack, owner);
            const sessions = new Map([['a', state]]);
            const pickup = new LocalWorldPickup(makeRoom(store.initialItemLocations, owner));
            pickup.receiveSupplyUse('a', command);
            pickup.step(sessions);
            pickup.stageDeath(body);
            const dead = pickup.takePendingSave();
            if (!dead) throw new Error('Missing corpse');

            expect(dead.filter(isRack)).toEqual([
                { type: 'corpse', corpseId: 'body', item: firstRack },
            ]);
            store.saveCombat({ health: 0, cooldownTicks: 0, bleedingTicks: 0 }, dead, rack, [body]);
            store.saveRespawn(0, fireTower.position);
            store.close();

            nowMs = expiresAtMs - 1;
            store = open();
            const before = new LocalWorldPickup(
                store.initialItemLocations,
                store.initialCorpses,
                () => nowMs,
            );
            expect(before.snapshot(state).foresterRackId).toBeNull();
            expect(before.snapshot(state).corpses?.[0]?.items).toContainEqual(firstRack);
            expect(
                before.snapshot(state, { supportsDryingRack: false }).corpses?.[0]?.items,
            ).not.toContainEqual(firstRack);
            before.receiveSupplyUse('a', command);
            before.step(sessions);
            expect(before.takePendingSave()).toBeNull();
            if (returned) {
                before.receive('a', { type: 'pickup-item', itemId, protocolVersion });
                before.step(sessions);
                const rescued = before.takePendingSave();
                if (!rescued) throw new Error('Missing corpse pickup');

                store.saveItemLocations(rescued);
            }

            store.close();
            nowMs = expiresAtMs;
            store = open();
            expect(store.initialCorpses).toEqual([]);
            const after = new LocalWorldPickup(store.initialItemLocations);
            const replacement = after.snapshot(state).foresterRackId;
            expect(replacement).toBe(returned ? null : 'forester-rack:2');
            after.receiveSupplyUse('a', command);
            after.step(sessions);
            expect(after.takePendingSave()).toBeNull();
            if (!returned) {
                after.receiveSupplyUse('a', { ...command, itemId: replacement });
                after.step(sessions);
                const next = after.takePendingSave();
                if (!next) throw new Error('Missing new rack');

                store.saveItemLocations(next);
            }

            store.close();
            store = open();
            expect(foresterRackId(store.initialItemLocations)).toBeNull();
            expect(store.initialItemLocations.filter(isRack)).toMatchObject([
                { type: 'container', item: { itemId: replacement ?? itemId } },
            ]);
        } finally {
            store.close();
            rmSync(directory, { recursive: true, force: true });
        }
    },
);
