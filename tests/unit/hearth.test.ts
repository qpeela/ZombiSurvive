import { burner, coldSettings, itemDefinitions, workshopHearth } from '@zombi-survive/content';
import { isWorkshopState, type WorkshopState } from '@zombi-survive/domain';
import { inventoryVersion, isLightHearthCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    advanceCold,
    findInventorySpace,
    hearthRemainingMs,
    isWarmedByHearth,
    lightHearth,
    playerInventory,
    resolveMovement,
    stepCooking,
    worldObstacles,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

const workshop: WorkshopState = {
    doorHealth: 4,
    doorOpen: true,
    doorRevision: 0,
    windowOpen: false,
    windowRevision: 0,
};
const playerId = 'solo';
const bundle = {
    type: 'container',
    playerId,
    cell: { column: 0, row: 0 },
    item: { kind: 'firewood', itemId: 'deadwood:restock:21600000' },
} as const;
const spare = {
    ...bundle,
    cell: { column: 2, row: 0 },
    item: { ...bundle.item, itemId: 'deadwood:restock:43200000' },
};
const locations = [bundle, spare];
const command = {
    type: 'light-hearth',
    protocolVersion,
    inventoryVersion,
    itemId: bundle.item.itemId,
    revision: 0,
} as const;
const worldTimeMs = 13 * 3_600_000;
const request = { ...command, workshop, locations, playerId, worldTimeMs };
const { position, warmthRadiusMeters } = workshopHearth;
const deadline = worldTimeMs + workshopHearth.burnDurationMs;

test('a legacy workshop is cold, and only valid deadlines and inventory commands are accepted', () => {
    expect(isWorkshopState(workshop)).toBe(true);
    expect(hearthRemainingMs(workshop, worldTimeMs)).toBe(0);
    expect(isLightHearthCommand(command)).toBe(true);
    for (const revision of [-1, 0.1, '0', undefined, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        expect(isWorkshopState({ ...workshop, hearthUntilWorldMs: revision })).toBe(false);
        expect(isLightHearthCommand({ ...command, revision })).toBe(false);
    }
    for (const fields of [{ itemId: '' }, { inventoryVersion: 0 }, { protocolVersion: 0 }]) {
        expect(isLightHearthCommand({ ...command, ...fields })).toBe(false);
    }
});

test('a fresh bundle is required after expiry, even for an old command naming unspent wood', () => {
    const lit = lightHearth(request);
    if (lit === null) throw new Error('Expected ignition');
    expect(lit.workshop).toEqual({ ...workshop, hearthUntilWorldMs: deadline });
    expect(lit.locations).toEqual([{ type: 'consumed', item: bundle.item }, spare]);
    const items = playerInventory(lit.locations, playerId);
    expect(findInventorySpace({ items, item: bundle.item })).toEqual(bundle.cell);
    const retry = { ...request, ...lit, revision: deadline, worldTimeMs: deadline };
    expect(lightHearth(retry)).toBeNull();
    const relight = { ...retry, itemId: spare.item.itemId };
    expect(lightHearth({ ...relight, revision: 0 })).toBeNull();
    expect(lightHearth({ ...relight, worldTimeMs: deadline - 1 })).toBeNull();
    const next = lightHearth(relight);
    expect(next?.workshop.hearthUntilWorldMs).toBe(deadline + workshopHearth.burnDurationMs);
    expect(next?.locations.map(location => location.type)).toEqual(['consumed', 'consumed']);
});

test('a bundle cannot be taken from another pack, a crate, a body or an unrelated item', () => {
    expect(lightHearth({ ...request, playerId: 'other' })).toBeNull();
    expect(lightHearth({ ...request, itemId: 'absent' })).toBeNull();
    expect(lightHearth({ ...request, worldTimeMs: Number.MAX_SAFE_INTEGER })).toBeNull();
    for (const location of [
        { type: 'storage', storageId: 'workshop-crate', item: bundle.item },
        { type: 'corpse', corpseId: 'body', item: bundle.item },
        { ...bundle, item: { ...bundle.item, kind: 'club' } },
    ] as const) {
        expect(lightHearth({ ...request, locations: [location] })).toBeNull();
    }
});

test('cooking spends only the cartridge and lighting a spent kitchen does not refill it', () => {
    const lit = lightHearth(request);
    if (lit === null) throw new Error('Expected ignition');
    const meal = stepCooking({
        ...request,
        workshop: lit.workshop,
        itemId: 'apple',
        bottleId: 'water',
        ticks: burner.cookTicks,
        locations: [
            {
                ...bundle,
                item: { kind: 'apple', itemId: 'apple', harvestedAtWorldMs: worldTimeMs },
            },
            { ...spare, item: { kind: 'waterBottle', itemId: 'water', servings: 1 } },
        ],
    });
    expect(meal?.workshop).toEqual({ ...lit.workshop, burnerFuel: 0 });
    const spent = lightHearth({ ...request, workshop: { ...workshop, burnerFuel: 0 } });
    expect(spent?.workshop).toEqual(meal?.workshop);
});

test('wet nights cool normally outside the radius and from the exact expiry onward', () => {
    const cold = (distance: number, time: number, coldMs = 90_000) =>
        advanceCold({
            coldMs,
            wetnessMs: 3000,
            elapsedWorldMs: 3000,
            phase: 'night',
            isByFire: isWarmedByHearth({
                workshop: { ...workshop, hearthUntilWorldMs: deadline },
                worldTimeMs: time,
                position: { ...position, xMeters: position.xMeters + distance },
            }),
        });
    const cooled = 90_000 + 3000 * coldSettings.wetCoolingMultiplier;
    expect(cold(warmthRadiusMeters, deadline - 1)).toBeLessThan(90_000);
    expect(cold(0, deadline - 1, 1)).toBe(0);
    expect(cold(warmthRadiusMeters + 0.01, deadline - 1)).toBe(cooled);
    expect(cold(0, deadline)).toBe(cooled);
});

test('the v1 approaches and heat radius are clear of walls and previous loot', () => {
    const chunks = loadWorldChunks({ positions: [position], previousChunks: [] });
    const obstacles = worldObstacles(chunks, { ...workshop, doorOpen: false });
    for (const [dx, dy] of [
        [-4, 0],
        [5, 0],
        [0, -4],
        [0, 4],
    ] as const) {
        const from = { xMeters: position.xMeters + dx, yMeters: position.yMeters + dy };
        expect(resolveMovement(from, position, obstacles)).toEqual(position);
        expect(resolveMovement(position, from, obstacles)).toEqual(from);
    }
    for (const item of chunks.flatMap(chunk => generateChunkLoot(chunk))) {
        const distance = Math.hypot(
            item.position.xMeters - position.xMeters,
            item.position.yMeters - position.yMeters,
        );
        expect(distance).toBeGreaterThan(warmthRadiusMeters);
    }
});

test('two tabs targeting different bundles commit only one debit, with range and health enforced', () => {
    const pickup = new LocalWorldPickup(locations);
    const sources = {
        workshop,
        isTapRunning: false,
        chunks: loadWorldChunks({ positions: [position], previousChunks: [] }),
    };
    const attempt = (distance: number, health: number) => {
        const snapshot = createMovementSnapshot(
            'world',
            1,
            {
                playerId,
                position: { ...position, yMeters: position.yMeters + distance },
                stamina: 1,
                isExhausted: false,
                isSneaking: false,
                noiseRadiusMeters: 0,
            },
            null,
        );
        const state = { ...snapshot, workshop: sources.workshop, worldTimeMs };
        pickup.receiveSupplyUse('a', command);
        pickup.receiveSupplyUse('b', { ...command, itemId: spare.item.itemId });
        pickup.step(
            new Map([
                ['a', state],
                ['b', state],
            ]),
            () => health,
            undefined,
            undefined,
            sources,
        );
    };
    attempt(2, 100);
    attempt(0, 0);
    expect(pickup.takePendingSave()).toBeNull();
    expect(sources.workshop).toBe(workshop);
    attempt(1, 100);
    expect(sources.workshop.hearthUntilWorldMs).toBe(deadline);
    expect(pickup.takePendingSave()).toEqual([{ type: 'consumed', item: bundle.item }, spare]);
    expect(pickup.weightGrams(playerId)).toBe(2 * itemDefinitions.firewood.weightGrams);
    pickup.confirmSave();
    expect(pickup.weightGrams(playerId)).toBe(itemDefinitions.firewood.weightGrams);
    attempt(1, 100);
    expect(pickup.takePendingSave()).toBeNull();
});
