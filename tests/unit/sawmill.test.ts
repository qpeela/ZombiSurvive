import { deadwood, initialGroundItem, sawmill, workshopCrate } from '@zombi-survive/content';
import type { InventoryItem, ItemLocation, WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isPickupSnapshot,
    isSawFirewoodCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    inventoryWeightGrams,
    resolveMovement,
    sawFirewood,
    stepChopping,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const playerId = 'carpenter';
const bundle = { itemId: 'deadwood:restock:28803000', kind: 'firewood' } as const;
const command = { type: 'saw-firewood', itemId: bundle.itemId, inventoryVersion, protocolVersion };
const position = sawmill.position;
const snapshot = (at: WorldPosition = position) =>
    createMovementSnapshot(
        'world',
        1,
        {
            playerId,
            position: at,
            stamina: 1,
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
        },
        null,
    );
const fuel = {
    type: 'container',
    playerId,
    item: bundle,
    cell: { column: 0, row: 0 },
} as const;

test('the v1 clearing has a two-way approach and leaves the old loot accessible', () => {
    const chunks = loadWorldChunks({ positions: sawmill.trail, previousChunks: [] });
    const obstacles = chunks.flatMap(chunk => chunk.obstacles);
    let from: WorldPosition = deadwood.position;
    for (const to of sawmill.trail.slice(1)) {
        expect(resolveMovement(from, to, obstacles)).toEqual(to);
        expect(resolveMovement(to, from, obstacles)).toEqual(from);
        from = to;
    }

    for (const item of chunks.flatMap(chunk => generateChunkLoot(chunk))) {
        expect(
            Math.hypot(
                item.position.xMeters - position.xMeters,
                item.position.yMeters - position.yMeters,
            ),
        ).toBeGreaterThan(3);
    }
});

test('both boards must fit after freeing the bundle, with no automatic repacking', () => {
    const items: InventoryItem[] = [
        { ...bundle, cell: fuel.cell },
        { kind: 'crowbar', itemId: 'heavy', cell: { column: 2, row: 0 } },
        { kind: 'club', itemId: 'club', cell: { column: 1, row: 1 } },
        { kind: 'bandage', itemId: 'bandage', cell: { column: 1, row: 2 } },
        { kind: 'knife', itemId: 'knife', cell: { column: 0, row: 1 } },
        { kind: 'cloth', itemId: 'cloth', cell: { column: 3, row: 0 } },
    ];
    const blocker = {
        kind: 'apple',
        itemId: 'apple',
        harvestedAtWorldMs: 0,
        cell: { column: 3, row: 1 },
    } as const;
    expect(inventoryWeightGrams([...items, blocker])).toBe(2000);
    expect(sawFirewood([...items, blocker], bundle.itemId)).toBeNull();
    const blocked = new LocalWorldPickup(
        [...items, blocker].map(({ cell, ...item }) => ({
            type: 'container',
            playerId,
            cell,
            item,
        })),
    );
    blocked.receiveSupplyUse('first', command);
    blocked.step(new Map([['first', snapshot()]]));
    expect(blocked.takePendingSave()).toBeNull();
    expect(blocked.snapshot(snapshot()).items).toEqual([...items, blocker]);

    const packed = [...items, { ...blocker, cell: { column: 0, row: 2 } }];
    const planks = sawFirewood(packed, bundle.itemId);
    expect(planks).toMatchObject([
        { kind: 'plank', cell: fuel.cell },
        { kind: 'plank', cell: { column: 2, row: 1 } },
    ]);
    expect(inventoryWeightGrams(planks ?? [])).toBe(500);
    expect(inventoryWeightGrams(packed)).toBe(2000);
});

test('the host rejects missing, stale, dead, distant and unowned targets, including a burned bundle', () => {
    expect(isSawFirewoodCommand(command)).toBe(true);
    for (const invalid of [
        { itemId: '' },
        { itemId: 7 },
        { inventoryVersion: 0 },
        { protocolVersion: 0 },
    ]) {
        expect(isSawFirewoodCommand({ ...command, ...invalid })).toBe(false);
    }
    const step = (
        location: ItemLocation,
        {
            at = position,
            health = 100,
            itemId = bundle.itemId,
        }: { at?: WorldPosition; health?: number; itemId?: string } = {},
    ) => {
        const pickup = new LocalWorldPickup([location]);
        pickup.receiveSupplyUse('first', { ...command, itemId });
        pickup.step(new Map([['first', snapshot(at)]]), () => health);

        return pickup.takePendingSave();
    };
    expect(step(fuel, { at: deadwood.position })).toBeNull();
    expect(step(fuel, { health: 0 })).toBeNull();
    expect(step(fuel, { itemId: 'deadwood:restock:1' })).toBeNull();
    expect(step({ ...fuel, playerId: 'someone' })).toBeNull();
    expect(step({ type: 'consumed', item: bundle })).toBeNull();
    expect(step({ type: 'storage', storageId: workshopCrate.id, item: bundle })).toBeNull();
    expect(step(fuel)).toHaveLength(2);
});

test('a queued replay does not spend the next bundle or publish unfinished boards', () => {
    const spare = { itemId: 'deadwood:restock:57606000', kind: 'firewood' } as const;
    const pickup = new LocalWorldPickup([
        fuel,
        { ...fuel, item: spare, cell: { column: 2, row: 0 } },
    ]);
    const state = snapshot();
    const sessions = new Map([['tab', state]]);
    pickup.receiveSupplyUse('tab', command);
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toHaveLength(3);
    pickup.receiveSupplyUse('tab', command);
    pickup.step(sessions);
    expect(pickup.snapshot(state).items.map(item => item.kind)).toEqual(['firewood', 'firewood']);
    pickup.confirmSave();
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(state).items).toMatchObject([
        spare,
        { kind: 'plank' },
        { kind: 'plank' },
    ]);
    const legacy = pickup.snapshot(state, { supportsPlanks: false });
    expect(legacy.items).toMatchObject([spare]);
    expect(isPickupSnapshot(legacy)).toBe(true);
    expect(isPickupSnapshot({ ...legacy, hasSawmill: 'true' })).toBe(false);
    expect(pickup.weightGrams(playerId)).toBe(1100);
});

