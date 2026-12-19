import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
    corpseSettings,
    forestSpring,
    garden,
    groceryCrate,
    rainBarrel,
    weatherSettings,
    workshopCrate,
    workshopTap,
    workshopWater,
} from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isFillBottleCommand,
    isPickupSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    drinkWater,
    fillBottle,
    initialPlayerNeeds,
    isTapRunning,
    prepareWater,
    rainStockAt,
    resolveMovement,
    springBottle,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { SoloWorldStore } from '../../apps/server/src/solo-world-store.ts';

const playerId = 'solo';
const { itemId } = workshopWater.item;
const empty = {
    type: 'container',
    playerId,
    cell: { column: 0, row: 0 },
    item: { kind: 'waterBottle', itemId, servings: 0 },
} as const;
const command = {
    type: 'fill-bottle',
    protocolVersion,
    inventoryVersion,
    itemId,
    revision: 0,
} as const;
const sessions = (position: WorldPosition) =>
    new Map([
        [
            'session',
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
            ),
        ],
    ]);

test('tap checks position at execution, life, ownership and current contents before committing once', () => {
    const pickup = new LocalWorldPickup([empty]);
    const near = sessions(workshopTap.position);
    const step = (players: ReturnType<typeof sessions>, health = 100) => {
        pickup.step(players, () => health, undefined, undefined, { isTapRunning: true });
    };
    pickup.receiveSupplyUse('session', command);
    step(sessions({ xMeters: -64, yMeters: 0 }));
    pickup.receiveSupplyUse('session', command);
    step(near, 0);
    for (const invalid of [
        { itemId: 'gone' },
        { revision: 1 },
        { revision: -1 },
        { inventoryVersion: -1 },
    ]) {
        pickup.receiveSupplyUse('session', { ...command, ...invalid });
        step(near);
    }
    expect(pickup.takePendingSave()).toBeNull();

    pickup.receiveSupplyUse('session', command);
    step(near);
    expect(pickup.takePendingSave()).toEqual([
        { ...empty, item: { ...empty.item, servings: 1, revision: 1 } },
    ]);
    pickup.confirmSave();
    for (const revision of [0, 1]) {
        pickup.receiveSupplyUse('session', { ...command, revision });
        step(near);
        expect(pickup.takePendingSave()).toBeNull();
    }
});

test('refill and drink replays cannot affect a later serving or an unowned bottle', () => {
    const input = { locations: [empty], playerId, itemId, revision: 0, needs: initialPlayerNeeds };
    expect(fillBottle({ ...input, playerId: 'other' })).toBe(input.locations);
    const locations = fillBottle(input);
    expect(drinkWater({ ...input, locations }).locations).toBe(locations);
    const after = drinkWater({ ...input, locations, revision: 1 });
    expect(after.locations).toEqual([{ ...empty, item: { ...empty.item, revision: 1 } }]);
    expect(fillBottle({ ...input, locations: after.locations })).toBe(after.locations);
    expect(fillBottle({ ...input, locations: after.locations, revision: 1 })).not.toBe(
        after.locations,
    );
});

test('water cannot push the backpack over its weight limit', () => {
    const locations: ItemLocation[] = [
        empty,
        ...[0, 1, 2].map(row => ({
            type: 'container' as const,
            playerId,
            cell: { column: 1, row },
            item: { itemId: String(row), kind: 'crowbar' as const },
        })),
        {
            type: 'container',
            playerId,
            cell: { column: 2, row: 1 },
            item: { kind: 'bandage', itemId: 'bandage' },
        },
        {
            type: 'container',
            playerId,
            cell: { column: 2, row: 2 },
            item: { kind: 'ration', itemId: 'ration' },
        },
    ];
    expect(fillBottle({ locations, itemId, playerId, revision: 0 })).toBe(locations);
});

