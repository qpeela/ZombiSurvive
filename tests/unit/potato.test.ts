import {
    farmstead,
    forestSpring,
    fridge,
    itemWeightGrams,
    workshopCrate,
} from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isAppleCommand,
    isGardenCommand,
    isPickupSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    foodSpoilsAtWorldMs,
    harvestPotato,
    initialPlayerNeeds,
    isFoodSpoiled,
    pickUpItem,
    resolveMovement,
    useApple,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldLootTimers } from '../../apps/server/src/local-world-loot-timers.ts';
import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

const hour = 3_600_000;
const [north, south] = farmstead.rows;
const playerId = 'gardener';
const player = {
    playerId,
    position: north.position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
};
const harvest = {
    type: 'harvest-potato',
    itemId: north.id,
    protocolVersion,
    inventoryVersion,
    revision: 0,
} as const;
const initial = {
    playerId,
    rowId: north.id,
    worldTimeMs: hour,
    readyAtWorldMs: 0,
    revision: 0,
    locations: [],
} as const;

test('the v1 trail reaches both rows and the farmhouse without displacing old loot', () => {
    const path = [
        forestSpring.position,
        ...farmstead.trail,
        north.position,
        south.position,
        north.position,
        farmstead.trail[2],
        farmstead.entrance,
    ];
    const chunks = loadWorldChunks({ positions: path, previousChunks: [] });
    const obstacles = chunks.flatMap(chunk => chunk.obstacles);
    const loot = chunks.flatMap(chunk => generateChunkLoot(chunk));
    let from: WorldPosition = forestSpring.position;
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

test('only a current, reachable row can be picked by a living player', () => {
    const pickup = new LocalWorldPickup([]);
    const timers = new LocalWorldLootTimers();
    const state = { ...createMovementSnapshot('world', 1, player, null), worldTimeMs: hour };
    const step = (command: unknown, health = 100) => {
        pickup.receiveSupplyUse('first', command);
        pickup.step(new Map([['first', state]]), () => health, undefined, undefined, {
            isTapRunning: false,
            lootTimers: timers,
        });
    };
    expect(isGardenCommand(harvest)).toBe(true);
    for (const revision of [-1, 0.1, undefined, '0', Infinity]) {
        expect(isGardenCommand({ ...harvest, revision })).toBe(false);
    }
    step({ ...harvest, itemId: 'unknown' });
    step({ ...harvest, itemId: south.id });
    step({ ...harvest, revision: 1 });
    step(harvest, 0);
    expect(pickup.takePendingSave()).toBeNull();
    expect(timers.pendingSave()).toBeNull();
    step(harvest);
    expect(pickup.takePendingSave()).toHaveLength(1);
    pickup.confirmSave();
    timers.confirmSave();
    const snapshot = { ...pickup.snapshot(state), ...timers.potatoRowsNear(north.position) };
    expect(isPickupSnapshot(snapshot)).toBe(true);
    const row = { rowId: north.id, readyAtWorldMs: 61 * hour };
    expect(snapshot.potatoRows).toEqual([row, { rowId: south.id, readyAtWorldMs: 0 }]);
    expect(timers.potatoRowsNear(workshopCrate.position)).toEqual({});
    for (const potatoRows of [null, [row, row], [{ ...row, readyAtWorldMs: -1 }]]) {
        expect(isPickupSnapshot({ ...snapshot, potatoRows })).toBe(false);
    }
    expect(
        isPickupSnapshot({
            ...snapshot,
            items: [{ ...snapshot.items[0], harvestedAtWorldMs: -1 }],
        }),
    ).toBe(false);
});

test('weight and every occupied cell independently prevent a harvest', () => {
    const fullGrid: ItemLocation[] = Array.from({ length: 12 }, (_, index) => ({
        type: 'container',
        playerId,
        item: { kind: 'ration', itemId: String(index) },
        cell: { column: index % 4, row: Math.floor(index / 4) },
    }));
    expect(harvestPotato({ ...initial, locations: fullGrid })).toBeNull();
    expect(
        harvestPotato({ ...initial, locations: fullGrid.slice(1) })?.locations.at(-1),
    ).toMatchObject({
        type: 'container',
        cell: { column: 0, row: 0 },
    });
    expect(harvestPotato({ ...initial, locations: addStarterWeapons([], playerId) })).toBeNull();
    expect(harvestPotato({ ...initial, worldTimeMs: Number.MAX_SAFE_INTEGER })).toBeNull();
});

test('a late harvest resets only its own deadline and never banks extra potatoes', () => {
    const first = harvestPotato(initial);
    if (first === null) throw new Error('Missing first harvest');
    const deadline = 61 * hour;
    expect(first.readyAtWorldMs).toBe(deadline);
    const next = { ...initial, ...first, revision: deadline, worldTimeMs: deadline };
    expect(harvestPotato({ ...next, worldTimeMs: deadline - 1 })).toBeNull();
    expect(harvestPotato({ ...next, revision: 0 })).toBeNull();
    expect(harvestPotato(next)?.locations).toHaveLength(2);
    const late = harvestPotato({ ...next, worldTimeMs: 150 * hour });
    if (late === null) throw new Error('Missing late harvest');
    expect(late.readyAtWorldMs).toBe(210 * hour);
    expect(late.locations).toHaveLength(2);
    expect(late.locations[0]).toEqual(first.locations[0]);
    expect(late.locations[1]?.item.itemId).not.toBe(late.locations[0]?.item.itemId);
    expect(
        harvestPotato({ ...next, ...late, revision: late.readyAtWorldMs, worldTimeMs: 150 * hour }),
    ).toBeNull();
});

test('potato freshness counts only powered fridge hours at the slower rate', () => {
    const potato = harvestPotato(initial)?.locations[0]?.item;
    if (potato?.kind !== 'potato') throw new Error('Missing potato');
    expect(itemWeightGrams(potato)).toBe(200);
    expect(foodSpoilsAtWorldMs(potato, hour)).toBe(49 * hour);
    const location = {
        type: 'storage',
        storageId: fridge.id,
        item: { ...potato, chilledAtWorldMs: 2 * hour },
    } as const;
    const picked = pickUpItem({
        location,
        player: { ...player, position: fridge.position },
        storage: { storageId: fridge.id, position: fridge.position },
        itemId: potato.itemId,
        obstacles: [],
        worldTimeMs: 24 * hour,
        powerCutoffMs: 10 * hour,
    });
    if (picked.type !== 'container' || picked.item.kind !== 'potato')
        throw new Error('Missing stored potato');
    expect(isFoodSpoiled(picked.item, 55 * hour - 1)).toBe(false);
    expect(isFoodSpoiled(picked.item, 55 * hour)).toBe(true);
});

test('discard only spoiled owned tubers and bound the history over repeated harvests', () => {
    expect(isAppleCommand({ ...harvest, type: 'eat-potato' })).toBe(false);
    let locations: readonly ItemLocation[] = [];
    let readyAtWorldMs = 0;
    const ids = new Set<string>();
    for (let cycle = 0; cycle < 32; cycle++) {
        const result = harvestPotato({
            ...initial,
            locations,
            worldTimeMs: readyAtWorldMs,
            revision: readyAtWorldMs,
            readyAtWorldMs,
        });
        const item = result?.locations[0]?.item;
        if (result === null || item?.kind !== 'potato') throw new Error('Missing crop');
        expect(result.locations).toHaveLength(1);
        ids.add(item.itemId);
        const discard = {
            kind: 'discard-potato',
            locations: result.locations,
            itemId: item.itemId,
            playerId,
            worldTimeMs: item.harvestedAtWorldMs + 48 * hour,
            needs: initialPlayerNeeds,
        } as const;
        expect(useApple({ ...discard, playerId: 'other' }).locations).toBe(result.locations);
        expect(useApple({ ...discard, worldTimeMs: discard.worldTimeMs - 1 }).locations).toBe(
            result.locations,
        );
        locations = useApple(discard).locations;
        expect(locations).toMatchObject([{ type: 'consumed', item }]);
        expect(useApple({ ...discard, locations }).locations).toBe(locations);
        readyAtWorldMs = result.readyAtWorldMs;
    }

    expect(ids.size).toBe(32);
});
