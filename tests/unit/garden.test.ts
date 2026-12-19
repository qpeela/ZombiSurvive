import { garden, hungerSettings } from '@zombi-survive/content';
import { copyItem, type ItemLocation } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isGardenCommand,
    isPickupSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    fillBottle,
    gardenCrop,
    gardenStatus,
    harvestTomato,
    initialPlayerNeeds,
    plantSeeds,
    useApple,
    waterGarden,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

const playerId = 'gardener';
const seeds = {
    type: 'container',
    item: copyItem(garden.seeds),
    playerId,
    cell: { column: 0, row: 0 },
} as const;
const bottle = {
    type: 'container',
    item: { kind: 'waterBottle', itemId: 'water', servings: 1, isRainwater: true, revision: 3 },
    playerId,
    cell: { column: 1, row: 0 },
} as const;
const locations = [seeds, bottle];
const plant = {
    type: 'plant-seeds',
    protocolVersion,
    inventoryVersion,
    itemId: garden.seeds.itemId,
} as const;
const water = {
    type: 'water-garden',
    protocolVersion,
    inventoryVersion,
    itemId: 'water',
    revision: 3,
} as const;
const planted = plantSeeds({ ...plant, playerId, worldTimeMs: 1000, locations });
const irrigate = (items: readonly ItemLocation[]) =>
    waterGarden({ ...water, playerId, worldTimeMs: 2000, locations: items });

test('one seed packet and one rain serving stay spent across retries', () => {
    expect(isGardenCommand(plant)).toBe(true);
    expect(isGardenCommand(water)).toBe(true);
    expect(isGardenCommand({ ...water, revision: -1 })).toBe(false);
    expect(gardenStatus(locations, 1000)).toBe('empty');
    expect(irrigate(locations)).toBe(locations);
    expect(gardenStatus(planted, 1000)).toBe('dry');
    expect(plantSeeds({ ...plant, playerId, worldTimeMs: 2000, locations: planted })).toBe(planted);
    const wet = irrigate(planted);
    expect(gardenStatus(wet, 2000)).toBe('wet');
    expect(wet[1]?.item).toEqual({
        kind: 'waterBottle',
        itemId: 'water',
        servings: 0,
        revision: 4,
    });
    expect(irrigate(wet)).toBe(wet);
    const refilled = wet.map(item => (item.type === 'planted' ? item : bottle));
    expect(irrigate(refilled)).toBe(refilled);
});

test('stale bottle, drinking water and foreign owner do not irrigate', () => {
    const input = { ...water, playerId, locations: planted, worldTimeMs: 2000 };
    expect(waterGarden({ ...input, revision: 2 })).toBe(planted);
    expect(waterGarden({ ...input, playerId: 'other' })).toBe(planted);
    const drinking = planted.map((item): ItemLocation =>
        item.type === 'planted'
            ? item
            : {
                  ...bottle,
                  item: { kind: 'waterBottle', itemId: 'water', servings: 1, revision: 3 },
              },
    );
    expect(irrigate(drinking)).toBe(drinking);
});

test('the host checks approach and commits only one planting from two tabs', () => {
    const pickup = new LocalWorldPickup(locations);
    const step = (offset: number) => {
        const position = { ...garden.position, xMeters: garden.position.xMeters + offset };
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
        for (const id of ['one', 'two']) pickup.receiveSupplyUse(id, plant);
        pickup.step(
            new Map([
                ['one', snapshot],
                ['two', snapshot],
            ]),
        );
    };
    step(2);
    expect(pickup.takePendingSave()).toBeNull();
    step(0);
    expect(pickup.takePendingSave()).toMatchObject([{ type: 'planted' }, bottle]);
    pickup.confirmSave();
    step(0);
    expect(pickup.takePendingSave()).toBeNull();
});

const hour = 3_600_000;
const dry = irrigate(planted).map(item => (item.type === 'planted' ? item : bottle));
const secondWater = 2000 + 40 * hour;
const watered = waterGarden({ ...water, playerId, locations: dry, worldTimeMs: secondWater });
const readyAt = secondWater + 18 * hour;
const harvest = {
    ...plant,
    type: 'harvest-tomato',
    playerId,
    worldTimeMs: readyAt,
    locations: watered,
} as const;

