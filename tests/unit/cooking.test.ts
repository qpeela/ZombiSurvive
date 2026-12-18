import { burner, hungerSettings } from '@zombi-survive/content';
import { isWorkshopState } from '@zombi-survive/domain';
import { inventoryVersion, isCookCommand, protocolVersion } from '@zombi-survive/protocol';
import { initialPlayerNeeds, stepCooking, useApple } from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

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

test.each(['movement', 'damage', 'cancel', 'disconnect', 'distance'])(
    'cooking stops on %s and rejects replay',
    reason => {
        const cooking = new LocalWorldCooking();
        const pickup = new LocalWorldPickup(locations);
        const tick = (offset = 0, interrupted = false) => {
            const position = { ...burner.position, xMeters: burner.position.xMeters + offset };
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
                cooking.step({ pickup, snapshots, interrupted, workshop, worldTimeMs: 3000 }),
            ).toBe(workshop);
        };
        cooking.request('session', command, burner.position);
        for (let i = 1; i < burner.cookTicks; i++) tick();
        if (reason === 'cancel') cooking.cancel('session');
        if (reason === 'disconnect') cooking.leave('session');
        if (reason === 'movement') tick(0.1);
        if (reason === 'damage') tick(0, true);
        if (reason === 'distance') tick(2);
        if (reason !== 'disconnect') cooking.request('session', command, burner.position);
        tick();
        expect(cooking.snapshot()).toEqual({});
        expect(pickup.takePendingSave()).toBeNull();
        expect(pickup.stagedLocations()).toEqual(locations);
    },
);
