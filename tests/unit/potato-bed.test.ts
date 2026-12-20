import { baseSites, garden, initialGroundItem, workshopHearth } from '@zombi-survive/content';
import type { ItemLocation, PotatoBedAction } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isDismantleBaseCommand,
    isPotatoBedCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    changePotatoBed,
    cropStatus,
    dismantleBase,
    fillBottle,
    growthMs,
    installedWalls,
    isFoodSpoiled,
    playerInventory,
    stepCooking,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { potatoBedTarget } from '../../apps/client/src/potato-bed.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const hour = 3_600_000;
const [mill, farm] = baseSites;
const playerId = 'gardener';
const player = {
    playerId,
    position: mill.potatoBed.position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
};
const deck = [1, 2].map(index => ({
    type: 'foundation' as const,
    siteId: mill.id,
    item: { kind: 'plank' as const, itemId: `deadwood:restock:3000:plank:${String(index)}` },
}));
const seed = {
    type: 'container',
    playerId,
    cell: { column: 0, row: 0 },
    item: { kind: 'potato', itemId: 'potato-north:restock:216000000', harvestedAtWorldMs: 0 },
} as const;
const water = {
    type: 'container',
    playerId,
    cell: { column: 1, row: 0 },
    item: { kind: 'waterBottle', itemId: 'water', servings: 1, revision: 1, isRainwater: true },
} as const;
const prepare = { kind: 'prepare' } as const;
const plant = { kind: 'plant', itemId: seed.item.itemId } as const;
const irrigate = { kind: 'water', itemId: 'water', revision: 1 } as const;
const harvest = { kind: 'harvest' } as const;
const work = (locations: readonly ItemLocation[], action: PotatoBedAction, worldTimeMs = 0) =>
    changePotatoBed({ player, siteId: mill.id, locations, action, worldTimeMs });
const empty = work([...deck, seed, water], prepare);
const planted = work(empty, plant);
const wet = work(planted, irrigate);
const crop = (locations: readonly ItemLocation[]) => {
    const bed = installedWalls(locations)?.potatoBed;
    if (bed === undefined || bed === null || bed === 'empty') throw new Error('Missing crop');

    return bed;
};

test.each(baseSites)(
    '$id requires a matching deck, range and a fresh potato from this pack',
    site => {
        const locations = [...deck.map(row => ({ ...row, siteId: site.id })), seed];
        const input = {
            locations,
            action: prepare,
            worldTimeMs: 0,
            siteId: site.id,
            player: { ...player, position: site.potatoBed.position },
        };
        expect(changePotatoBed({ ...input, player: { ...player, position: site.position } })).toBe(
            locations,
        );
        expect(changePotatoBed({ ...input, siteId: 'old' })).toBe(locations);
        expect(changePotatoBed({ ...input, action: plant })).toBe(locations);
        expect(changePotatoBed({ ...input, locations: [seed] })).toEqual([seed]);
        const prepared = changePotatoBed(input);
        expect(changePotatoBed({ ...input, locations: prepared })).toBe(prepared);
        const planting = { ...input, locations: prepared, action: plant };
        expect(
            changePotatoBed({ ...planting, player: { ...input.player, playerId: 'other' } }),
        ).toBe(prepared);
        expect(changePotatoBed({ ...planting, worldTimeMs: 48 * hour })).toBe(prepared);
        expect(changePotatoBed({ ...planting, action: { ...plant, itemId: 'other' } })).toBe(
            prepared,
        );
        const next = changePotatoBed({ ...planting, worldTimeMs: 48 * hour - 1 });
        expect(playerInventory(next, playerId)).toHaveLength(0);
        expect(changePotatoBed({ ...planting, locations: next })).toBe(next);
        expect(crop(next).plantedAtWorldMs).toBe(48 * hour - 1);
    },
);

test('one potato can finish only one of planting and the hearth recipe', () => {
    const drinking = {
        ...water,
        item: { kind: 'waterBottle', itemId: 'water', servings: 1, revision: 1 },
    } as const;
    const pack = work([...deck, seed, drinking], prepare);
    const cook = (locations: readonly ItemLocation[]) =>
        stepCooking({
            locations,
            playerId,
            itemId: plant.itemId,
            bottleId: 'water',
            revision: 1,
            hearthUntilWorldMs: hour,
            worldTimeMs: 0,
            ticks: workshopHearth.cookTicks,
            workshop: {
                doorHealth: 4,
                doorRevision: 0,
                doorOpen: true,
                windowRevision: 0,
                windowOpen: false,
                hearthUntilWorldMs: hour,
            },
        });
    const meal = cook(pack);
    if (meal === null) throw new Error('Expected a meal');
    expect(work(meal.locations, plant)).toBe(meal.locations);
    const growing = work(pack, plant);
    expect(cook(growing)).toBeNull();
    expect(work(growing, irrigate)).toBe(growing);
    expect(growing).toContainEqual(drinking);
});

