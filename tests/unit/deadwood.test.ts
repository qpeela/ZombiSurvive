import { deadwood, itemDefinitions } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isChopFirewoodCommand,
    isPickupSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    equipmentWeightGrams,
    playerInventory,
    resolveMovement,
    stepChopping,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldChopping } from '../../apps/server/src/local-world-chopping.ts';
import { LocalWorldLootTimers } from '../../apps/server/src/local-world-loot-timers.ts';
import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

const playerId = 'lumberjack';
const axe = { kind: 'axe', itemId: 'my-axe' } as const;
const hands = { type: 'hands', item: axe, playerId } as const;
const request = {
    playerId,
    axeId: axe.itemId,
    locations: [hands],
    worldTimeMs: 120_000,
    expectedReadyAtWorldMs: 0,
    readyAtWorldMs: 0,
    ticks: deadwood.chopTicks,
};
const command = {
    type: 'chop-firewood',
    protocolVersion,
    inventoryVersion,
    itemId: axe.itemId,
    sequence: 1,
    readyAtWorldMs: 0,
} as const;
const movement = (offset = 0) =>
    createMovementSnapshot(
        'world',
        1,
        {
            playerId,
            position: { ...deadwood.position, xMeters: deadwood.position.xMeters + offset },
            stamina: 1,
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
        },
        null,
    );

test('the v1 track is open to both the workshop and the street without moving any loot', () => {
    const chunks = loadWorldChunks({ positions: [deadwood.position], previousChunks: [] });
    const obstacles = chunks.flatMap(chunk => chunk.obstacles);
    for (const yMeters of [0, 64]) {
        const approach = { xMeters: deadwood.position.xMeters, yMeters };
        expect(resolveMovement(approach, deadwood.position, obstacles)).toEqual(deadwood.position);
        expect(resolveMovement(deadwood.position, approach, obstacles)).toEqual(approach);
    }

    for (const { position } of chunks.flatMap(chunk => generateChunkLoot(chunk))) {
        const distance = Math.hypot(
            position.xMeters - deadwood.position.xMeters,
            position.yMeters - deadwood.position.yMeters,
        );
        expect(distance).toBeGreaterThan(2);
    }
});

test('one completion sets the deadline, missed cycles do not accumulate or accept a stale target', () => {
    expect(stepChopping({ ...request, ticks: deadwood.chopTicks - 1 }).state).toBe('chopping');
    const first = stepChopping(request);
    if (first.state !== 'finished') throw new Error('Missing first bundle');
    expect(first.readyAtWorldMs).toBe(request.worldTimeMs + deadwood.restockMs);
    const items = playerInventory(first.locations, playerId);
    expect(items).toMatchObject([{ kind: 'firewood', cell: { row: 0, column: 0 } }]);
    expect(equipmentWeightGrams({ items, hands: axe })).toBe(itemDefinitions.axe.weightGrams + 600);

    const next = {
        ...request,
        locations: first.locations,
        readyAtWorldMs: first.readyAtWorldMs,
        expectedReadyAtWorldMs: first.readyAtWorldMs,
    };
    expect(stepChopping({ ...next, worldTimeMs: first.readyAtWorldMs - 1 }).state).toBe(
        'cancelled',
    );
    expect(stepChopping({ ...next, worldTimeMs: first.readyAtWorldMs }).state).toBe('finished');

    const late = { ...next, worldTimeMs: first.readyAtWorldMs + 4 * deadwood.restockMs };
    expect(stepChopping({ ...late, expectedReadyAtWorldMs: 0 }).state).toBe('cancelled');
    const second = stepChopping(late);
    if (second.state !== 'finished') throw new Error('Missing second bundle');
    expect(second.readyAtWorldMs).toBe(late.worldTimeMs + deadwood.restockMs);
    const bundles = playerInventory(second.locations, playerId);
    expect(bundles).toHaveLength(2);
    expect(new Set(bundles.map(item => item.itemId)).size).toBe(2);
});

test('an occupied grid and excess weight independently block a bundle, even on the last tick', () => {
    const scattered: ItemLocation[] = Array.from({ length: 6 }, (_, index) => ({
        type: 'container',
        playerId,
        cell: { row: Math.floor(index / 2), column: (index % 2) * 2 },
        item: { kind: 'seeds', itemId: String(index) },
    }));
    const heavy: ItemLocation[] = [0, 1].map(column => ({
        type: 'container',
        playerId,
        cell: { column, row: 0 },
        item: { kind: 'axe', itemId: String(column) },
    }));
    for (const contents of [scattered, heavy]) {
        expect(stepChopping({ ...request, locations: [hands, ...contents] }).state).toBe(
            'cancelled',
        );
    }
    expect(stepChopping({ ...request, playerId: 'stranger' }).state).toBe('cancelled');
    expect(stepChopping({ ...request, axeId: 'another' }).state).toBe('cancelled');
});

