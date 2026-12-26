import {
    baseSites,
    burner,
    farmstead,
    hungerSettings,
    workshopHearth,
} from '@zombi-survive/content';
import { isWorkshopState } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isAppleCommand,
    isBoilWaterCommand,
    isCookCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    advanceNeeds,
    drinkWater,
    fillBottle,
    findInventorySpace,
    foodSpoilsAtWorldMs,
    harvestPotato,
    initialPlayerNeeds,
    inventoryWeightGrams,
    playerInventory,
    stepBoiling,
    stepCooking,
    useApple,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { describe, expect, test } from 'vitest';

import { LocalWorldCooking } from '../../apps/server/src/local-world-cooking.ts';
import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

const workshop = {
    doorHealth: 4,
    doorRevision: 0,
    doorOpen: true,
    windowRevision: 0,
    windowOpen: false,
};
const playerId = 'cook';
const fruit = {
    type: 'container',
    playerId,
    cell: { column: 0, row: 0 },
    item: { kind: 'apple', itemId: 'fruit', harvestedAtWorldMs: 0 },
} as const;
const bottle = {
    type: 'container',
    playerId,
    cell: { column: 1, row: 0 },
    item: { kind: 'waterBottle', itemId: 'water', servings: 1, revision: 1 },
} as const;
const locations = [fruit, bottle];
const command = {
    type: 'cook-stew',
    sequence: 1,
    inventoryVersion,
    protocolVersion,
    itemId: 'fruit',
    bottleId: 'water',
    revision: 1,
} as const;
const request = {
    ...command,
    locations,
    workshop,
    playerId,
    ticks: burner.cookTicks,
    worldTimeMs: 3000,
};

const rain = { ...bottle, item: { ...bottle.item, isRainwater: true } } as const;
const boil = {
    type: 'boil-water',
    protocolVersion,
    inventoryVersion,
    itemId: rain.item.itemId,
    revision: rain.item.revision,
    sequence: 1,
    hearthUntilWorldMs: workshopHearth.burnDurationMs,
} as const;
const boiling = {
    ...boil,
    workshop: { ...workshop, burnerFuel: 0, hearthUntilWorldMs: boil.hearthUntilWorldMs },
    playerId,
    locations: [rain],
    worldTimeMs: boil.hearthUntilWorldMs - 1,
    ticks: workshopHearth.boilTicks,
} as const;

const hour = 3_600_000;
const potato = {
    ...fruit,
    item: { kind: 'potato', itemId: 'tuber', harvestedAtWorldMs: 0 },
} as const;
const stewCommand = {
    ...command,
    itemId: potato.item.itemId,
    hearthUntilWorldMs: 49 * hour,
};
const batch = {
    ...stewCommand,
    locations: [potato, bottle],
    workshop: { ...workshop, burnerFuel: 0, hearthUntilWorldMs: stewCommand.hearthUntilWorldMs },
    playerId,
    ticks: workshopHearth.cookTicks,
    worldTimeMs: 48 * hour - 3000,
} as const;