test('the v1 garden trail crosses the seam in both directions and leaves the existing loot clear', () => {
    const path = [garden.position, ...forestSpring.trail, forestSpring.bottlePosition];
    const chunks = loadWorldChunks({ positions: path, previousChunks: [] });
    const obstacles = chunks.flatMap(chunk => chunk.obstacles);
    const loot = chunks.flatMap(chunk => generateChunkLoot(chunk));
    let from: WorldPosition = garden.position;
    for (const to of path.slice(1)) {
        expect(resolveMovement(from, to, obstacles)).toEqual(to);
        expect(resolveMovement(to, from, obstacles)).toEqual(from);
        for (const { position } of loot) {
            expect(
                Math.hypot(position.xMeters - to.xMeters, position.yMeters - to.yMeters),
            ).toBeGreaterThan(1.5);
        }
        from = to;
    }
});

const collect = { ...command, type: 'collect-spring' } as const;

test('spring requires a reachable empty bottle with the right owner, life and revision, independently of other water sources', () => {
    const { position } = forestSpring;
    const chunks = loadWorldChunks({ positions: [position], previousChunks: [] });
    const near = sessions({ ...position, xMeters: position.xMeters + 1.5 });
    const sources = { isTapRunning: false, rainStockMs: 0, chunks };
    const pickup = new LocalWorldPickup([empty]);
    expect(isFillBottleCommand(collect)).toBe(true);
    expect(isFillBottleCommand({ ...collect, revision: -1 })).toBe(false);
    expect(isFillBottleCommand({ ...collect, revision: 0.5 })).toBe(false);
    pickup.receiveSupplyUse('session', collect);
    pickup.step(sessions({ ...position, xMeters: position.xMeters + 1.51 }));
    pickup.receiveSupplyUse('session', collect);
    pickup.step(near, () => 0);
    pickup.receiveSupplyUse('session', { ...collect, revision: 1 });
    pickup.step(near);
    const barrier = {
        id: 'blocked',
        minXMeters: -50.4,
        maxXMeters: -50.2,
        minYMeters: 101,
        maxYMeters: 103,
    };
    const blocked = chunks.map(chunk => {
        const isSpringChunk = chunk.chunkX === -1 && chunk.chunkY === 2;

        return isSpringChunk ? { ...chunk, obstacles: [...chunk.obstacles, barrier] } : chunk;
    });
    pickup.receiveSupplyUse('session', collect);
    pickup.step(near, undefined, undefined, undefined, { ...sources, chunks: blocked });
    expect(pickup.takePendingSave()).toBeNull();

    const other = new LocalWorldPickup([{ ...empty, playerId: 'other' }]);
    other.receiveSupplyUse('session', collect);
    other.step(near);
    expect(other.takePendingSave()).toBeNull();

    pickup.receiveSupplyUse('session', collect);
    pickup.step(near, undefined, undefined, undefined, sources);
    const locations = pickup.takePendingSave();
    if (locations === null) throw new Error('Expected spring water');
    expect(locations).toEqual([
        { ...empty, item: { ...empty.item, servings: 1, revision: 1, isRainwater: true } },
    ]);
    expect(pickup.weightGrams(playerId)).toBe(20);
    pickup.confirmSave();
    expect(pickup.weightGrams(playerId)).toBe(100);
    expect(sources.rainStockMs).toBe(0);
    const needs = { ...initialPlayerNeeds, thirstMs: 7_200_000 };
    expect(drinkWater({ locations, playerId, itemId, revision: 1, needs })).toEqual({
        needs,
        locations,
    });
    for (const revision of [0, 1]) {
        pickup.receiveSupplyUse('session', { ...collect, revision });
        pickup.step(near);
        expect(pickup.takePendingSave()).toBeNull();
    }
});

const lost = {
    type: 'expired',
    item: { ...empty.item, servings: 1, isRainwater: true, revision: 5 },
} as const;
const shop = { kind: 'waterBottle', itemId: groceryCrate.stock[1].itemId, servings: 1 } as const;
const bothLost = [lost, { type: 'expired', item: shop }] as const;
const take = { type: 'pickup-item', itemId, protocolVersion };

