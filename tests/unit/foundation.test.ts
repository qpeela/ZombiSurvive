import { baseSites, initialGroundItem, workshopCrate } from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isLayFoundationCommand,
    isPickupSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import { addStarterWeapons, findInventorySpace } from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const playerId = 'carpenter';
const [mill, farm] = baseSites;
const approach = { xMeters: -61, yMeters: 53 };
const snapshot = (position: WorldPosition = approach) =>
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
    );
const pair = (deadline: number, row: number) =>
    [1, 2].map(index => ({
        type: 'container' as const,
        playerId,
        item: {
            kind: 'plank' as const,
            itemId: `deadwood:restock:${String(deadline)}:plank:${String(index)}`,
        },
        cell: { column: 2 * (index - 1), row },
    }));
const boards = pair(28803000, 0);
const spares = pair(57606000, 1);
const command = {
    type: 'lay-foundation',
    protocolVersion,
    inventoryVersion,
    siteId: mill.id,
    plankIds: boards.map(({ item }) => item.itemId),
};

test('only two distinct boards and a valid target can be submitted', () => {
    expect(isLayFoundationCommand(command)).toBe(true);
    for (const invalid of [
        { protocolVersion: 0 },
        { inventoryVersion: 0 },
        { siteId: '' },
        { plankIds: null },
        { plankIds: ['one'] },
        { plankIds: ['one', 'one'] },
        { plankIds: ['one', 2] },
        { plankIds: ['one', 'two', 'three'] },
    ])
        expect(isLayFoundationCommand({ ...command, ...invalid })).toBe(false);

    const state = new LocalWorldPickup(boards).snapshot(snapshot());
    expect(state.foundationSiteId).toBeNull();
    expect(isPickupSnapshot(state)).toBe(true);
    expect(isPickupSnapshot({ ...state, foundationSiteId: 1 })).toBe(false);
    expect(isPickupSnapshot({ ...state, foundationSiteId: mill.id, blockedSiteId: farm.id })).toBe(
        false,
    );
});

test('the host rechecks the stake, life, ownership and exact board IDs even with spare wood', () => {
    const attempt = ({
        locations = [...boards, ...spares],
        position = approach,
        siteId = mill.id,
        health = 100,
    }: {
        locations?: readonly ItemLocation[];
        position?: WorldPosition;
        siteId?: string;
        health?: number;
    }) => {
        const pickup = new LocalWorldPickup(locations);
        pickup.receiveSupplyUse('a', { ...command, siteId });
        pickup.step(new Map([['a', snapshot(position)]]), () => health);

        return pickup.takePendingSave();
    };
    expect(attempt({ health: 0 })).toBeNull();
    expect(attempt({ position: { ...approach, yMeters: 53.51 } })).toBeNull();
    expect(attempt({ position: mill.position })).toBeNull();
    expect(attempt({ siteId: farm.id })).toBeNull();
    expect(attempt({ siteId: 'unknown' })).toBeNull();
    expect(attempt({ locations: boards.slice(1) })).toBeNull();
    const first = boards[0];
    if (first === undefined) throw new Error('Missing plank');
    for (const replacement of [
        { ...first, playerId: 'other' },
        { ...first, item: { ...first.item, kind: 'firewood' } },
        { type: 'storage', storageId: workshopCrate.id, item: first.item },
        { type: 'corpse', corpseId: 'body', item: first.item },
    ] as const) {
        expect(attempt({ locations: [replacement, ...boards.slice(1), ...spares] })).toBeNull();
    }

    expect(attempt({ position: { ...approach, yMeters: 53.5 } })).toEqual([
        ...spares,
        ...boards.map(({ item }) => ({ type: 'foundation', siteId: mill.id, item })),
    ]);
});