test('commands and snapshots reject invalid revisions and accept the old inventory contract', () => {
    expect(isChopFirewoodCommand(command)).toBe(true);
    for (const fields of [
        { sequence: 0 },
        { itemId: '' },
        { inventoryVersion: 0 },
        { readyAtWorldMs: undefined },
        { readyAtWorldMs: -1 },
        { readyAtWorldMs: 1.5 },
    ]) {
        expect(isChopFirewoodCommand({ ...command, ...fields })).toBe(false);
    }
    const original = new LocalWorldPickup([hands]).snapshot(movement());
    expect(isPickupSnapshot(original)).toBe(true);
    const pile = { readyAtWorldMs: 0, isChopping: false };
    expect(isPickupSnapshot({ ...original, deadwood: pile })).toBe(true);
    expect(isPickupSnapshot({ ...original, deadwood: { ...pile, readyAtWorldMs: NaN } })).toBe(
        false,
    );
    expect(isPickupSnapshot({ ...original, deadwood: { ...pile, isChopping: 'no' } })).toBe(false);
});

test('a blocked approach in the active chunk prevents completion even on the last tick', () => {
    const chopping = new LocalWorldChopping();
    const pickup = new LocalWorldPickup([hands]);
    const timers = new LocalWorldLootTimers();
    const snapshot = movement(1.2);
    const snapshots = new Map([['tab', snapshot]]);
    const { xMeters, yMeters } = deadwood.position;
    const barrier = {
        id: 'fallen-branch',
        minXMeters: xMeters + 0.5,
        maxXMeters: xMeters + 0.7,
        minYMeters: yMeters - 1,
        maxYMeters: yMeters + 1,
    };
    const chunks = loadWorldChunks({ positions: [deadwood.position], previousChunks: [] });
    const blocked = chunks.map(chunk =>
        chunk.chunkX === -1 && chunk.chunkY === 0
            ? { ...chunk, obstacles: [...chunk.obstacles, barrier] }
            : chunk,
    );
    const input = {
        snapshots,
        pickup,
        timers,
        interrupted: false,
        worldTimeMs: request.worldTimeMs,
    };
    chopping.request({ sessionId: 'tab', command, origin: snapshot.player.position });
    for (let i = 1; i < deadwood.chopTicks; i++) chopping.step({ ...input, chunks });
    expect(chopping.isChopping()).toBe(true);

    chopping.step({ ...input, chunks: blocked });
    expect(chopping.isChopping()).toBe(false);
    expect(pickup.stagedLocations()).toEqual([hands]);
    expect(timers.pendingSave()).toBeNull();
});

test.each([
    'step away',
    'damage',
    'disconnect',
    'cancel',
    'another axe',
    'no tool',
    'out of reach',
])('%s leaves the pile and timer untouched', reason => {
    const chopping = new LocalWorldChopping();
    const pickup = new LocalWorldPickup([hands]);
    const timers = new LocalWorldLootTimers();
    const chunks = loadWorldChunks({ positions: [deadwood.position], previousChunks: [] });
    const tick = (offset = 0, interrupted = false) => {
        chopping.step({
            chunks,
            pickup,
            timers,
            interrupted,
            snapshots: new Map([['tab', movement(offset)]]),
            worldTimeMs: request.worldTimeMs,
        });
    };
    const distance = reason === 'out of reach' ? 2 : 0;
    const action = { sessionId: 'tab', command, origin: movement(distance).player.position };
    chopping.request(action);
    for (let i = 1; i < deadwood.chopTicks; i++) tick(distance);
    expect(chopping.isChopping()).toBe(reason !== 'out of reach');
    if (reason === 'another axe')
        pickup.stageLocations([{ ...hands, item: { ...axe, itemId: 'other-axe' } }]);
    if (reason === 'no tool') pickup.stageLocations([]);
    if (reason === 'disconnect') chopping.leave('tab');
    if (reason === 'cancel') chopping.cancel('tab');
    tick(reason === 'step away' ? 0.1 : distance, reason === 'damage');
    if (reason !== 'disconnect') chopping.request(action);
    tick(distance);
    expect(chopping.isChopping()).toBe(false);
    expect(pickup.stagedLocations().some(({ item }) => item.kind === 'firewood')).toBe(false);
    expect(timers.pendingSave()).toBeNull();
});