test('a save needs both distinct boards and cannot also contain their source bundle', () => {
    const base = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const read = (...locations: ItemLocation[]) =>
        readSavedItems(JSON.stringify([...base, ...locations]), playerId);
    const expired = (index: number) =>
        ({
            type: 'expired',
            item: { kind: 'plank', itemId: `${bundle.itemId}:plank:${String(index)}` },
        }) as const;

    expect(read(expired(1), expired(2))).toHaveLength(base.length + 2);
    expect(() => read(expired(2))).toThrow('invalid item');
    expect(() => read(expired(1), expired(1))).toThrow('invalid item');
    expect(() => read(expired(1), expired(3))).toThrow('invalid item');
    expect(() => read(expired(1), expired(2), { type: 'consumed', item: bundle })).toThrow(
        'invalid item',
    );
});

test('a later harvest removes only fully expired pairs, even when a sibling is stored elsewhere', () => {
    const axeId = 'held-axe';
    const split = [
        {
            type: 'storage',
            storageId: workshopCrate.id,
            item: { kind: 'plank', itemId: 'deadwood:restock:1:plank:1' },
        },
        { type: 'expired', item: { kind: 'plank', itemId: 'deadwood:restock:1:plank:2' } },
    ] as const;
    const locations = [
        ...split,
        { type: 'hands', playerId, item: { kind: 'axe', itemId: axeId } },
        { type: 'expired', item: { kind: 'plank', itemId: 'deadwood:restock:2:plank:1' } },
        { type: 'expired', item: { kind: 'plank', itemId: 'deadwood:restock:2:plank:2' } },
    ] as const;
    const result = stepChopping({
        locations,
        playerId,
        axeId,
        expectedReadyAtWorldMs: 2,
        readyAtWorldMs: 2,
        worldTimeMs: 2,
        ticks: deadwood.chopTicks,
    });
    if (result.state !== 'finished') throw new Error('Missing firewood');

    expect(result.locations.filter(({ item }) => item.kind === 'plank')).toEqual(split);
    expect(result.locations.at(-1)?.item.kind).toBe('firewood');
});