test('a late second watering resumes the first 30 hours without credit for dry time', () => {
    expect(gardenStatus(planted, readyAt)).toBe('dry');
    expect(gardenStatus(dry, 2000 + 30 * hour - 1)).toBe('wet');
    expect(gardenStatus(dry, 2000 + 30 * hour)).toBe('dry');
    expect(gardenStatus(dry, readyAt)).toBe('dry');
    expect(gardenStatus(watered, readyAt - 1)).toBe('wet');
    expect(harvestTomato({ ...harvest, worldTimeMs: readyAt - 1 })).toBe(watered);
    expect(gardenStatus(watered, readyAt)).toBe('ready');
    expect(gardenStatus(watered, readyAt + 72 * hour)).toBe('ready');
    expect(waterGarden({ ...water, playerId, locations: watered, worldTimeMs: readyAt })).toBe(
        watered,
    );
});

test('wrong plot and overweight leave the crop intact, the first fruit keeps the packet ID', () => {
    expect(isGardenCommand(harvest)).toBe(true);
    expect(harvestTomato({ ...harvest, itemId: 'stale' })).toBe(watered);
    const full = [
        ...watered,
        ...(['axe', 'axe', 'club'] as const).map((kind, column): ItemLocation => ({
            type: 'container',
            item: { kind, itemId: String(column) },
            playerId,
            cell: { row: 1, column },
        })),
    ];
    expect(harvestTomato({ ...harvest, locations: full })).toBe(full);
    const picked = harvestTomato(harvest);
    expect(picked[0]).toMatchObject({
        type: 'container',
        playerId,
        item: { kind: 'tomato', itemId: harvest.itemId, harvestedAtWorldMs: readyAt },
    });
    expect(harvestTomato({ ...harvest, locations: picked })).toBe(picked);
    const meal = {
        ...harvest,
        locations: picked,
        needs: { ...initialPlayerNeeds, hungerMs: 3 * hour },
        kind: 'eat-tomato',
    } as const;
    expect(useApple({ ...meal, kind: 'eat-apple' }).locations).toBe(picked);
    const eaten = useApple(meal);
    expect(eaten.needs.hungerMs).toBe(hour);
    expect(gardenStatus(eaten.locations, readyAt)).toBe('dry');
    const spoiled = { ...meal, worldTimeMs: readyAt + hungerSettings.appleShelfLifeMs };
    expect(useApple(spoiled).locations).toBe(picked);
    expect(useApple({ ...spoiled, kind: 'discard-tomato' }).locations[0]?.type).toBe('consumed');
});

const refill = (items: readonly ItemLocation[], revision: number) =>
    fillBottle({ locations: items, playerId, itemId: water.itemId, revision, isRainwater: true });

test('a late harvest discards all surplus time and binds water and picking to a new crop', () => {
    const pickedAt = readyAt + 72 * hour;
    const picked = harvestTomato({ ...harvest, worldTimeMs: pickedAt });
    const first = picked[0];
    const start = pickedAt + 80 * hour;
    const crop = gardenCrop(picked, start);
    if (crop === undefined) throw new Error('Missing second crop');

    expect(crop.status).toBe('dry');
    expect(crop.itemId).not.toBe(harvest.itemId);
    const rain = {
        ...water,
        revision: 5,
        playerId,
        locations: refill(picked, 4),
        worldTimeMs: start,
    };
    expect(waterGarden(rain)).toBe(rain.locations);
    const current = { ...rain, cropId: crop.itemId };
    expect(isGardenCommand(current)).toBe(true);
    expect(isGardenCommand({ ...current, cropId: '' })).toBe(false);
    expect(waterGarden({ ...current, revision: 3 })).toBe(rain.locations);
    const wet = waterGarden(current);
    expect(waterGarden({ ...current, locations: wet })).toBe(wet);
    expect(gardenStatus(wet, start + 48 * hour)).toBe('dry');
    const next = waterGarden({
        ...current,
        revision: 7,
        locations: refill(wet, 6),
        worldTimeMs: start + 30 * hour,
    });
    const worldTimeMs = start + 48 * hour;
    const stale = { ...harvest, locations: next, worldTimeMs };
    const request = { ...stale, itemId: crop.itemId };
    expect(harvestTomato({ ...request, worldTimeMs: worldTimeMs - 1 })).toBe(next);
    expect(harvestTomato(stale)).toBe(next);
    const full: ItemLocation[] = [
        ...next,
        ...Array.from({ length: 10 }, (_, index) => ({
            ...bottle,
            item: { kind: 'waterTablet' as const, itemId: String(index) },
            cell: { column: (index + 2) % 4, row: Math.floor((index + 2) / 4) },
        })),
    ];
    expect(harvestTomato({ ...request, locations: full })).toBe(full);
    expect(gardenStatus(full, worldTimeMs)).toBe('ready');
    const twice = harvestTomato(request);
    expect(twice[0]).toBe(first);
    expect(twice.filter(location => location.item.kind === 'tomato')).toMatchObject([
        {
            item: { itemId: harvest.itemId, harvestedAtWorldMs: pickedAt },
            cell: { column: 0, row: 0 },
        },
        {
            item: { itemId: crop.itemId, harvestedAtWorldMs: worldTimeMs },
            cell: { column: 2, row: 0 },
        },
    ]);
    expect(harvestTomato({ ...request, locations: twice })).toBe(twice);
    expect(gardenCrop(twice, worldTimeMs)?.itemId).not.toBe(crop.itemId);
    expect(gardenStatus(twice, worldTimeMs + 96 * hour)).toBe('dry');
});

