import {
    baseSites,
    corpseSettings,
    fireTower,
    groceryApple,
    initialGroundItem,
    pickupSettings,
    supplyChest,
    towerCache,
    workshopRation,
    workshopWater,
} from '@zombi-survive/content';
import { copyItem, type Item, type ItemLocation, type WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isBuildTowerCacheCommand,
    isPickupSnapshot,
    isTransferTowerCacheCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    buildTowerCache,
    installedWalls,
    inventoryWeightGrams,
    isFoodSpoiled,
    overlapsObstacle,
    playerInventory,
    transferChestItem,
    transferTowerCacheItem,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const hour = 3_600_000;
const playerId = 'hiker';
const playerAt = (position: WorldPosition) => ({
    playerId,
    position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
});
const player = playerAt(towerCache.position);
const movement = createMovementSnapshot('trail', 1, player, null);
const target = { siteId: fireTower.id, baseRevision: 3000, protocolVersion, inventoryVersion };
const board = (batch: number, index: number) => ({
    itemId: `deadwood:restock:${String(batch)}:plank:${String(index)}`,
    kind: 'plank' as const,
});
const carried = (item: Item, column = 0, row = 0) => ({
    type: 'container' as const,
    item,
    playerId,
    cell: { column, row },
});
const boards = [carried(board(3000, 1)), carried(board(3000, 2), 2)];
const build = {
    ...target,
    type: 'build-tower-cache',
    plankIds: boards.map(({ item }) => item.itemId),
} as const;
const built = buildTowerCache({ ...build, player, locations: boards });
const bottle = {
    itemId: workshopWater.item.itemId,
    kind: 'waterBottle',
    servings: 1,
    revision: 7,
    isRainwater: true,
} as const;
const fruit = { ...copyItem(groceryApple), kind: 'apple', harvestedAtWorldMs: hour } as const;
const ration = copyItem(workshopRation);
const store = { ...target, type: 'store-in-cache', itemId: bottle.itemId } as const;
const take = { ...store, type: 'take-from-cache' } as const;
const cached = (item: Item) => ({ type: 'storage' as const, storageId: towerCache.id, item });
const full = [...built, cached(bottle), cached(fruit)];

test('both boards are installed once on a clear section of the v1 approach', () => {
    const to = towerCache.position;
    const obstacles = worldObstacles(loadWorldChunks({ positions: [to], previousChunks: [] }));
    const range = pickupSettings.rangeMeters;
    const blocked = obstacles.filter(obstacle =>
        overlapsObstacle(to, {
            ...obstacle,
            minXMeters: obstacle.minXMeters - range,
            maxXMeters: obstacle.maxXMeters + range,
            minYMeters: obstacle.minYMeters - range,
            maxYMeters: obstacle.maxYMeters + range,
        }),
    );
    expect(blocked).toEqual([]);
    expect(to.xMeters - fireTower.position.xMeters).toBeGreaterThan(2 * range);

    const input = { ...build, player, locations: boards };
    const edge = (delta: number) => playerAt({ ...to, xMeters: to.xMeters + delta });
    expect(buildTowerCache({ ...input, player: edge(1.5) })).toEqual(built);
    expect(built).toEqual(
        boards.map(({ item }) => ({ type: 'tower-cache', siteId: fireTower.id, item })),
    );
    expect(installedWalls(built)).toBeUndefined();
    const spare = [...built, carried(board(6000, 1)), carried(board(6000, 2), 2)];
    expect(
        buildTowerCache({
            ...input,
            locations: spare,
            plankIds: [board(6000, 1).itemId, board(6000, 2).itemId],
        }),
    ).toBe(spare);
    for (const change of [
        { player: edge(1.501) },
        { player: { ...player, playerId: 'other' } },
        { siteId: baseSites[0].id },
        { plankIds: [board(3000, 1).itemId, board(3000, 1).itemId] },
        { plankIds: [board(3000, 1).itemId, 'missing'] },
        { plankIds: [] },
    ])
        expect(buildTowerCache({ ...input, ...change })).toBe(boards);
});

test('wire versions, stale revisions and uncommitted changes cannot expose a second cache', () => {
    expect(isBuildTowerCacheCommand(build)).toBe(true);
    expect(isTransferTowerCacheCommand(store)).toBe(true);
    expect(isTransferTowerCacheCommand(take)).toBe(true);
    expect(isTransferTowerCacheCommand({ ...take, itemId: '' })).toBe(false);
    expect(isBuildTowerCacheCommand({ ...build, plankIds: ['same', 'same'] })).toBe(false);
    for (const change of [
        { baseRevision: undefined },
        { baseRevision: -1 },
        { siteId: '' },
        { inventoryVersion: 0 },
        { protocolVersion: 0 },
    ]) {
        expect(isBuildTowerCacheCommand({ ...build, ...change })).toBe(false);
        expect(isTransferTowerCacheCommand({ ...store, ...change })).toBe(false);
    }
    const pickup = new LocalWorldPickup(boards);
    const legacy = { supportsTowerCache: false };
    const before = pickup.snapshot(movement);
    expect(before.canBuildTowerCache).toBe(true);
    expect(isPickupSnapshot(before)).toBe(true);
    expect(isPickupSnapshot({ ...before, canBuildTowerCache: 'yes' })).toBe(false);
    expect(pickup.snapshot(movement, legacy)).not.toHaveProperty('canBuildTowerCache');
    for (const command of [build, store, take]) {
        const request = (baseRevision: number) => {
            pickup.receiveSupplyUse('a', command);

            return pickup.step(new Map([['a', movement]]), undefined, undefined, undefined, {
                isTapRunning: false,
                baseRevision,
            });
        };
        expect(request(6000)).toEqual([]);
        expect(request(3000)).toMatchObject([{ command }]);
    }
    pickup.stageLocations(built);
    expect(pickup.takePendingSave()).toEqual(built);
    expect(pickup.snapshot(movement)).toEqual(before);
    pickup.confirmSave();
    const after = pickup.snapshot(movement);
    expect(after).not.toHaveProperty('canBuildTowerCache');
    expect(after.storage).toEqual({
        storageId: towerCache.id,
        position: towerCache.position,
        items: [],
    });
    expect(isPickupSnapshot(after)).toBe(true);
    expect(isPickupSnapshot({ ...after, canBuildTowerCache: true })).toBe(false);
    expect(pickup.snapshot(movement, legacy).storage).toBeUndefined();
    expect(pickup.snapshot(movement, { supportsPlanks: false }).storage).toBeUndefined();
});

test('only carried supplies fit, without resetting age or treating stored water', () => {
    const supplies = [...built, carried(bottle), carried(fruit, 1), carried(ration, 2)];
    const input = { ...store, player, locations: supplies };
    const loaded = transferTowerCacheItem(input);
    expect(loaded).toContainEqual(cached(bottle));
    expect(transferTowerCacheItem({ ...input, locations: loaded })).toBe(loaded);
    const both = transferTowerCacheItem({ ...input, locations: loaded, itemId: fruit.itemId });
    expect(both).toEqual([...full, carried(ration, 2)]);
    expect(transferTowerCacheItem({ ...input, locations: both, itemId: ration.itemId })).toBe(both);
    expect(isFoodSpoiled(fruit, 13 * hour - 1)).toBe(false);
    const unpacked = transferTowerCacheItem({ ...take, player, locations: both });
    expect(unpacked).toContainEqual(carried(bottle));
    expect(transferTowerCacheItem({ ...take, player, locations: unpacked })).toBe(unpacked);
    const returned = transferTowerCacheItem({
        ...take,
        player,
        locations: unpacked,
        itemId: fruit.itemId,
    });
    expect(returned).toEqual(supplies);
    expect(isFoodSpoiled(fruit, 13 * hour)).toBe(true);
    for (const item of [
        copyItem(initialGroundItem),
        { ...bottle, servings: 0 as const },
        board(6000, 1),
    ]) {
        const locations = [...built, carried(item)];
        expect(transferTowerCacheItem({ ...input, locations, itemId: item.itemId })).toBe(
            locations,
        );
    }
    for (const change of [
        { player: playerAt(fireTower.position) },
        { siteId: baseSites[0].id },
        { player: { ...player, playerId: 'other' } },
    ])
        expect(transferTowerCacheItem({ ...input, ...change })).toBe(supplies);
    const missing = [carried(bottle)];
    expect(transferTowerCacheItem({ ...input, locations: missing })).toBe(missing);
});

test('the cache also accepts rations and dried tomatoes before a hike', () => {
    const dried = { kind: 'dried-tomato', itemId: 'tomato', harvestedAtWorldMs: hour } as const;
    const locations = [...built, carried(dried), carried(ration, 1)];
    const first = transferTowerCacheItem({ ...store, player, locations, itemId: dried.itemId });
    const second = transferTowerCacheItem({
        ...store,
        player,
        locations: first,
        itemId: ration.itemId,
    });

    expect(second).toEqual([...built, cached(dried), cached(ration)]);
});

test('both capacity limits and the original source are enforced on withdrawal', () => {
    const crowded = Array.from({ length: 12 }, (_, i) =>
        carried({ kind: 'ration', itemId: String(i) }, i % 4, Math.floor(i / 4)),
    );
    const heavy = [...addStarterWeapons([], playerId), carried(ration)];
    expect(inventoryWeightGrams(playerInventory(crowded, playerId))).toBe(960);
    expect(inventoryWeightGrams(playerInventory(heavy, playerId))).toBe(1980);
    for (const gear of [crowded, heavy]) {
        const locations = [...full, ...gear];
        expect(transferTowerCacheItem({ ...take, player, locations })).toBe(locations);
    }
    const home = baseSites[0];
    const siteId = home.id;
    const slot = home.chestSlots[0];
    const locations = [
        ...full,
        ...[1, 2].map(index => ({ type: 'foundation' as const, siteId, item: board(6000, index) })),
        ...[1, 2].map(index => ({
            type: 'chest' as const,
            siteId,
            slot: slot.side,
            item: board(9000, index),
        })),
        { ...cached(ration), storageId: supplyChest.id },
    ];
    expect(installedWalls(locations)?.chest?.count).toBe(1);
    expect(transferTowerCacheItem({ ...take, player, locations, itemId: ration.itemId })).toBe(
        locations,
    );
    expect(
        transferChestItem({
            type: 'take-from-chest',
            siteId,
            slot: slot.side,
            player: playerAt(slot.position),
            locations,
            itemId: bottle.itemId,
        }),
    ).toBe(locations);
    const pickup = new LocalWorldPickup(locations);
    pickup.receive('a', { type: 'pickup-item', protocolVersion, itemId: bottle.itemId });
    pickup.step(new Map([['a', movement]]));
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement).storage?.items).toEqual([bottle, fruit]);
});

