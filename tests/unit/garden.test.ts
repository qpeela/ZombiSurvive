import { garden, hungerSettings } from '@zombi-survive/content';
import { copyItem, type ItemLocation } from '@zombi-survive/domain';
import { inventoryVersion, isGardenCommand, protocolVersion } from '@zombi-survive/protocol';
import {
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

test('wrong plot and overweight leave the crop intact, the same packet yields only one fresh tomato', () => {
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
    expect(gardenStatus(eaten.locations, readyAt)).toBe('harvested');
    const spoiled = { ...meal, worldTimeMs: readyAt + hungerSettings.appleShelfLifeMs };
    expect(useApple(spoiled).locations).toBe(picked);
    expect(useApple({ ...spoiled, kind: 'discard-tomato' }).locations[0]?.type).toBe('consumed');
});
