import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
    corpseSettings,
    fridge,
    groceryApple,
    hungerSettings,
    workbench,
    workshopCrate,
    workshopRation,
} from '@zombi-survive/content';
import { copyItem, type ItemLocation, type WorldPosition } from '@zombi-survive/domain';
import { inventoryVersion, isCraftBandageCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    effectiveHarvestMs,
    findInventorySpace,
    isAppleSpoiled,
    playerInventory,
    useApple,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import {
    chunkLootForKey,
    initialChunkLootLocation,
    initialLootAt,
} from '../../apps/server/src/saved-chunk-loot.ts';
import { SoloWorldStore } from '../../apps/server/src/solo-world-store.ts';

const stock = initialChunkLootLocation(workshopCrate.stock);
const playerId = 'solo';
const near = { xMeters: -60.25, yMeters: 0 };
const behindWall = { xMeters: -58.1, yMeters: 0 };
const outOfReach = { xMeters: -62, yMeters: 0 };
const movement = (position: WorldPosition) =>
    createMovementSnapshot(
        'world',
        1,
        {
            playerId,
            position,
            stamina: 1,
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
        },
        null,
    );

const pickUp = (pickup: LocalWorldPickup, position: WorldPosition): void => {
    pickup.receive('session', { type: 'pickup-item', protocolVersion, itemId: stock.item.itemId });
    pickup.step(new Map([['session', movement(position)]]));
};

test('crate pickup respects the wall, distance and backpack space and commits only one transfer', () => {
    const pickup = new LocalWorldPickup([stock]);
    expect(pickup.snapshot(movement(behindWall)).storage).toBeUndefined();
    expect(pickup.snapshot(movement(outOfReach)).storage?.items).toEqual([stock.item]);
    pickUp(pickup, behindWall);
    pickUp(pickup, outOfReach);
    expect(pickup.takePendingSave()).toBeNull();

    const occupied: ItemLocation[] = [0, 1, 2].flatMap(row =>
        [0, 2].map(column => ({
            type: 'container',
            playerId,
            cell: { row, column },
            item: { itemId: `ammo-${String(row)}-${String(column)}`, kind: 'ammo9mm', quantity: 1 },
        })),
    );
    const full = new LocalWorldPickup([stock, ...occupied]);
    pickUp(full, near);
    expect(full.takePendingSave()).toBeNull();
    expect(full.snapshot(movement(near)).storage?.items).toEqual([stock.item]);

    pickUp(pickup, near);
    expect(pickup.snapshot(movement(near)).storage?.items).toEqual([stock.item]);
    expect(pickup.takePendingSave()).toEqual([
        {
            type: 'container',
            playerId,
            cell: { column: 0, row: 0 },
            item: stock.item,
        },
    ]);
    pickup.confirmSave();
    pickUp(pickup, near);
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement(near)).storage?.items).toEqual([]);
});

