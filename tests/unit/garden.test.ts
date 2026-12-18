import { garden } from '@zombi-survive/content';
import { copyItem, type ItemLocation } from '@zombi-survive/domain';
import { inventoryVersion, isGardenCommand, protocolVersion } from '@zombi-survive/protocol';
import { gardenStatus, plantSeeds, waterGarden } from '@zombi-survive/simulation';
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
    expect(gardenStatus(locations)).toBe('empty');
    expect(irrigate(locations)).toBe(locations);
    expect(gardenStatus(planted)).toBe('dry');
    expect(plantSeeds({ ...plant, playerId, worldTimeMs: 2000, locations: planted })).toBe(planted);
    const wet = irrigate(planted);
    expect(gardenStatus(wet)).toBe('wet');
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