test('two waterings count only wet time, stop at maturity and yield two distinct fresh tubers once', () => {
    expect(work(planted, { ...irrigate, revision: 0 })).toBe(planted);
    expect(work(planted, harvest, 80 * hour)).toBe(planted);
    expect(work(wet, irrigate)).toBe(wet);
    const first = crop(wet);
    expect(cropStatus(first, 30 * hour - 1)).toBe('wet');
    expect(cropStatus(first, 30 * hour)).toBe('dry');
    expect(growthMs(first, 80 * hour)).toBe(30 * hour);
    const refilled = fillBottle({
        locations: wet,
        playerId,
        itemId: 'water',
        revision: 2,
        isRainwater: true,
    });
    const second = { ...irrigate, revision: 3 };
    expect(work(refilled, second, 30 * hour - 1)).toBe(refilled);
    expect(work(refilled, irrigate, 80 * hour)).toBe(refilled);
    const watered = work(refilled, second, 80 * hour);
    expect(work(watered, harvest, 98 * hour - 1)).toBe(watered);
    expect(cropStatus(crop(watered), 98 * hour)).toBe('ready');
    expect(work(watered, second, 110 * hour)).toBe(watered);
    const collected = work(watered, harvest, 150 * hour);
    const batch = playerInventory(collected, playerId).filter(item => item.kind === 'potato');
    expect(batch).toHaveLength(2);
    expect(new Set(batch.map(item => item.itemId)).size).toBe(2);
    expect(batch[0]?.cell).not.toEqual(batch[1]?.cell);
    for (const potato of batch) {
        expect(isFoodSpoiled(potato, 198 * hour - 1)).toBe(false);
        expect(isFoodSpoiled(potato, 198 * hour)).toBe(true);
    }
    expect(work(collected, harvest, 151 * hour)).toBe(collected);
    expect(installedWalls(collected)?.potatoBed).toBe('empty');
});

const mature = {
    plantedAtWorldMs: 0,
    wateredAtWorldMs: 30 * hour,
    grownMs: 30 * hour,
};
const ready = deck.map((row, index) =>
    index === 0 ? { ...row, type: 'potato-bed' as const, potatoBed: mature } : row,
);

test('the next harvest keeps the uneaten tuber and replaces only the spent seed record', () => {
    const first = work([...ready, water], harvest, 48 * hour);
    const [seedling, spare] = playerInventory(first, playerId).filter(
        item => item.kind === 'potato',
    );
    if (!seedling || !spare) throw new Error('Expected two potatoes');

    const replanted = work(first, { kind: 'plant', itemId: seedling.itemId }, 48 * hour);
    const refilled = fillBottle({
        locations: work(replanted, irrigate, 48 * hour),
        playerId,
        itemId: 'water',
        revision: 2,
        isRainwater: true,
    });
    const watered = work(refilled, { ...irrigate, revision: 3 }, 78 * hour);
    const second = work(watered, harvest, 96 * hour);
    const tubers = playerInventory(second, playerId).filter(item => item.kind === 'potato');
    expect(tubers).toContainEqual(spare);
    expect(tubers.filter(item => !isFoodSpoiled(item, 96 * hour))).toHaveLength(2);
    expect(new Set(tubers.map(item => item.itemId)).size).toBe(3);
    expect(second.some(row => row.item.itemId === seedling.itemId)).toBe(false);
});

test('one free cell, no free cells or capacity for just one tuber leave the entire harvest in the soil', () => {
    const packed = Array.from({ length: 12 }, (_, index) => ({
        type: 'container' as const,
        playerId,
        cell: { column: index % 4, row: Math.floor(index / 4) },
        item: { kind: 'cloth' as const, itemId: String(index) },
    }));
    const heavy = addStarterWeapons(ready, playerId).filter(row => row.item.kind !== 'knife');
    for (const [locations, reason] of [
        [[...ready, ...packed], 'ячейки'],
        [[...ready, ...packed.slice(1)], 'ячейки'],
        [heavy, 'Разгрузите'],
    ] as const) {
        const walls = installedWalls(locations);
        if (walls === undefined) throw new Error('Missing base');

        const items = playerInventory(locations, playerId);
        const target = potatoBedTarget({ walls, baseRevision: 1, items, worldTimeMs: 48 * hour });
        expect(target?.blockedReason).toContain(reason);
        expect(work(locations, harvest, 48 * hour)).toBe(locations);
    }
    expect(
        playerInventory(work([...ready, ...packed.slice(2)], harvest, 48 * hour), playerId),
    ).toHaveLength(12);
});