test('eating successive crops never reuses IDs or grows an unbounded history of spent fruit', () => {
    const seen = new Set<string>();
    let items = watered;
    let worldTimeMs = readyAt;
    let revision = 4;
    for (let cycle = 0; cycle < 32; cycle++) {
        const crop = gardenCrop(items, worldTimeMs);
        if (crop?.status !== 'ready') throw new Error('Expected ripe crop');

        const itemId = crop.itemId;
        const input = { itemId, playerId, worldTimeMs };
        const picked = harvestTomato({ ...input, locations: items });
        expect(seen.has(itemId)).toBe(false);
        seen.add(itemId);
        expect(picked.length).toBeLessThanOrEqual(4);
        items = useApple({
            ...input,
            locations: picked,
            needs: initialPlayerNeeds,
            kind: 'eat-tomato',
        }).locations;
        const next = gardenCrop(items, worldTimeMs);
        if (next?.status !== 'dry') throw new Error('Expected a new crop');

        for (const elapsed of [0, garden.moistureMs]) {
            items = waterGarden({
                ...water,
                cropId: next.itemId,
                locations: refill(items, revision),
                revision: revision + 1,
                playerId,
                worldTimeMs: worldTimeMs + elapsed,
            });
            revision += 2;
        }

        worldTimeMs += garden.maturityMs;
    }

    expect(items[0]).toMatchObject({ type: 'consumed', item: { itemId: harvest.itemId } });
});

test('both tabs see the ripe tomato until commit and then only one new growing crop', () => {
    const pickup = new LocalWorldPickup(watered);
    const state = {
        ...createMovementSnapshot(
            'world',
            1,
            {
                playerId,
                position: garden.position,
                stamina: 1,
                isExhausted: false,
                isSneaking: false,
                noiseRadiusMeters: 0,
            },
            null,
        ),
        worldTimeMs: readyAt,
    };
    const sessions = new Map([
        ['one', state],
        ['two', state],
    ]);
    for (const id of sessions.keys()) pickup.receiveSupplyUse(id, harvest);
    pickup.step(sessions);
    const staged = pickup.takePendingSave();
    expect(staged?.filter(location => location.item.kind === 'tomato')).toHaveLength(1);
    expect(pickup.snapshot(state)).toMatchObject({
        gardenStatus: 'ready',
        items: [{ kind: 'waterBottle' }],
    });
    pickup.confirmSave();
    const result = pickup.snapshot(state);
    expect(result.gardenStatus).toBe('harvested');
    expect(result.gardenCrop?.status).toBe('dry');
    expect(result.items.filter(item => item.kind === 'tomato')).toHaveLength(1);
    expect(isPickupSnapshot(result)).toBe(true);
    for (const gardenCrop of [
        null,
        { itemId: harvest.itemId, status: 'ready' },
        { itemId: 'crop', status: 'unknown' },
    ])
        expect(isPickupSnapshot({ ...result, gardenCrop })).toBe(false);
});