test('unvisited stock, a stored or carried bottle and even a distant body prevent recovery', () => {
    expect(springBottle([])).toBeNull();
    expect(springBottle([lost])).toBeNull();
    expect(springBottle([bothLost[1]])).toBeNull();
    expect(springBottle([empty, bothLost[1]])).toBeNull();
    expect(springBottle([{ type: 'ground', item: workshopWater.item }, bothLost[1]])).toBeNull();
    for (const storageId of [workshopCrate.id, groceryCrate.id]) {
        expect(springBottle([lost, { type: 'storage', storageId, item: shop }])).toBeNull();
    }

    const corpse = {
        corpseId: 'far',
        playerId,
        position: workshopTap.position,
        diedAtMs: 1000,
        expiresAtMs: 1000 + corpseSettings.lifetimeMs,
    };
    let nowMs = corpse.expiresAtMs - 1;
    const pickup = new LocalWorldPickup(
        [lost, { type: 'corpse', corpseId: corpse.corpseId, item: shop }],
        [corpse],
        () => nowMs,
    );
    const near = sessions(forestSpring.position);
    const movement = near.get('session');
    if (movement === undefined) throw new Error('Missing session');
    const snapshot = () => pickup.snapshot(movement);
    expect(pickup.stageExpiry(nowMs)).toBeNull();
    pickup.receive('session', take);
    pickup.step(near);
    expect(pickup.takePendingSave()).toBeNull();
    nowMs = corpse.expiresAtMs;
    expect(pickup.stageExpiry(nowMs)).toEqual([]);
    expect(pickup.takePendingSave()).toEqual(bothLost);
    expect(snapshot().groundItem).toBeNull();
    pickup.confirmSave();
    const bottle = { ...empty.item, revision: 6 };
    expect(snapshot().groundItem).toEqual({ ...bottle, position: forestSpring.bottlePosition });
    expect(isPickupSnapshot(snapshot())).toBe(true);
    pickup.receive('session', take);
    pickup.step(sessions(workshopTap.position));
    expect(pickup.takePendingSave()).toBeNull();
    pickup.receive('session', take);
    pickup.receive('second', take);
    pickup.step(new Map([...near, ['second', movement]]));
    expect(pickup.takePendingSave()).toEqual([{ ...empty, item: bottle }, bothLost[1]]);
    expect(snapshot().items).toEqual([]);
    pickup.confirmSave();
    expect(snapshot().groundItem).toBeNull();
    expect(snapshot().items).toEqual([{ ...bottle, cell: empty.cell }]);
    pickup.receive('session', take);
    pickup.step(near);
    pickup.receiveSupplyUse('session', { ...collect, revision: 5 });
    pickup.step(near);
    expect(pickup.takePendingSave()).toBeNull();
});

test('a full or overweight backpack leaves the bottle at the spring, filling reuses its own slot', () => {
    const packed = Array.from({ length: 12 }, (_, index) => ({
        ...empty,
        cell: { column: index % 4, row: Math.floor(index / 4) },
        item: { kind: 'knife' as const, itemId: String(index) },
    }));
    const heavy = packed
        .slice(0, 5)
        .map(location => ({ ...location, item: { ...location.item, kind: 'club' as const } }));
    for (const items of [packed, heavy]) {
        const pickup = new LocalWorldPickup([...bothLost, ...items]);
        pickup.receive('session', take);
        pickup.step(sessions(forestSpring.position));
        expect(pickup.takePendingSave()).toBeNull();
        expect(springBottle(pickup.stagedLocations())?.item).toMatchObject({ servings: 0 });
    }

    const fullGrid = [empty, ...packed.slice(1)];
    const refill = new LocalWorldPickup(fullGrid);
    refill.receiveSupplyUse('session', collect);
    refill.step(sessions(forestSpring.position));
    expect(refill.takePendingSave()?.[0]).toMatchObject({
        cell: empty.cell,
        item: { itemId, servings: 1, revision: 1 },
    });
});