test('potato stew fits a full 2000 g pack and a serving offsets 30 hours of hunger exactly once', () => {
    const others = Array.from({ length: 10 }, (_, index) => {
        const other = index < 7 ? potato : bottle;
        const cell = { column: (index + 2) % 4, row: Math.floor((index + 2) / 4) };

        return { ...other, cell, item: { ...other.item, itemId: String(index) } };
    });
    const packed = [...others, ...batch.locations];
    expect(inventoryWeightGrams(playerInventory(packed, playerId))).toBe(2000);
    const result = stepCooking({ ...batch, locations: packed });
    if (result === null) throw new Error('Expected potato stew');
    const { itemId, worldTimeMs } = batch;
    const item = { kind: 'potato-stew', itemId, harvestedAtWorldMs: worldTimeMs } as const;
    expect(result.workshop).toBe(batch.workshop);
    expect(result.locations).toEqual([
        ...others,
        { ...potato, item },
        { ...bottle, item: { ...bottle.item, servings: 0, revision: 2 } },
    ]);
    expect(inventoryWeightGrams(playerInventory(result.locations, playerId))).toBe(2000);
    expect(stepCooking({ ...batch, ...result })).toBeNull();
    const expiry = worldTimeMs + 12 * hour;
    expect(foodSpoilsAtWorldMs(item, worldTimeMs)).toBe(expiry);
    const chilled = { ...item, chilledAtWorldMs: worldTimeMs };
    expect(foodSpoilsAtWorldMs(chilled, expiry, worldTimeMs + 8 * hour)).toBe(expiry + 6 * hour);
    const needs = advanceNeeds(initialPlayerNeeds, 41 * hour);
    const eat = {
        ...result,
        itemId,
        playerId,
        needs,
        kind: 'eat-potato-stew',
        worldTimeMs: expiry - 1,
    } as const;
    expect(isAppleCommand({ ...command, type: eat.kind })).toBe(true);
    const eaten = useApple(eat);
    expect(eaten.needs).toEqual({
        ...needs,
        hungerMs: advanceNeeds(initialPlayerNeeds, 11 * hour).hungerMs,
    });
    expect(useApple({ ...eat, ...eaten })).toEqual(eaten);
    expect(useApple({ ...eat, kind: 'eat-stew' }).locations).toBe(result.locations);
    expect(useApple({ ...eat, playerId: 'other' }).locations).toBe(result.locations);
    expect(useApple({ ...eat, worldTimeMs: expiry }).locations).toBe(result.locations);
    const discard = { ...eat, kind: 'discard-potato-stew' } as const;
    expect(useApple(discard).locations).toBe(result.locations);
    const discarded = useApple({ ...discard, worldTimeMs: expiry });
    expect(discarded.locations).toEqual(eaten.locations);
    expect(discarded.needs).toBe(needs);
});

test('the last step requires the original fresh tuber, fire and clean serving in the same pack', () => {
    expect(isCookCommand(stewCommand)).toBe(true);
    for (const hearthUntilWorldMs of [-1, 0, null, 1.5, '1', Infinity]) {
        expect(isCookCommand({ ...stewCommand, hearthUntilWorldMs })).toBe(false);
    }

    expect(stepCooking({ ...batch, ticks: batch.ticks - 1 })?.locations).toBe(batch.locations);
    expect(stepCooking({ ...batch, worldTimeMs: 48 * hour })).toBeNull();
    expect(stepCooking({ ...batch, workshop })).toBeNull();
    expect(stepCooking({ ...batch, hearthUntilWorldMs: 50 * hour })).toBeNull();
    expect(
        stepCooking({
            ...batch,
            worldTimeMs: batch.hearthUntilWorldMs,
            locations: [
                { ...potato, item: { ...potato.item, harvestedAtWorldMs: 2 * hour } },
                bottle,
            ],
        }),
    ).toBeNull();
    expect(
        stepCooking({ ...request, itemId: batch.itemId, locations: batch.locations }),
    ).toBeNull();
    expect(stepCooking({ ...batch, itemId: fruit.item.itemId, locations })).toBeNull();
    expect(stepCooking({ ...batch, revision: 0 })).toBeNull();
    for (const contents of [
        [potato],
        [bottle],
        [potato, rain],
        [potato, { ...bottle, item: { ...bottle.item, servings: 0 } }],
        [{ ...potato, playerId: 'other' }, bottle],
        [potato, { ...bottle, playerId: 'other' }],
        [{ type: 'storage', storageId: 'crate', item: potato.item }, bottle],
    ] as const) {
        expect(stepCooking({ ...batch, locations: contents })).toBeNull();
    }
});