test('an already visited workshop gains one crate supply on migration and retains its new location', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-crate-migration-'));
    const path = join(directory, 'world.sqlite');
    let store = new SoloWorldStore(path);
    try {
        const { playerId: owner } = store.initialWorld;
        const oldLocations = [
            ...store.initialItemLocations,
            ...chunkLootForKey('-1,0')
                .filter(
                    item =>
                        item.itemId !== workshopRation.itemId &&
                        item.kind !== 'cloth' &&
                        item.kind !== 'repairKit' &&
                        item.kind !== 'waterTablet' &&
                        item.itemId !== stock.item.itemId,
                )
                .map(initialChunkLootLocation),
        ];
        store.close();

        const database = new DatabaseSync(path);
        try {
            database
                .prepare('UPDATE solo_world SET loot_chunks = ?, item_location = ? WHERE id = 1')
                .run(JSON.stringify(['-1,0']), JSON.stringify(oldLocations));
            database.exec('PRAGMA user_version = 22');
        } finally {
            database.close();
        }

        store = new SoloWorldStore(path);
        const migrated = store.initialItemLocations;
        expect(migrated.filter(location => location.item.itemId === stock.item.itemId)).toEqual([
            stock,
        ]);
        const cell = findInventorySpace({
            items: playerInventory(migrated, owner),
            item: stock.item,
        });
        if (cell === null) throw new Error('Expected room for the crate supply.');

        const carried: ItemLocation = {
            type: 'container',
            playerId: owner,
            cell,
            item: copyItem(stock.item),
        };
        store.saveItemLocations(
            migrated.map(location =>
                location.item.itemId === stock.item.itemId ? carried : location,
            ),
        );
        store.close();
        store = new SoloWorldStore(path);
        expect(
            store.initialItemLocations.filter(
                location => location.item.itemId === stock.item.itemId,
            ),
        ).toEqual([carried]);
    } finally {
        store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('a crate rejects deposits beyond its capacity, through walls, or by a dead or different owner', () => {
    const bandage: ItemLocation = {
        type: 'container',
        playerId,
        cell: { column: 0, row: 0 },
        item: { itemId: 'carried-bandage', kind: 'bandage' },
    };
    const extraStock: ItemLocation[] = Array.from(
        { length: workshopCrate.capacity - 1 },
        (_, index) => ({
            type: 'storage',
            storageId: workshopCrate.id,
            item: { itemId: 'stock-' + String(index), kind: 'bandage' },
        }),
    );
    const receive = (pickup: LocalWorldPickup) => {
        pickup.receiveStoreItem('session', {
            type: 'store-item',
            itemId: bandage.item.itemId,
            protocolVersion,
            inventoryVersion,
            storageId: workshopCrate.id,
        });
    };
    const full = new LocalWorldPickup([stock, bandage, ...extraStock]);
    receive(full);
    full.step(new Map([['session', movement(near)]]));
    expect(full.takePendingSave()).toBeNull();

    const available = new LocalWorldPickup([stock, bandage]);
    for (const position of [behindWall, outOfReach]) {
        receive(available);
        available.step(new Map([['session', movement(position)]]));
        expect(available.takePendingSave()).toBeNull();
    }
    receive(available);
    available.step(new Map([['session', movement(near)]]), () => 0);
    expect(available.takePendingSave()).toBeNull();

    const other = movement(near);
    receive(available);
    available.step(
        new Map([['session', { ...other, player: { ...other.player, playerId: 'other' } }]]),
    );
    expect(available.takePendingSave()).toBeNull();

    receive(available);
    available.step(new Map([['session', movement(near)]]));
    expect(available.snapshot(movement(near)).items).toHaveLength(1);
    expect(available.takePendingSave()).toEqual([
        stock,
        { type: 'storage', storageId: workshopCrate.id, item: bandage.item },
    ]);
    available.confirmSave();
    receive(available);
    available.step(new Map([['session', movement(near)]]));
    expect(available.takePendingSave()).toBeNull();
    expect(available.snapshot(movement(near)).items).toHaveLength(0);
    expect(available.snapshot(movement(near)).storage?.items).toEqual([stock.item, bandage.item]);
});

test('a stored pistol keeps its instance and magazine through death, restart and retrieval', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-crate-death-'));
    const path = join(directory, 'world.sqlite');
    let store = new SoloWorldStore(path);
    try {
        const { playerId: owner } = store.initialWorld;
        const pistol = store.initialItemLocations.find(location => location.item.kind === 'pistol');
        if (pistol?.item.kind !== 'pistol') throw new Error('Expected the starter world pistol.');

        const { itemId, kind, magazineCapacity } = pistol.item;
        const weapon = { itemId, kind, magazineCapacity, rounds: 3, revision: 9 };
        const stored: ItemLocation = { type: 'storage', storageId: workshopCrate.id, item: weapon };
        const locations = [
            ...store.initialItemLocations.map(location =>
                location.item.itemId === weapon.itemId ? stored : location,
            ),
            ...chunkLootForKey('-1,0').map(initialChunkLootLocation),
        ];
        store.saveItemLocations(locations);

        const pickup = new LocalWorldPickup(locations);
        const diedAtMs = Date.now();
        const corpse = {
            corpseId: 'player-corpse',
            playerId: owner,
            position: near,
            diedAtMs,
            expiresAtMs: diedAtMs + corpseSettings.lifetimeMs,
        };
        pickup.stageDeath(corpse);
        const pending = pickup.takePendingSave();
        if (pending === null) throw new Error('Expected an atomic death save.');
        store.saveCombat({ health: 0, cooldownTicks: 0, bleedingTicks: 0 }, pending, near, [
            corpse,
        ]);
        store.close();

        store = new SoloWorldStore(path);
        expect(store.initialCombat.health).toBe(0);
        expect(
            store.initialItemLocations.filter(location => location.item.itemId === weapon.itemId),
        ).toEqual([stored]);

        const respawned = store.saveRespawn(store.initialCombat.lifeRevision ?? 0, near);
        const returned = new LocalWorldPickup(store.initialItemLocations);
        const state = movement(near);
        returned.receive('returning', {
            type: 'pickup-item',
            protocolVersion,
            itemId: weapon.itemId,
        });
        returned.step(
            new Map([['returning', { ...state, player: { ...state.player, playerId: owner } }]]),
            () => respawned.health,
        );
        const retrieved = returned
            .takePendingSave()
            ?.find(location => location.item.itemId === weapon.itemId);
        expect(retrieved).toMatchObject({ type: 'container', playerId: owner, item: weapon });
    } finally {
        store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test.each([0, 2, 3])(
    'v26 adds one tablet and one cloth without displacing any of %i deposits',
    deposits => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-tablet-'));
        const path = join(directory, 'world.sqlite');
        let store = new SoloWorldStore(path);
        try {
            const oldWorkshop = chunkLootForKey('-1,0')
                .filter(
                    item =>
                        item.itemId !== workshopRation.itemId &&
                        item.kind !== 'cloth' &&
                        item.kind !== 'repairKit' &&
                        item.kind !== 'waterTablet',
                )
                .map(initialChunkLootLocation);
            let left = deposits;
            const oldBackpack = store.initialItemLocations.map((location): ItemLocation => {
                if (left === 0 || location.type !== 'container') return location;

                left--;
                return { type: 'storage', storageId: workshopCrate.id, item: location.item };
            });
            const before = [...oldBackpack, ...oldWorkshop];
            store.close();
            const db = new DatabaseSync(path);
            try {
                db.prepare('UPDATE solo_world SET loot_chunks=?,item_location=? WHERE id=1').run(
                    JSON.stringify(['-1,0']),
                    JSON.stringify(before),
                );
                db.exec('PRAGMA user_version=26');
            } finally {
                db.close();
            }

            const added =
                deposits === 3
                    ? { type: 'ground', item: workshopCrate.tablet }
                    : initialChunkLootLocation(workshopCrate.tablet);
            for (let index = 0; index < 2; index++) {
                store = new SoloWorldStore(path);
                expect(store.initialItemLocations).toEqual([
                    ...before,
                    added,
                    { type: 'ground', item: workbench.kit },
                    { type: 'ground', item: workbench.spare },
                    deposits >= 2
                        ? { type: 'ground', item: workshopCrate.cloth }
                        : initialChunkLootLocation(workshopCrate.cloth),
                    initialChunkLootLocation(workshopRation),
                ]);
                store.close();
            }
        } finally {
            store.close();
            rmSync(directory, { recursive: true, force: true });
        }
    },
);

test('one harvest ages across ground, backpack, crate and an unloaded workshop', () => {
    const harvestedAtWorldMs = 345000;
    const initial = initialLootAt(groceryApple, harvestedAtWorldMs);
    const pickup = new LocalWorldPickup([stock, initial]);
    const { itemId, position } = groceryApple;
    const take = (from: WorldPosition) => {
        pickup.receive('session', { type: 'pickup-item', protocolVersion, itemId });
        pickup.step(new Map([['session', movement(from)]]));
        expect(pickup.takePendingSave()?.[1]).toMatchObject({
            type: 'container',
            item: { itemId, harvestedAtWorldMs },
        });
        pickup.confirmSave();
    };
    take(position);
    pickup.receiveStoreItem('session', {
        type: 'store-item',
        itemId,
        protocolVersion,
        inventoryVersion,
        storageId: workshopCrate.id,
    });
    pickup.step(new Map([['session', movement(near)]]));
    const stored = pickup.takePendingSave();
    expect(stored?.[1]).toEqual({
        type: 'storage',
        storageId: workshopCrate.id,
        item: { kind: 'apple', itemId, harvestedAtWorldMs },
    });
    pickup.confirmSave();

    const needs = { hungerMs: 9_000_000, thirstMs: 0, wetnessMs: 0, coldMs: 0, fatigueMs: 0 };
    const expiry = harvestedAtWorldMs + hungerSettings.appleShelfLifeMs;
    const input = {
        kind: 'eat-apple' as const,
        itemId,
        playerId,
        needs,
        worldTimeMs: expiry - 1,
        locations: pickup.stagedLocations(),
    };
    expect(useApple(input).locations).toBe(input.locations);
    take(near);
    const fresh = { ...input, locations: pickup.stagedLocations() };
    expect(useApple({ ...fresh, kind: 'discard-apple' }).locations).toBe(fresh.locations);
    expect(useApple({ ...fresh, playerId: 'other' }).locations).toBe(fresh.locations);
    const eaten = useApple(fresh);
    expect(eaten.needs.hungerMs).toBe(1_800_000);
    expect(useApple({ ...fresh, ...eaten })).toEqual(eaten);

    const expired = { ...fresh, worldTimeMs: expiry };
    expect(isAppleSpoiled({ harvestedAtWorldMs }, expiry)).toBe(true);
    expect(useApple(expired).locations).toBe(fresh.locations);
    const discard = { ...expired, kind: 'discard-apple' as const };
    const discarded = useApple(discard);
    expect(discarded.needs).toBe(needs);
    expect(discarded.locations[1]?.type).toBe('consumed');
    expect(useApple({ ...discard, ...discarded }).locations).toBe(discarded.locations);
});

test('a broken starter club survives crate storage and restart independently of untouched world clubs', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-club-'));
    const path = join(directory, 'world.sqlite');
    let store = new SoloWorldStore(path);
    try {
        const id = store.initialWorld.playerId + ':club';
        const locations = (durability: number): ItemLocation[] => [
            ...store.initialItemLocations.map(location =>
                location.item.itemId === id
                    ? {
                          type: 'storage' as const,
                          storageId: workshopCrate.id,
                          item: { itemId: id, kind: 'club' as const, durability },
                      }
                    : location,
            ),
            ...chunkLootForKey('-1,0').map(initialChunkLootLocation),
        ];
        for (const value of [-1, 0.5, 13])
            expect(() => {
                store.saveItemLocations(locations(value));
            }).toThrow();
        store.saveItemLocations(locations(0));
        store.close();
        store = new SoloWorldStore(path);
        expect(store.initialItemLocations.find(entry => entry.item.itemId === id)).toMatchObject({
            type: 'storage',
            item: { kind: 'club', durability: 0 },
        });
        expect(
            store.initialItemLocations.find(entry => entry.item.itemId === 'scatter-v1:club')?.item,
        ).not.toHaveProperty('durability');
    } finally {
        store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

const cloth = {
    type: 'container',
    playerId,
    cell: { row: 0, column: 0 },
    item: copyItem(workshopCrate.cloth),
} as const;
const craft = {
    type: 'craft-bandage',
    protocolVersion,
    inventoryVersion,
    itemId: cloth.item.itemId,
};
const sessions = new Map([
    ['session', movement(near)],
    ['second', movement(near)],
]);

test('one craft command replaces the cloth even if its own cell is needed and commits only once', () => {
    expect(isCraftBandageCommand(craft)).toBe(true);
    for (const invalid of [
        { inventoryVersion: 0 },
        { protocolVersion: 0 },
        { itemId: '' },
        { type: 'use-bandage' },
    ])
        expect(isCraftBandageCommand({ ...craft, ...invalid })).toBe(false);

    const other: ItemLocation[] = Array.from({ length: 10 }, (_, i) => ({
        type: 'container',
        playerId,
        cell: { row: Math.floor((i + 2) / 4), column: (i + 2) % 4 },
        item: { itemId: 'ammo-' + String(i), kind: 'ammo9mm', quantity: 1 },
    }));
    const pickup = new LocalWorldPickup([cloth, ...other]);
    pickup.receiveSupplyUse('session', craft);
    pickup.receiveSupplyUse('second', craft);
    pickup.step(sessions);
    const result = { ...cloth, item: { kind: 'bandage', itemId: craft.itemId } };
    expect(pickup.snapshot(movement(near)).items[0]?.kind).toBe('cloth');
    expect(pickup.takePendingSave()).toEqual([result, ...other]);
    pickup.confirmSave();
    expect(pickup.snapshot(movement(near)).items[0]?.kind).toBe('bandage');
    pickup.receiveSupplyUse('session', craft);
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.stagedLocations()).toEqual([result, ...other]);
});

test('scattered free cells, a stale ID, loss of ownership, death and leaving preserve the ingredient', () => {
    const blockers: ItemLocation[] = Array.from({ length: 6 }, (_, i) => ({
        type: 'container',
        playerId,
        cell: { row: Math.floor(i / 2), column: 1 + (i % 2) * 2 },
        item: { itemId: 'ammo-' + String(i), kind: 'ammo9mm', quantity: 1 },
    }));
    for (const input of [
        { initial: [cloth, ...blockers] },
        { initial: [cloth], request: { ...craft, itemId: 'unknown' } },
        { initial: [{ ...cloth, playerId: 'other' }] },
        { initial: [initialChunkLootLocation(workshopCrate.cloth)] },
        { initial: [cloth], health: 0 },
        { initial: [cloth], leave: true },
    ]) {
        const pickup = new LocalWorldPickup(input.initial);
        pickup.receiveSupplyUse('session', input.request ?? craft);
        if (input.leave === true) pickup.leave('session');
        pickup.step(sessions, () => input.health ?? 100);
        expect(pickup.takePendingSave()).toBeNull();
        expect(pickup.stagedLocations()).toEqual(input.initial);
    }
});

test('one cold and one ordinary apple age independently across unload, re-entry and repeat commands', () => {
    const hour = 3600000;
    const cold = initialLootAt(fridge.stock, 0);
    const warm = {
        type: 'storage',
        storageId: workshopCrate.id,
        item: copyItem(groceryApple),
    } as const;
    const pickup = new LocalWorldPickup([stock, cold, warm]);
    const step = (hours: number, position: WorldPosition = fridge.position) => {
        pickup.step(new Map([['session', { ...movement(position), worldTimeMs: hours * hour }]]));
    };
    expect(pickup.snapshot(movement(near)).storage?.storageId).toBe(workshopCrate.id);
    step(12, near);
    expect(isAppleSpoiled(groceryApple, 12 * hour)).toBe(true);
    const itemId = fridge.stock.itemId;
    const take = { type: 'pickup-item', itemId, protocolVersion };
    pickup.receive('session', take);
    step(12, near);
    expect(pickup.takePendingSave()).toBeNull();
    pickup.receive('session', take);
    step(12);
    expect(pickup.takePendingSave()?.[1]).toMatchObject({
        type: 'container',
        item: { harvestedAtWorldMs: 9 * hour },
    });
    pickup.confirmSave();
    const deposit = {
        type: 'store-item',
        itemId,
        protocolVersion,
        inventoryVersion,
        storageId: fridge.id,
    };
    pickup.receiveStoreItem('session', deposit);
    step(16);
    const saved = pickup.takePendingSave();
    expect(saved?.[1]).toMatchObject({ type: 'storage', item: { chilledAtWorldMs: 16 * hour } });
    pickup.confirmSave();
    pickup.receiveStoreItem('session', deposit);
    step(17);
    expect(pickup.takePendingSave()).toBeNull();
    const item = saved?.[1]?.item;
    if (item?.kind !== 'apple') throw new Error('Expected cold apple');
    expect(isAppleSpoiled(item, 36 * hour - 4)).toBe(false);
    expect(isAppleSpoiled(item, 36 * hour)).toBe(true);
});

test('a visit at the cutoff and a single late visit grant identical cold time, including removal', () => {
    const hour = 3600000;
    const powerCutoffMs = 36 * hour;
    const stored = initialLootAt(fridge.stock, 0);
    if (stored.item.kind !== 'apple') throw new Error('Missing apple');
    expect(isAppleSpoiled(stored.item, 39 * hour - 1, powerCutoffMs)).toBe(false);
    expect(isAppleSpoiled(stored.item, 39 * hour, powerCutoffMs)).toBe(true);
    expect(
        effectiveHarvestMs(
            { ...stored.item, chilledAtWorldMs: powerCutoffMs + 1 },
            44 * hour,
            powerCutoffMs,
        ),
    ).toBe(0);
    for (const visit of [true, false]) {
        const pickup = new LocalWorldPickup([stored], [], Date.now, powerCutoffMs);
        const snapshot = movement(fridge.position);
        if (visit) {
            pickup.step(new Map([['session', { ...snapshot, worldTimeMs: powerCutoffMs }]]));
            expect(pickup.snapshot(snapshot).storage?.powerCutoffMs).toBe(powerCutoffMs);
        }

        pickup.receive('session', {
            type: 'pickup-item',
            itemId: fridge.stock.itemId,
            protocolVersion,
        });
        pickup.step(new Map([['session', { ...snapshot, worldTimeMs: 40 * hour }]]));
        expect(pickup.takePendingSave()?.[0]).toMatchObject({
            type: 'container',
            item: { harvestedAtWorldMs: 27 * hour },
        });
    }
});

test('v36 gets its own power deadline once, independent of the water clock', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-power-'));
    const path = join(directory, 'world.sqlite');
    let store = new SoloWorldStore(path);
    try {
        const time = 4 * fridge.powerDurationMs;
        store.savePosition(near, time);
        store.close();
        const db = new DatabaseSync(path);
        db.exec('ALTER TABLE solo_world DROP COLUMN power_cutoff_ms; PRAGMA user_version=36');
        db.close();
        store = new SoloWorldStore(path);
        expect(store.powerCutoffMs).toBe(time + fridge.powerDurationMs);
        expect(store.waterConnectedAtMs).toBe(0);
        store.savePosition(near, store.powerCutoffMs + 1);
        store.close();
        store = new SoloWorldStore(path);
        expect(store.powerCutoffMs).toBe(time + fridge.powerDurationMs);
    } finally {
        store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});