test('a late occupant anywhere on the floor or rim prevents the whole placement', () => {
    const center = { xMeters: -61, yMeters: 50 };
    let zombies: readonly WorldPosition[] = [];
    const pickup = new LocalWorldPickup(
        boards,
        [],
        () => 10,
        Infinity,
        () => zombies,
    );
    const movement = snapshot();
    const sessions = new Map([['a', movement]]);
    expect(pickup.snapshot(movement).blockedSiteId).toBeUndefined();
    pickup.receiveSupplyUse('a', command);
    zombies = [center];
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement).blockedSiteId).toBe(mill.id);
    zombies = [];
    pickup.setCorpses([
        { corpseId: 'body', playerId, position: mill.position, diedAtMs: 0, expiresAtMs: 11 },
    ]);
    pickup.receiveSupplyUse('a', command);
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement).items).toHaveLength(2);
    const loot = new LocalWorldPickup([
        ...boards,
        { type: 'ground', item: { ...initialGroundItem, position: center } },
    ]);
    loot.receiveSupplyUse('a', command);
    loot.step(sessions);
    expect(loot.takePendingSave()).toBeNull();

    const terrain = loadWorldChunks({ positions: [approach], previousChunks: [] });
    const north = mill.sections.find(section => section.id === 'north-1');
    if (north === undefined) throw new Error('Missing north wall slot');
    const chunks = terrain.map(chunk =>
        chunk.chunkX === -1 && chunk.chunkY === 1
            ? { ...chunk, obstacles: [...chunk.obstacles, north] }
            : chunk,
    );
    pickup.setCorpses([]);
    pickup.receiveSupplyUse('a', command);
    pickup.step(sessions, undefined, undefined, undefined, { chunks, isTapRunning: false });
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement, { chunks }).blockedSiteId).toBe(mill.id);
    expect(pickup.snapshot(movement, { chunks: terrain }).blockedSiteId).toBeUndefined();
});

test('competing pairs spend exactly one pair and the committed deck blocks the other site', () => {
    const pickup = new LocalWorldPickup([...boards, ...spares]);
    const movement = snapshot();
    const spareIds = spares.map(({ item }) => item.itemId);
    const retry = { ...command, plankIds: spareIds };
    const sessions = new Map([
        ['a', movement],
        ['b', movement],
    ]);
    pickup.receiveSupplyUse('a', command);
    pickup.receiveSupplyUse('b', retry);
    pickup.step(sessions);
    expect(pickup.takePendingSave()?.filter(location => location.type === 'foundation')).toEqual(
        boards.map(({ item }) => ({ type: 'foundation', siteId: mill.id, item })),
    );
    expect(pickup.snapshot(movement).foundationSiteId).toBeNull();
    expect(pickup.weightGrams(playerId)).toBe(1000);
    pickup.receiveSupplyUse('a', command);
    pickup.step(sessions);
    pickup.confirmSave();
    pickup.step(sessions);
    expect(pickup.takePendingSave()).toBeNull();
    const result = pickup.snapshot(movement);
    expect(result.foundationSiteId).toBe(mill.id);
    expect(pickup.weightGrams(playerId)).toBe(500);
    expect(result.items.map(item => item.itemId)).toEqual(spareIds);
    expect(findInventorySpace({ items: result.items, item: initialGroundItem })).toEqual({
        column: 0,
        row: 0,
    });

    const other = snapshot({ xMeters: -48, yMeters: 140 });
    pickup.receiveSupplyUse('a', { ...retry, siteId: farm.id });
    pickup.receive('b', { type: 'pickup-item', protocolVersion, itemId: command.plankIds[0] });
    pickup.step(
        new Map([
            ['a', other],
            ['b', other],
        ]),
    );
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(other).foundationSiteId).toBe(mill.id);
});

test('save validation requires one complete deck on a known site with no inventory owner', () => {
    const base = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const read = (items: unknown[]) =>
        readSavedItems(JSON.stringify([...base, ...items]), playerId);
    const deck = boards.map(({ item }) => ({ type: 'foundation', siteId: farm.id, item }));
    expect(read(deck)).toEqual([...base, ...deck]);
    expect(() => read([{ ...deck[0], type: 'expired' }, deck[1]])).toThrow('invalid item');
    expect(() => read([{ ...deck[0], siteId: mill.id }, deck[1]])).toThrow('invalid item');
    expect(() => read(deck.map(item => ({ ...item, siteId: 'unknown' })))).toThrow('invalid item');
    expect(() => read([{ ...deck[0], playerId }, deck[1]])).toThrow('invalid item');
    expect(() => read([...deck, ...spares.map(({ item }) => ({ ...deck[0], item }))])).toThrow(
        'invalid item',
    );
});