test('a later harvest keeps stored stew but retires spent batches from the same row', () => {
    const rowId = farmstead.rows[0].id;
    const first = harvestPotato({
        rowId,
        playerId,
        revision: 0,
        readyAtWorldMs: 0,
        worldTimeMs: 0,
        locations: [],
    });
    const itemId = first?.locations[0]?.item.itemId;
    if (first === null || itemId === undefined) throw new Error('Expected potato');
    const meal = stepCooking({ ...batch, itemId, locations: [...first.locations, bottle] });
    const item = meal?.locations[0]?.item;
    if (item?.kind !== 'potato-stew') throw new Error('Expected stew');
    const next = {
        rowId,
        playerId,
        revision: first.readyAtWorldMs,
        readyAtWorldMs: first.readyAtWorldMs,
        worldTimeMs: first.readyAtWorldMs,
    };
    const stored = { type: 'storage', item, storageId: 'crate' } as const;
    expect(harvestPotato({ ...next, locations: [stored] })?.locations[0]).toEqual(stored);
    for (const type of ['consumed', 'expired'] as const) {
        const result = harvestPotato({ ...next, locations: [{ type, item }] });
        expect(result?.locations).toMatchObject([{ item: { kind: 'potato' } }]);
        expect(result?.locations[0]?.item.itemId).not.toBe(itemId);
    }
});

test('boiling binds the bottle and fire to one valid sequence', () => {
    expect(isBoilWaterCommand(boil)).toBe(true);
    for (const fields of [
        { type: 'cook-stew' },
        { itemId: '' },
        { sequence: 0 },
        { revision: -1 },
        { revision: undefined },
        { hearthUntilWorldMs: 0 },
        { hearthUntilWorldMs: 1.5 },
        { hearthUntilWorldMs: Number.MAX_SAFE_INTEGER + 1 },
        { inventoryVersion: 0 },
        { protocolVersion: 0 },
    ]) {
        expect(isBoilWaterCommand({ ...boil, ...fields })).toBe(false);
    }
});

test('the last hot instant yields one drink without a tablet or cartridge, never a later refill', () => {
    const pending = stepBoiling({ ...boiling, ticks: boiling.ticks - 1 });
    expect(pending?.locations).toBe(boiling.locations);
    const result = stepBoiling(boiling);
    if (result === null) throw new Error('Expected boiled water');
    expect(result.workshop).toBe(boiling.workshop);
    expect(result.locations).toEqual([{ ...bottle, item: { ...bottle.item, revision: 2 } }]);
    expect(stepBoiling({ ...boiling, ...result })).toBeNull();

    const serving = { ...boiling, ...result, needs: { ...initialPlayerNeeds, thirstMs: 60_000 } };
    expect(drinkWater(serving).locations).toBe(result.locations);
    const drank = drinkWater({ ...serving, revision: 2 });
    expect(drank.needs.thirstMs).toBe(0);
    expect(drank.locations[0]?.item).toMatchObject({ servings: 0 });
    const refill = fillBottle({ ...boiling, ...drank, revision: 2, isRainwater: true });
    expect(refill[0]?.item).toMatchObject({ revision: 3, isRainwater: true });
    expect(stepBoiling({ ...boiling, locations: refill })).toBeNull();
});

test('a cold or relit hearth and a lost, clean, empty or foreign bottle stop boiling', () => {
    const expired = { ...boiling, worldTimeMs: boil.hearthUntilWorldMs };
    expect(stepBoiling(expired)).toBeNull();
    expect(stepBoiling({ ...boiling, workshop })).toBeNull();
    expect(
        stepBoiling({
            ...expired,
            workshop: {
                ...workshop,
                hearthUntilWorldMs: expired.worldTimeMs + workshopHearth.burnDurationMs,
            },
        }),
    ).toBeNull();
    for (const contents of [
        [],
        [fruit],
        [bottle],
        [{ ...bottle, item: { ...bottle.item, servings: 0 } }],
        [{ ...rain, playerId: 'other' }],
        [{ type: 'storage', storageId: 'crate', item: rain.item }],
        [{ type: 'corpse', corpseId: 'body', item: rain.item }],
    ] as const) {
        expect(stepBoiling({ ...boiling, locations: contents })).toBeNull();
    }
});

test('a packed grid needs no spare cell and only the selected serving changes', () => {
    const others = Array.from({ length: 11 }, (_, slot) => ({
        ...rain,
        cell: { column: slot % 4, row: Math.floor(slot / 4) },
        item: { ...rain.item, itemId: `other-${String(slot)}` },
    }));
    const cell = { column: 3, row: 2 };
    const packed = [...others, { ...rain, cell }];
    const items = playerInventory(packed, playerId);
    expect(findInventorySpace({ items, item: fruit.item })).toBeNull();
    const result = stepBoiling({ ...boiling, locations: packed });
    if (result === null) throw new Error('Expected boiled water');
    expect(result.locations).toEqual([
        ...others,
        { ...bottle, cell, item: { ...bottle.item, revision: 2 } },
    ]);
    expect(inventoryWeightGrams(playerInventory(result.locations, playerId))).toBe(
        inventoryWeightGrams(items),
    );
});

