import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    baseSites,
    corpseSettings,
    fireTower,
    freightStation,
    initialGroundItem,
    supplyChest,
    workshopCrate,
} from '@zombi-survive/content';
import { type ItemLocation, type WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isPickupSnapshot,
    isRemoveGutterCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    isPositionVisible,
    removeGutter,
    resolveMovement,
    stationGutterId,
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

const playerId = 'solo';
const { tracksEntrance, yardEntrance, gutter } = freightStation;
const itemId = 'station-gutter:1';
const command = { type: 'remove-gutter', protocolVersion, inventoryVersion, itemId };
const snapshot = (position: WorldPosition = gutter, owner = playerId) =>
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
const start = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
const equipAxe = (locations: readonly ItemLocation[], owner = playerId) =>
    transferWeapon({ type: 'equip-weapon', locations, playerId: owner, itemId: owner + ':axe' });
const take = (locations: readonly ItemLocation[]) => removeGutter({ locations, playerId, itemId });
const isGutter = (location: ItemLocation) => location.item.kind === 'gutter';

test('both v1 routes lead around the platform wall and leave the old weapon and ammo reachable', () => {
    expect(fireTower.destinations[0].position).toEqual({ xMeters: -320, yMeters: -64 });
    const chunks = loadWorldChunks({ positions: [gutter], previousChunks: [] });
    const obstacles = chunks.flatMap(chunk => chunk.obstacles);
    const station = chunks.find(chunk => chunk.chunkX === -5 && chunk.chunkY === -1);
    if (!station) throw new Error('Station chunk missing');

    const loot = generateChunkLoot(station);
    expect(loot).toMatchObject([
        {
            itemId: 'chunk-loot-v1:-5:-1:weapon',
            kind: 'pistol',
            position: { xMeters: -310, yMeters: -72 },
        },
        {
            itemId: 'chunk-loot-v1:-5:-1:ammo',
            kind: 'ammo9mm',
            position: { xMeters: -310, yMeters: -70 },
        },
    ]);
    const platform = { xMeters: -313.5, yMeters: tracksEntrance.yMeters };
    const yard = { xMeters: platform.xMeters, yMeters: yardEntrance.yMeters };
    for (const route of [
        [platform, tracksEntrance, gutter],
        [platform, yard, yardEntrance, gutter],
        [yard, ...loot.map(item => item.position)],
    ]) {
        for (const [index, to] of route.entries()) {
            const from = route[index - 1];
            if (!from) continue;

            expect(resolveMovement(from, to, obstacles)).toEqual(to);
            expect(resolveMovement(to, from, obstacles)).toEqual(from);
        }
    }

    const behind = { xMeters: -314.1, yMeters: gutter.yMeters };
    expect(isPositionVisible({ observer: behind, target: gutter, phase: 'day', obstacles })).toBe(
        false,
    );
});

test('the solo host rejects a wall, excess distance, a dead player, wrong generation and missing space', () => {
    const fragmented = [0, 1, 2].map(row => ({
        type: 'container' as const,
        playerId,
        cell: { column: 1, row },
        item: { kind: 'knife' as const, itemId: 'knife-' + String(row) },
    }));
    const attempt = (
        position: WorldPosition,
        locations: readonly ItemLocation[] = [],
        health = 100,
    ) => {
        const pickup = new LocalWorldPickup(locations);
        pickup.receiveSupplyUse('a', command);
        pickup.step(new Map([['a', snapshot(position)]]), () => health);

        return pickup.takePendingSave();
    };
    expect(attempt({ ...gutter, xMeters: -314.1 })).toBeNull();
    expect(attempt({ ...gutter, xMeters: -317.01 })).toBeNull();
    expect(attempt(gutter, [], 0)).toBeNull();
    expect(attempt(gutter, start)).toBeNull();
    expect(attempt(gutter, fragmented)).toBeNull();
    expect(attempt({ ...gutter, xMeters: -317 })).toMatchObject([
        { type: 'container', item: { itemId } },
    ]);
    const ready = equipAxe(start);
    expect(removeGutter({ locations: ready, playerId, itemId: 'station-gutter:2' })).toBe(ready);
});

test('two tabs and a queued repeat see only one committed item, hidden from older clients', () => {
    const pickup = new LocalWorldPickup(equipAxe(start));
    const state = snapshot();
    const sessions = new Map([
        ['a', state],
        ['b', state],
    ]);
    const before = pickup.snapshot(state);
    expect(before.stationGutterId).toBe(itemId);
    expect(isPickupSnapshot(before)).toBe(true);
    expect(pickup.snapshot(snapshot(fireTower.position))).not.toHaveProperty('stationGutterId');
    expect(new LocalWorldPickup().snapshot(state)).not.toHaveProperty('stationGutterId');
    for (const tab of sessions.keys()) pickup.receiveSupplyUse(tab, command);

    pickup.step(sessions);
    expect(pickup.takePendingSave()?.filter(isGutter)).toMatchObject([
        { type: 'container', item: { itemId }, playerId },
    ]);
    expect(pickup.snapshot(state)).toEqual(before);
    pickup.receiveSupplyUse('b', command);
    pickup.confirmSave();
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toBeNull();
    const after = pickup.snapshot(state);
    expect(after.stationGutterId).toBeNull();
    expect(after.items).toHaveLength(before.items.length + 1);
    expect(isPickupSnapshot(after)).toBe(true);
    expect(pickup.weightGrams(playerId)).toBe(2400);
    const legacy = pickup.snapshot(state, { supportsGutter: false });
    expect(legacy).not.toHaveProperty('stationGutterId');
    expect(legacy.items).toEqual(before.items);
    expect(isPickupSnapshot(legacy)).toBe(true);

    expect(isRemoveGutterCommand(command)).toBe(true);
    expect(isRemoveGutterCommand({ ...command, inventoryVersion: 0 })).toBe(false);
    expect(isPickupSnapshot({ ...after, stationGutterId: itemId })).toBe(false);
    expect(isPickupSnapshot({ ...after, stationGutterId: 'station-gutter:2' })).toBe(false);
    const groundItem = { kind: 'gutter', itemId, position: gutter };
    expect(isPickupSnapshot({ ...legacy, groundItem })).toBe(false);
    for (const invalid of [
        'station-gutter:01',
        'station-gutter:0',
        'wrong:1',
        42,
        'station-gutter:9007199254740992',
    ]) {
        expect(isRemoveGutterCommand({ ...command, itemId: invalid })).toBe(false);
        expect(isPickupSnapshot({ ...before, stationGutterId: invalid })).toBe(false);
    }
});

test('the workshop crate and the supply chest retain ownership even out of sight', () => {
    const { id: siteId, chestSlots } = baseSites[0];
    const wood = (batch: number, index: number) => ({
        kind: 'plank' as const,
        itemId: `deadwood:restock:${String(batch)}:plank:${String(index)}`,
    });
    const structures: ItemLocation[] = [1, 2].flatMap(index => [
        { type: 'foundation' as const, siteId, item: wood(1, index) },
        { type: 'chest' as const, siteId, slot: 'west' as const, item: wood(2, index) },
    ]);
    const player = snapshot(chestSlots[0].position).player;
    const target = { player, siteId, slot: 'west' as const, itemId };
    const stored = transferChestItem({
        ...target,
        type: 'store-in-chest',
        locations: [...structures, ...take(equipAxe(start))],
    });
    const restored = readSavedItems(JSON.stringify(stored), playerId);
    expect(restored.filter(isGutter)).toMatchObject([
        { type: 'storage', storageId: supplyChest.id },
    ]);
    expect(take(restored)).toBe(restored);
    const carried = transferChestItem({ ...target, type: 'take-from-chest', locations: restored });
    expect(carried.filter(isGutter)).toMatchObject([{ type: 'container', item: { itemId } }]);

    const loot = chunkLootForKey('-1,0');
    const pickup = new LocalWorldPickup([...carried, ...loot.map(initialChunkLootLocation)]);
    const atCrate = snapshot(workshopCrate.position);
    pickup.receiveStoreItem('a', {
        type: 'store-item',
        itemId,
        storageId: workshopCrate.id,
        inventoryVersion,
        protocolVersion,
    });
    pickup.step(new Map([['a', atCrate]]));
    const saved = readSavedItems(JSON.stringify(pickup.takePendingSave()), playerId, loot);
    expect(saved.filter(isGutter)).toMatchObject([
        { type: 'storage', storageId: workshopCrate.id },
    ]);
    expect(take(saved)).toBe(saved);
    pickup.confirmSave();
    expect(
        pickup
            .snapshot(atCrate, { supportsGutter: false })
            .storage?.items.some(item => item.kind === 'gutter'),
    ).toBe(false);
    expect(pickup.snapshot(snapshot()).stationGutterId).toBeNull();
});

test('the finite v1 manifest cannot be replaced by a gutter or carry two generations', () => {
    const current = take(equipAxe(start));
    const read = (locations: readonly ItemLocation[]) =>
        readSavedItems(JSON.stringify(locations), playerId);
    expect(read(start)).toEqual(start);
    expect(read(current)).toEqual(current);
    const expired = {
        type: 'expired',
        item: { kind: 'gutter', itemId: 'station-gutter:2' },
    } as const;
    expect(() => read([...current, expired])).toThrow('invalid item');
    expect(() => read([...start.slice(1), expired])).toThrow('invalid item');
    expect(() =>
        read([...start, { ...expired, item: { kind: 'gutter', itemId: 'wrong' } }]),
    ).toThrow('invalid item');
});

test.each([true, false])(
    'a lost gutter is replaced only after 24 real hours (recovered: %s)',
    recovered => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-gutter-'));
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
                position: gutter,
                diedAtMs,
                expiresAtMs,
            };
            const state = snapshot(gutter, owner);
            const sessions = new Map([['a', state]]);
            const locations = [
                ...equipAxe(store.initialItemLocations, owner),
                ...chunkLootForKey('-5,-1').map(initialChunkLootLocation),
            ];
            store.saveCombat(store.initialCombat, locations, gutter);
            store.close();
            store = open();
            expect(store.initialWorld.position).toEqual(gutter);
            expect(store.initialItemLocations).toEqual(locations);

            // A fatal hit and the successful removal can share one server step.
            const pickup = new LocalWorldPickup(store.initialItemLocations);
            pickup.receiveSupplyUse('a', command);
            pickup.step(sessions);
            pickup.stageDeath(body);
            const dead = pickup.takePendingSave();
            if (!dead) throw new Error('Missing items at death');
            expect(dead.filter(isGutter)).toMatchObject([
                { type: 'corpse', corpseId: 'body', item: { itemId } },
            ]);
            store.saveCombat({ health: 0, cooldownTicks: 0, bleedingTicks: 0 }, dead, gutter, [
                body,
            ]);
            store.saveRespawn(0, fireTower.position);
            store.close();

            nowMs = expiresAtMs - 1;
            store = open();
            const before = new LocalWorldPickup(
                store.initialItemLocations,
                store.initialCorpses,
                () => nowMs,
            );
            expect(before.snapshot(state).stationGutterId).toBeNull();
            expect(
                before
                    .snapshot(state, { supportsGutter: false })
                    .corpses?.[0]?.items.some(item => item.kind === 'gutter'),
            ).toBe(false);
            before.receiveSupplyUse('a', command);
            before.step(sessions);
            expect(before.takePendingSave()).toBeNull();
            if (recovered) {
                before.receive('a', { type: 'pickup-item', itemId, protocolVersion });
                before.step(sessions);
                const rescued = before.takePendingSave();
                if (!rescued) throw new Error('Missing corpse pickup');
                expect(rescued.filter(isGutter)).toMatchObject([
                    { type: 'container', item: { itemId } },
                ]);
                store.saveItemLocations(rescued);
            }

            store.close();
            nowMs = expiresAtMs;
            store = open();
            expect(store.initialCorpses).toEqual([]);
            const after = new LocalWorldPickup(store.initialItemLocations);
            const replacement = after.snapshot(state).stationGutterId;
            expect(replacement).toBe(recovered ? null : 'station-gutter:2');
            after.receiveSupplyUse('a', command);
            after.step(sessions);
            expect(after.takePendingSave()).toBeNull();
            if (!recovered) {
                after.receiveSupplyUse('a', { ...command, itemId: replacement });
                after.step(sessions);
                const next = after.takePendingSave();
                if (!next) throw new Error('Missing replacement');
                store.saveItemLocations(next);
            }

            store.close();
            store = open();
            expect(stationGutterId(store.initialItemLocations)).toBeNull();
            expect(store.initialItemLocations.filter(isGutter)).toMatchObject([
                { type: 'container', item: { itemId: replacement ?? itemId } },
            ]);
        } finally {
            store.close();
            rmSync(directory, { recursive: true, force: true });
        }
    },
);
