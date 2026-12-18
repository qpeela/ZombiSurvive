import { workshopTap, workshopWater } from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import { inventoryVersion, protocolVersion } from '@zombi-survive/protocol';
import { drinkWater, fillBottle, initialPlayerNeeds } from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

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
    pickup.receiveSupplyUse('session', command);
    pickup.step(sessions({ xMeters: -64, yMeters: 0 }));
    pickup.receiveSupplyUse('session', command);
    pickup.step(near, () => 0);
    for (const invalid of [
        { itemId: 'gone' },
        { revision: 1 },
        { revision: -1 },
        { inventoryVersion: -1 },
    ]) {
        pickup.receiveSupplyUse('session', { ...command, ...invalid });
        pickup.step(near);
    }
    expect(pickup.takePendingSave()).toBeNull();

    pickup.receiveSupplyUse('session', command);
    pickup.step(near);
    expect(pickup.takePendingSave()).toEqual([
        { ...empty, item: { ...empty.item, servings: 1, revision: 1 } },
    ]);
    pickup.confirmSave();
    for (const revision of [0, 1]) {
        pickup.receiveSupplyUse('session', { ...command, revision });
        pickup.step(near);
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