test('a meal replaces its fruit in place with a single water and fuel debit', () => {
    expect(isCookCommand(command)).toBe(true);
    expect(isCookCommand({ ...command, sequence: 0 })).toBe(false);
    expect(isWorkshopState({ ...workshop, burnerFuel: 2 })).toBe(false);
    expect(stepCooking({ ...request, ticks: 39 })).toEqual({ locations, workshop });
    const result = stepCooking(request);
    if (result === null) throw new Error('Expected meal');
    expect(result.workshop.burnerFuel).toBe(0);
    expect(result.locations).toMatchObject([
        { cell: fruit.cell, item: { kind: 'stew', itemId: 'fruit', harvestedAtWorldMs: 3000 } },
        { cell: bottle.cell, item: { servings: 0, revision: 2 } },
    ]);
    expect(stepCooking({ ...request, ...result })).toBeNull();
    const needs = { ...initialPlayerNeeds, hungerMs: 7 * 3600000 };
    const eat = { ...request, ...result, needs, kind: 'eat-stew' } as const;
    expect(useApple({ ...eat, kind: 'eat-apple' }).locations).toBe(result.locations);
    const eaten = useApple(eat);
    expect(eaten.needs.hungerMs).toBe(3600000);
    expect(useApple({ ...eat, ...eaten })).toEqual(eaten);
});

test('missing fuel, stale or untreated water, expiry and changed ownership preserve both inputs', () => {
    expect(stepCooking({ ...request, workshop: { ...workshop, burnerFuel: 0 } })).toBeNull();
    expect(stepCooking({ ...request, revision: 0 })).toBeNull();
    expect(
        stepCooking({
            ...request,
            locations: [fruit, { ...bottle, item: { ...bottle.item, isRainwater: true } }],
        }),
    ).toBeNull();
    expect(stepCooking({ ...request, worldTimeMs: hungerSettings.appleShelfLifeMs })).toBeNull();
    expect(stepCooking({ ...request, playerId: 'other' })).toBeNull();
    expect(bottle.item.servings).toBe(1);
    expect(fruit.item.kind).toBe('apple');
});

const [mill, farm] = baseSites;
const yardHearth = (hearthUntilWorldMs: number) => ({
    type: 'yard-hearth' as const,
    siteId: mill.id,
    item: mill.stonePile.item,
    hearthUntilWorldMs,
});

test('both recipes require the exact site and unexpired ignition even with a hot workshop', () => {
    const fire = yardHearth(boil.hearthUntilWorldMs);
    const water = { ...boiling, hearthSiteId: mill.id, locations: [fire, rain] };
    const stew = {
        ...batch,
        hearthSiteId: mill.id,
        hearthUntilWorldMs: fire.hearthUntilWorldMs,
        worldTimeMs: water.worldTimeMs,
        locations: [fire, bottle, potato],
    };
    expect(isBoilWaterCommand(water)).toBe(true);
    expect(isCookCommand(stew)).toBe(true);
    expect(isCookCommand({ ...command, hearthSiteId: mill.id })).toBe(false);
    expect(isBoilWaterCommand({ ...water, hearthSiteId: '' })).toBe(false);
    expect(stepBoiling(water)?.locations[1]?.item).toEqual({ ...bottle.item, revision: 2 });
    expect(stepCooking(stew)?.locations[2]?.item.kind).toBe('potato-stew');
    for (const change of [
        { hearthSiteId: farm.id },
        { worldTimeMs: fire.hearthUntilWorldMs },
        { hearthUntilWorldMs: fire.hearthUntilWorldMs + 3000 },
    ]) {
        expect(stepCooking({ ...stew, ...change })).toBeNull();
        expect(stepBoiling({ ...water, ...change })).toBeNull();
    }
    const replacement = yardHearth(fire.hearthUntilWorldMs + 3000);
    expect(stepBoiling({ ...water, locations: [replacement, rain] })).toBeNull();
    expect(stepCooking({ ...stew, locations: [replacement, bottle, potato] })).toBeNull();
});