test('the last instant before shutoff permits a refill but the boundary rejects it', () => {
    const connectedAtMs = 9 * workshopTap.supplyDurationMs;
    const cutoff = connectedAtMs + workshopTap.supplyDurationMs;
    const attempt = (worldTimeMs: number) => {
        const pickup = new LocalWorldPickup([empty]);
        pickup.receiveSupplyUse('session', command);
        pickup.step(sessions(workshopTap.position), undefined, undefined, undefined, {
            isTapRunning: isTapRunning({ worldTimeMs, connectedAtMs }),
        });

        return pickup.takePendingSave();
    };

    expect(attempt(cutoff - 1)?.[0]?.item).toMatchObject({ servings: 1 });
    expect(attempt(cutoff)).toBeNull();
    expect(attempt(cutoff + 1)).toBeNull();
});

test('a v24 world gets its own full day of supply exactly once and stays dry on restart', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-water-clock-'));
    const path = join(directory, 'world.sqlite');
    const connectedAtMs = 7 * workshopTap.supplyDurationMs;
    const stores: SoloWorldStore[] = [];
    const open = () => {
        const store = new SoloWorldStore(path);
        stores.push(store);

        return store;
    };

    try {
        const original = open();
        original.savePosition(workshopTap.position, connectedAtMs);
        original.close();
        const db = new DatabaseSync(path);
        try {
            db.exec(
                'ALTER TABLE solo_world DROP COLUMN water_connected_ms; PRAGMA user_version=24',
            );
        } finally {
            db.close();
        }

        const migrated = open();
        expect(migrated.waterConnectedAtMs).toBe(connectedAtMs);
        const cutoff = connectedAtMs + workshopTap.supplyDurationMs;
        migrated.savePosition(workshopTap.position, cutoff - 1);
        migrated.close();

        const before = open();
        expect(
            isTapRunning({
                worldTimeMs: before.initialWorldTimeMs,
                connectedAtMs: before.waterConnectedAtMs,
            }),
        ).toBe(true);
        before.savePosition(workshopTap.position, cutoff);
        before.close();

        const after = open();
        expect(after.waterConnectedAtMs).toBe(connectedAtMs);
        expect(
            isTapRunning({
                worldTimeMs: after.initialWorldTimeMs,
                connectedAtMs: after.waterConnectedAtMs,
            }),
        ).toBe(false);
    } finally {
        for (const store of stores) store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('rain fills an unloaded barrel, preserves fractions, caps overflow and skips fog', () => {
    const hour = 3_600_000;
    const start = { worldTimeMs: 0, stockMs: 0 };
    const capacity = rainBarrel.capacity * rainBarrel.rainMsPerServing;
    expect(rainStockAt(start, weatherSettings.rainStartsAtWorldMs)).toBe(0);
    expect(rainStockAt(start, 5.5 * hour)).toBe(1.5 * hour);
    expect(rainStockAt(start, 9 * hour)).toBe(capacity);
    expect(rainStockAt(start, 100 * weatherSettings.cycleWorldMs)).toBe(capacity);
    const afterDraw = { worldTimeMs: 9 * hour, stockMs: capacity - hour };
    expect(rainStockAt(afterDraw, 16 * hour)).toBe(capacity - hour);
    expect(rainStockAt(afterDraw, 16.5 * hour)).toBe(capacity - hour / 2);
    const fog = { worldTimeMs: 24 * hour, stockMs: 0 };
    expect(rainStockAt(fog, 40 * hour)).toBe(0);
    expect(rainStockAt(fog, 41 * hour)).toBe(hour);
    expect(rainStockAt({ worldTimeMs: 47 * hour, stockMs: 1 }, 53 * hour)).toBe(hour + 1);
});

test('drawing rain spends one portion only for a valid transfer and untreated water cannot be drunk', () => {
    const pickup = new LocalWorldPickup([empty]);
    const water = { isTapRunning: false, rainStockMs: rainBarrel.rainMsPerServing - 1 };
    const draw = (position: WorldPosition, revision = 0) => {
        pickup.receiveSupplyUse('session', { ...command, type: 'collect-rain', revision });
        pickup.step(sessions(position), undefined, undefined, undefined, water);
    };
    draw(rainBarrel.position);
    expect(pickup.takePendingSave()).toBeNull();
    expect(water.rainStockMs).toBe(rainBarrel.rainMsPerServing - 1);

    water.rainStockMs = 2 * rainBarrel.rainMsPerServing + 1;
    draw(workshopTap.position);
    draw(rainBarrel.position, 1);
    expect(pickup.takePendingSave()).toBeNull();
    draw(rainBarrel.position);
    const locations = pickup.takePendingSave();
    if (locations === null) throw new Error('Expected rainwater in the bottle');
    expect(locations[0]?.item).toMatchObject({ servings: 1, isRainwater: true, revision: 1 });
    pickup.confirmSave();
    draw(rainBarrel.position);
    draw(rainBarrel.position, 1);
    expect(pickup.takePendingSave()).toBeNull();
    expect(water.rainStockMs).toBe(rainBarrel.rainMsPerServing + 1);

    const needs = { ...initialPlayerNeeds, thirstMs: 7_200_000 };
    const after = drinkWater({ locations, playerId, itemId, needs, revision: 1 });
    expect(after.needs).toBe(needs);
    expect(after.locations).toBe(locations);
});

test('v25 migration starts empty and rain accumulates without visiting the workshop', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-rain-'));
    const path = join(directory, 'world.sqlite');
    const start = weatherSettings.rainEndsAtWorldMs;
    try {
        const original = new SoloWorldStore(path);
        original.savePosition(original.initialWorld.position, start);
        original.close();
        const db = new DatabaseSync(path);
        try {
            db.exec(
                'ALTER TABLE solo_world DROP COLUMN rain_stock_ms; ALTER TABLE solo_world DROP COLUMN rain_checked_ms; PRAGMA user_version=25',
            );
        } finally {
            db.close();
        }

        const migrated = new SoloWorldStore(path);
        try {
            expect(migrated.initialRainCollector).toEqual({ worldTimeMs: start, stockMs: 0 });
            migrated.savePosition(migrated.initialWorld.position, 17 * 3_600_000);
        } finally {
            migrated.close();
        }

        const after = new SoloWorldStore(path);
        try {
            expect(rainStockAt(after.initialRainCollector, after.initialWorldTimeMs)).toBe(
                rainBarrel.rainMsPerServing,
            );
        } finally {
            after.close();
        }
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('one confirmed tablet treats only the current rain serving in the same backpack', () => {
    const tablet = {
        ...empty,
        cell: { column: 1, row: 0 },
        item: { kind: 'waterTablet', itemId: workshopCrate.tablet.itemId },
    } as const;
    const rain = {
        ...empty,
        item: { ...empty.item, servings: 1, isRainwater: true, revision: 1 },
    } as const;
    const locations = [tablet, rain];
    const input = { locations, itemId, tabletId: tablet.item.itemId, revision: 1, playerId };
    const clean = { ...empty, item: { ...empty.item, servings: 1, revision: 1 } } as const;
    for (const invalid of [
        [tablet, empty],
        [tablet, clean],
        [rain],
        [{ ...tablet, playerId: 'other' }, rain],
        [tablet, { ...rain, playerId: 'other' }],
    ]) {
        expect(prepareWater({ ...input, locations: invalid })).toBe(invalid);
    }
    expect(prepareWater({ ...input, revision: 0 })).toBe(locations);
    expect(prepareWater({ ...input, tabletId: 'gone' })).toBe(locations);
    const prepared = prepareWater(input);
    expect(prepared).toEqual([
        { type: 'consumed', item: tablet.item },
        { ...clean, item: { ...clean.item, revision: 2 } },
    ]);
    expect(prepareWater({ ...input, locations: prepared })).toBe(prepared);
    const needs = { ...initialPlayerNeeds, thirstMs: 7_200_000 };
    expect(drinkWater({ ...input, locations: prepared, needs }).needs).toBe(needs);
    expect(drinkWater({ ...input, revision: 2, locations: prepared, needs }).needs.thirstMs).toBe(
        0,
    );

    const pickup = new LocalWorldPickup(locations);
    pickup.receiveSupplyUse('session', {
        ...command,
        type: 'prepare-water',
        revision: 1,
        tabletId: tablet.item.itemId,
    });
    pickup.leave('session');
    pickup.step(sessions(workshopTap.position));
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.stagedLocations()).toEqual(locations);
});