test('relocation waits for a cleared bed and removing an occupied one requires its own confirmation', () => {
    const input = { siteId: mill.id, sectionId: 'potato-bed', player };
    const entrance = {
        ...input,
        sectionId: 'foundation',
        player: { ...player, position: mill.position },
    };
    for (const locations of [empty, planted, ready]) {
        expect(dismantleBase({ ...entrance, locations })).toBe(locations);
        const remove = { ...input, locations };
        expect(dismantleBase({ ...remove, confirmCropAtWorldMs: 100 })).toBe(locations);
        expect(dismantleBase({ ...remove, player: entrance.player })).toBe(locations);
        if (locations !== empty) expect(dismantleBase(remove)).toBe(locations);
        const cleared = dismantleBase(
            locations === empty ? remove : { ...remove, confirmCropAtWorldMs: 0 },
        );
        expect(installedWalls(cleared)?.potatoBed).toBeNull();
        expect(installedWalls(dismantleBase({ ...entrance, locations: cleared }))).toBeUndefined();
    }
});

test('old hosts hide the plot and invalid crop times, sites or revisions never reach the world', () => {
    const walls = { siteId: farm.id, sectionIds: [] };
    const state = createMovementSnapshot('world', 1, player, null);
    const read = (potatoBed: unknown) =>
        readMovementSnapshot({
            ...state,
            worldTimeMs: 48 * hour,
            baseWalls: { ...walls, potatoBed },
        });
    expect(potatoBedTarget({ walls, baseRevision: 0, worldTimeMs: 0, items: [] })).toBeUndefined();
    expect(read(mature)?.baseWalls?.potatoBed).toEqual(mature);
    for (const bad of [
        false,
        {},
        -1,
        { plantedAtWorldMs: 0, grownMs: 1 },
        { ...mature, wateredAtWorldMs: 50 * hour },
        { ...mature, plantedAtWorldMs: 1 },
    ])
        expect(read(bad)).toBeNull();
    const command = {
        type: 'potato-bed',
        siteId: mill.id,
        baseRevision: 0,
        action: irrigate,
        protocolVersion,
        inventoryVersion,
    };
    expect(isPotatoBedCommand(command)).toBe(true);
    for (const bad of [
        { siteId: '' },
        { baseRevision: -1 },
        { baseRevision: undefined },
        { action: { kind: 'other' } },
        { action: { ...plant, itemId: ' ' } },
        { action: { ...irrigate, revision: -1 } },
        { protocolVersion: 0 },
    ])
        expect(isPotatoBedCommand({ ...command, ...bad })).toBe(false);
    expect(
        isDismantleBaseCommand({
            ...command,
            type: 'dismantle-base',
            sectionId: 'potato-bed',
            confirmCropAtWorldMs: true,
        }),
    ).toBe(false);
});

test('the saved plot belongs to one complete deck and tracks completed wet periods only', () => {
    const items = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const read = (rows: unknown[]) => readSavedItems(JSON.stringify([...items, ...rows]), playerId);
    expect(installedWalls(read(deck))?.potatoBed).toBeNull();
    expect(installedWalls(read(ready))?.potatoBed).toEqual(mature);
    expect(() => read(ready.slice(0, 1))).toThrow(/invalid item/);
    expect(() =>
        read(deck.map(row => ({ ...row, type: 'potato-bed', potatoBed: 'empty' }))),
    ).toThrow(/invalid item/);
    expect(() => read([{ ...deck[0], type: 'potato-bed' }, deck[1]])).toThrow(/invalid item/);
    expect(() => read([{ ...deck[0], potatoBed: mature }, deck[1]])).toThrow(/invalid item/);
    for (const potatoBed of [
        null,
        { ...mature, grownMs: 1 },
        { ...mature, wateredAtWorldMs: 0 },
        { ...mature, grownMs: garden.maturityMs },
        { plantedAtWorldMs: -1 },
    ])
        expect(() => read([{ ...deck[0], type: 'potato-bed', potatoBed }, deck[1]])).toThrow(
            /invalid item/,
        );
});