describe.each([
    {
        action: {
            type: 'dry-tomato',
            itemId: 'tomato',
            rackId: 'forester-rack:1',
            hearthSiteId: mill.id,
            hearthUntilWorldMs: boil.hearthUntilWorldMs,
            baseRevision: 0,
            sequence: 1,
            protocolVersion,
            inventoryVersion,
        } as const,
        site: mill.yardHearth,
        ingredients: [
            { ...fruit, item: { kind: 'tomato', itemId: 'tomato', harvestedAtWorldMs: 0 } },
            {
                type: 'hearth-rack',
                siteId: mill.id,
                item: { kind: 'dryingRack', itemId: 'forester-rack:1' },
            },
            yardHearth(boil.hearthUntilWorldMs),
        ] as const,
        kitchen: workshop,
        ticks: workshopHearth.dryTomatoTicks,
    },
    {
        action: { ...stewCommand, hearthSiteId: mill.id },
        site: mill.yardHearth,
        ingredients: [...batch.locations, yardHearth(stewCommand.hearthUntilWorldMs)],
        kitchen: workshop,
        ticks: workshopHearth.cookTicks,
    },
    {
        action: { ...boil, hearthSiteId: mill.id },
        site: mill.yardHearth,
        ingredients: [...boiling.locations, yardHearth(boil.hearthUntilWorldMs)],
        kitchen: workshop,
        ticks: workshopHearth.boilTicks,
    },
    {
        action: stewCommand,
        site: workshopHearth,
        ingredients: batch.locations,
        kitchen: batch.workshop,
        ticks: workshopHearth.cookTicks,
    },
    {
        action: command,
        site: burner,
        ingredients: locations,
        kitchen: workshop,
        ticks: burner.cookTicks,
    },
    {
        action: boil,
        site: workshopHearth,
        ingredients: boiling.locations,
        kitchen: boiling.workshop,
        ticks: workshopHearth.boilTicks,
    },
])('$action.itemId @ $site.position.yMeters', ({ action, site, ingredients, kitchen, ticks }) => {
    const chunks = loadWorldChunks({ positions: [site.position], previousChunks: [] });
    test.each(['movement', 'damage', 'cancel', 'disconnect', 'distance'])(
        'stops on %s and rejects replay',
        reason => {
            const cooking = new LocalWorldCooking();
            const pickup = new LocalWorldPickup(ingredients);
            const tick = (offset = 0, interrupted = false) => {
                const position = { ...site.position, xMeters: site.position.xMeters + offset };
                const snapshot = createMovementSnapshot(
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
                const snapshots = new Map([['session', snapshot]]);
                expect(
                    cooking.step({
                        pickup,
                        snapshots,
                        chunks,
                        interrupted,
                        workshop: kitchen,
                        worldTimeMs: 3000,
                    }),
                ).toBe(kitchen);
            };
            if (reason === 'distance') {
                const outside = { ...site.position, xMeters: site.position.xMeters + 2 };
                cooking.request('session', action, outside);
                tick(2);
                expect(cooking.snapshot()).toEqual({});
                expect(pickup.takePendingSave()).toBeNull();

                return;
            }

            cooking.request('session', action, site.position);
            for (let i = 1; i < ticks; i++) tick();
            expect(cooking.snapshot().cookingId).toBe(action.itemId);
            if (reason === 'cancel') cooking.cancel('session');
            if (reason === 'disconnect') cooking.leave('session');
            if (reason === 'movement') tick(0.1);
            if (reason === 'damage') tick(0, true);
            if (reason !== 'disconnect') cooking.request('session', action, site.position);
            tick();
            expect(cooking.snapshot()).toEqual({});
            expect(pickup.takePendingSave()).toBeNull();
            expect(pickup.stagedLocations()).toEqual(ingredients);
        },
    );
});