test('the body expires without taking the cache or regenerating its supplies', () => {
    const body = {
        playerId,
        position: player.position,
        corpseId: 'body',
        diedAtMs: 1000,
        expiresAtMs: 1000 + corpseSettings.lifetimeMs,
    };
    const pickup = new LocalWorldPickup([...full, carried(ration)], [], () => body.diedAtMs);
    pickup.stageDeath(body);
    expect(pickup.takePendingSave()).toEqual([
        ...full,
        { type: 'corpse', corpseId: body.corpseId, item: ration },
    ]);
    pickup.confirmSave();
    pickup.setCorpses([body]);
    expect(pickup.stageExpiry(body.expiresAtMs)).toEqual([]);
    expect(pickup.takePendingSave()).toEqual([...full, { type: 'expired', item: ration }]);
});

test('save validation requires one complete cache with two uncooled supplies at most', () => {
    const equipment = addStarterWeapons(
        [{ type: 'ground', item: initialGroundItem }],
        playerId,
    ).map(row =>
        row.item.kind === 'axe' ? { type: 'hands' as const, playerId, item: row.item } : row,
    );
    const manifest = [workshopWater.item, groceryApple, workshopRation];
    const read = (rows: readonly ItemLocation[]) =>
        readSavedItems(JSON.stringify(rows), playerId, manifest);
    const old = [
        ...equipment,
        ...boards,
        carried(bottle, 0, 2),
        carried(fruit, 1, 2),
        carried(ration, 2, 2),
    ];
    const packed = [...equipment, ...full, carried(ration, 2, 2)];
    expect(read(old)).toEqual(old);
    expect(read(packed)).toEqual(packed);
    for (const corrupt of [
        packed.filter(row => row.type !== 'tower-cache'),
        packed.map(row => (row.type === 'tower-cache' ? { ...row, siteId: baseSites[0].id } : row)),
        packed.map(row => (row.type === 'tower-cache' ? { ...row, playerId } : row)),
        packed.map(row => (row.item.itemId === board(3000, 1).itemId ? carried(row.item) : row)),
        packed.map(row => (row.item.itemId === ration.itemId ? cached(ration) : row)),
        packed.map(row =>
            row.item.itemId === bottle.itemId
                ? cached({ kind: 'waterBottle', itemId: bottle.itemId, servings: 0 })
                : row,
        ),
        packed.map(row =>
            row.item.itemId === fruit.itemId ? cached({ ...fruit, chilledAtWorldMs: hour }) : row,
        ),
        packed.map(row => {
            if (row.item.kind === 'knife') return cached(row.item);

            return row.item.itemId === fruit.itemId ? carried(fruit, 1, 2) : row;
        }),
    ])
        expect(() => read(corrupt)).toThrow('invalid item location');
});
