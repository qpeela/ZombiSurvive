import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Client } from '@colyseus/core';
import {
    baseSites,
    corpseSettings,
    deadwood,
    farmstead,
    forestSpring,
    restSettings,
    sawmill,
    supplyChest,
    workshopCrate,
    workshopHearth,
    workshopWater,
} from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';
import {
    firearmVersion,
    inventoryVersion,
    isPickupSnapshot,
    pickupStateRequest,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    harvestPotato,
    installedWalls,
    playerInventory,
    sawFirewood,
    springBottle,
    stationGutterId,
    stepChopping,
    transferWeapon,
} from '@zombi-survive/simulation';
import { afterEach, expect, test, vi } from 'vitest';

import { LocalWorldLootTimers } from '../../apps/server/src/local-world-loot-timers.ts';
import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { LocalWorldRoom } from '../../apps/server/src/local-world-room.ts';
import { LocalWorldZombie } from '../../apps/server/src/local-world-zombie.ts';
import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/src/saved-chunk-loot.ts';
import { SoloWorldStore } from '../../apps/server/src/solo-world-store.ts';
import { WorldAccess } from '../../apps/server/src/world-access.ts';

const directory = () => mkdtempSync(join(tmpdir(), 'zombi-wood-'));
const startMs = 57_000;
const oldWorld = (path: string) => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const axeId = playerId + ':axe';
    const locations = transferWeapon({
        locations: [
            ...seed.initialItemLocations,
            ...chunkLootForKey('-1,0').map(initialChunkLootLocation),
        ],
        playerId,
        type: 'equip-weapon',
        itemId: axeId,
    });
    try {
        seed.savePosition(deadwood.position, startMs);
        seed.saveItemLocations(locations);
    } finally {
        seed.close();
    }

    return { playerId, axeId, locations };
};

const openRoom = (store: SoloWorldStore) => {
    const { playerId } = store.initialWorld;
    const room = new LocalWorldRoom();
    let step = () => {};
    vi.spyOn(room, 'setTimestep').mockImplementation(callback => {
        step = () => callback?.(50);
    });
    const handlers = new Map<string, (client: Client, value: unknown) => unknown>();
    vi.spyOn(room, 'onMessage').mockImplementation((type, handler: unknown) => {
        if (typeof type === 'string' && typeof handler === 'function')
            handlers.set(type, handler as (client: Client, value: unknown) => unknown);
        return () => {};
    });
    const onSaveError = vi.fn();
    const send = vi.fn<(type: string, value: unknown) => void>();
    const tab = (
        sessionId: string,
        capabilities: {
            firewood?: boolean;
            gutter?: boolean;
            planks?: boolean;
            yardHearth?: boolean;
            potatoBed?: boolean;
            chest?: boolean;
            potato?: boolean;
            potatoStew?: boolean;
        } = {
            firewood: true,
            gutter: true,
            planks: true,
            yardHearth: true,
            potatoBed: true,
            chest: true,
            potato: true,
            potatoStew: true,
        },
    ) => {
        const client = { sessionId, auth: playerId, send } as unknown as Client;
        room.clients.push(client);
        room.onJoin(client, capabilities);
        return client;
    };
    const snapshot = (client: Client) => {
        const state = handlers.get(pickupStateRequest)?.(client, undefined);
        if (!isPickupSnapshot(state)) throw new Error('Invalid pickup response');

        return state;
    };
    const inventory = (client: Client) => {
        const state = snapshot(client);

        return {
            pile: state.deadwood,
            wood: state.items.filter(item => item.kind === 'firewood'),
        };
    };

    room.onCreate({
        access: new WorldAccess(false, 4000, 0, playerId),
        soloStore: store,
        onSaveError,
    });

    return { room, step, handlers, onSaveError, send, tab, inventory, snapshot };
};

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

test.each([false, true])(
    'two tabs see one durable bundle and timer together (SQLite failure: %s)',
    failed => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { axeId, locations } = oldWorld(path);
        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_chop BEFORE UPDATE OF loot_restocks ON solo_world WHEN instr(NEW.loot_restocks,'deadwood') > 0 BEGIN SELECT RAISE(ABORT, 'pile failure'); END",
            );
            database.close();
        }
        const store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, inventory } = openRoom(store);
        try {
            expect(store.initialItemLocations).toEqual(locations);
            expect(store.initialWorld.position).toEqual(deadwood.position);
            expect(store.initialLootRestocks.has(deadwood.id)).toBe(false);
            const first = tab('first');
            const second = tab('second');
            const legacy = tab('legacy', {});
            const chop = (client: Client, sequence: number) =>
                handlers.get('chop-firewood')?.(client, {
                    type: 'chop-firewood',
                    inventoryVersion,
                    protocolVersion,
                    itemId: axeId,
                    sequence,
                    readyAtWorldMs: 0,
                });
            chop(first, 1);
            step();
            vi.advanceTimersByTime(1);
            handlers.get('cancel-rest')?.(second, { type: 'cancel-rest', protocolVersion });
            expect(inventory(second).pile?.isChopping).toBe(true);
            handlers.get('cancel-chopping')?.(second, { type: 'cancel-chopping', protocolVersion });
            expect(inventory(first).pile).toEqual({ readyAtWorldMs: 0, isChopping: false });

            chop(first, 2);
            chop(second, 1);
            for (let tick = 1; tick < deadwood.chopTicks; tick++) {
                step();
                vi.advanceTimersByTime(1);
            }
            expect(inventory(first)).toEqual({
                pile: { readyAtWorldMs: 0, isChopping: true },
                wood: [],
            });
            send.mockClear();
            chop(first, 2);
            step();
            expect(send).not.toHaveBeenCalled();
            expect(inventory(first).wood).toHaveLength(0);
            expect(inventory(second).pile?.readyAtWorldMs).toBe(0);
            vi.advanceTimersByTime(1);
            const readyAtWorldMs = startMs + 3000 * (1 + deadwood.chopTicks) + deadwood.restockMs;
            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'pile failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(inventory(first).wood).toHaveLength(0);
                expect(inventory(first).pile?.readyAtWorldMs).toBe(0);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(inventory(first)).toMatchObject({
                    pile: { readyAtWorldMs, isChopping: false },
                    wood: [{ kind: 'firewood' }],
                });
                expect(inventory(second)).toEqual(inventory(first));
                expect(inventory(legacy)).toEqual({ pile: undefined, wood: [] });
                chop(second, 2);
                step();
                expect(inventory(second).pile?.isChopping).toBe(false);
            }
            store.close();
            const restored = new SoloWorldStore(path);
            try {
                expect(restored.initialLootRestocks.get(deadwood.id)).toBe(
                    failed ? undefined : readyAtWorldMs,
                );
                expect(
                    restored.initialItemLocations.filter(({ item }) => item.kind === 'firewood'),
                ).toHaveLength(failed ? 0 : 1);
            } finally {
                restored.close();
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each(['success', 'SQLite failure', 'death'])(
    'two tabs harvest one potato and publish the next deadline with the item (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { locations } = oldWorld(path);
        const [north, south] = farmstead.rows;
        const isDying = outcome === 'death';
        const isFailure = outcome === 'SQLite failure';
        const seed = new SoloWorldStore(path);
        const oldLoot = chunkLootForKey('-1,2').map(initialChunkLootLocation);
        seed.saveCombat(
            isDying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
            [...locations, ...oldLoot],
            north.position,
        );
        seed.close();
        if (isFailure) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_harvest BEFORE UPDATE OF loot_restocks ON solo_world WHEN instr(NEW.loot_restocks,'potato-north') > 0 BEGIN SELECT RAISE(ABORT, 'harvest failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, snapshot } = openRoom(store);
        try {
            expect(store.initialWorld.position).toEqual(north.position);
            const first = tab('first');
            const second = tab('second');
            const legacy = tab('legacy', { firewood: true });
            const rows = (deadline: number) => [
                { rowId: north.id, readyAtWorldMs: deadline },
                { rowId: south.id, readyAtWorldMs: 0 },
            ];
            const potatoes = (client: Client) => {
                const { items, corpses } = snapshot(client);

                return [...items, ...(corpses ?? []).flatMap(body => body.items)].filter(
                    item => item.kind === 'potato',
                );
            };
            const command = {
                type: 'harvest-potato',
                inventoryVersion,
                protocolVersion,
                itemId: north.id,
                revision: 0,
            };
            const harvest = handlers.get(command.type);
            harvest?.(first, command);
            harvest?.(second, command);
            step();
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(first).potatoRows).toEqual(rows(0));
            expect(potatoes(second)).toEqual([]);
            vi.advanceTimersByTime(1);
            const harvestedAtWorldMs = startMs + 3000;
            const deadline = harvestedAtWorldMs + farmstead.maturityMs;
            if (isFailure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'harvest failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(snapshot(second).potatoRows).toEqual(rows(0));
                expect(potatoes(first)).toEqual([]);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(snapshot(first).potatoRows).toEqual(rows(deadline));
                expect(potatoes(second)).toMatchObject([{ harvestedAtWorldMs }]);
                expect(snapshot(legacy).potatoRows).toBeUndefined();
                expect(potatoes(legacy)).toEqual([]);
                harvest?.(first, command);
                step();
                vi.advanceTimersByTime(1);
                expect(potatoes(first)).toEqual(potatoes(second));
                expect(potatoes(first)).toHaveLength(1);
            }

            store.close();
            store = new SoloWorldStore(path);
            const crop = () =>
                store.initialItemLocations.filter(({ item }) => item.kind === 'potato');
            expect(store.initialItemLocations).toEqual(expect.arrayContaining(oldLoot));
            expect(store.initialLootRestocks.get(north.id)).toBe(isFailure ? undefined : deadline);
            expect(store.initialLootRestocks.has(south.id)).toBe(false);
            if (isFailure) {
                expect(crop()).toEqual([]);
                return;
            }

            expect(crop()).toMatchObject([{ type: isDying ? 'corpse' : 'container' }]);
            if (isDying) {
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                const stopped = store.initialWorldTimeMs;
                store.close();
                vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
                store = new SoloWorldStore(path);
                expect(crop()).toMatchObject([{ type: 'expired' }]);
                expect(store.initialCorpses).toEqual([]);
                expect(store.initialWorldTimeMs).toBe(stopped);
                expect(store.initialLootRestocks.get(north.id)).toBe(deadline);
            }

            store.close();
            const database = new DatabaseSync(path);
            database.exec("UPDATE solo_world SET loot_restocks = '[]'");
            database.close();
            expect(() => new SoloWorldStore(path)).toThrow('invalid loot restock');
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

const chopBundle = (path: string) => {
    const { playerId, axeId, locations } = oldWorld(path);
    const result = stepChopping({
        playerId,
        axeId,
        locations,
        ticks: deadwood.chopTicks,
        worldTimeMs: startMs,
        readyAtWorldMs: 0,
        expectedReadyAtWorldMs: 0,
    });
    if (result.state !== 'finished') throw new Error('Missing firewood');

    return { playerId, result };
};

test.each(['success', 'SQLite failure', 'death'])(
    'two tabs saw the same legacy bundle once, publishing only a complete save (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { result } = chopBundle(path);
        const isDying = outcome === 'death';
        const isFailure = outcome === 'SQLite failure';
        const seed = new SoloWorldStore(path);
        const oldLoot = chunkLootForKey('-1,1').map(initialChunkLootLocation);
        seed.saveCombat(
            isDying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
            [...result.locations, ...oldLoot],
            sawmill.position,
            undefined,
            undefined,
            undefined,
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, result.readyAtWorldMs]]) },
        );
        seed.close();
        if (isFailure) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_saw BEFORE UPDATE OF item_location ON solo_world WHEN instr(NEW.item_location,'plank') > 0 BEGIN SELECT RAISE(ABORT, 'saw failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, inventory, snapshot } =
            openRoom(store);
        try {
            expect(store.initialWorld.position).toEqual(sawmill.position);
            const first = tab('first');
            const second = tab('second');
            const legacy = tab('legacy', { firewood: true, potato: true, potatoStew: true });
            expect(snapshot(first).hasSawmill).toBe(true);
            expect(snapshot(legacy).hasSawmill).toBeUndefined();
            const bundle = inventory(first).wood[0];
            if (bundle === undefined) throw new Error('Missing firewood');

            const planks = (client: Client) => {
                const { items, corpses } = snapshot(client);

                return [...items, ...(corpses ?? []).flatMap(body => body.items)].filter(
                    item => item.kind === 'plank',
                );
            };
            const command = {
                type: 'saw-firewood',
                itemId: bundle.itemId,
                inventoryVersion,
                protocolVersion,
            };
            const saw = handlers.get(command.type);
            saw?.(first, command);
            saw?.(second, command);
            step();
            expect(send).not.toHaveBeenCalled();
            expect(inventory(first).wood).toEqual([bundle]);
            expect(planks(second)).toEqual([]);
            vi.advanceTimersByTime(1);
            if (isFailure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'saw failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(inventory(second).wood).toEqual([bundle]);
                expect(planks(first)).toEqual([]);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(inventory(first).wood).toEqual([]);
                expect(planks(first)).toHaveLength(2);
                expect(planks(second)).toEqual(planks(first));
                expect(planks(legacy)).toEqual([]);
            }

            store.close();
            store = new SoloWorldStore(path);
            const boards = () =>
                store.initialItemLocations.filter(({ item }) => item.kind === 'plank');
            expect(store.initialItemLocations).toEqual(expect.arrayContaining(oldLoot));
            expect(store.initialLootRestocks.get(deadwood.id)).toBe(result.readyAtWorldMs);
            expect(
                store.initialItemLocations.some(({ item }) => item.itemId === bundle.itemId),
            ).toBe(isFailure);
            if (isFailure) {
                expect(boards()).toEqual([]);
                return;
            }

            const type = isDying ? 'corpse' : 'container';
            expect(boards()).toMatchObject([{ type }, { type }]);
            if (isDying) {
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                const stopped = store.initialWorldTimeMs;
                store.close();
                vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
                store = new SoloWorldStore(path);
                expect(boards()).toMatchObject([{ type: 'expired' }, { type: 'expired' }]);
                expect(store.initialCorpses).toEqual([]);
                expect(store.initialWorldTimeMs).toBe(stopped);
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each(['success', 'SQLite failure', 'death'])(
    'one foundation at the farm is committed with its boards, clock and life (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { playerId, result } = chopBundle(path);
        const isDying = outcome === 'death';
        const isFailure = outcome === 'SQLite failure';
        const farm = baseSites[1];
        const items = playerInventory(result.locations, playerId);
        const bundle = items.find(item => item.kind === 'firewood');
        if (bundle === undefined) throw new Error('Missing firewood');
        const boards = sawFirewood(items, bundle.itemId);
        if (boards === null) throw new Error('Missing boards');

        const oldLoot = chunkLootForKey('-1,2').map(initialChunkLootLocation);
        const packed = boards.map(({ cell, ...item }) => ({
            type: 'container' as const,
            item,
            cell,
            playerId,
        }));
        const seed = new SoloWorldStore(path);
        seed.saveCombat(
            isDying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
            [
                ...result.locations.filter(location => location.item.itemId !== bundle.itemId),
                ...oldLoot,
                ...packed,
            ],
            { ...farm.position, yMeters: farm.position.yMeters + 1 },
            undefined,
            undefined,
            undefined,
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, result.readyAtWorldMs]]) },
        );
        seed.close();
        if (isFailure) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_deck BEFORE UPDATE OF item_location ON solo_world WHEN instr(NEW.item_location,'foundation') > 0 BEGIN SELECT RAISE(ABORT, 'foundation failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, snapshot } = openRoom(store);
        try {
            const first = tab('first');
            const second = tab('second');
            const legacy = tab('legacy', {});
            const command = {
                type: 'lay-foundation',
                siteId: farm.id,
                inventoryVersion,
                protocolVersion,
                plankIds: boards.map(item => item.itemId),
            };
            const lay = handlers.get(command.type);
            lay?.(first, command);
            lay?.(second, command);
            step();
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(first).foundationSiteId).toBeNull();
            expect(snapshot(second).items).toEqual(expect.arrayContaining([...boards]));
            vi.advanceTimersByTime(1);
            if (isFailure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'foundation failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(snapshot(second).foundationSiteId).toBeNull();
                expect(snapshot(first).items).toEqual(expect.arrayContaining([...boards]));
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                for (const client of [first, second]) {
                    const state = snapshot(client);
                    expect(state.foundationSiteId).toBe(farm.id);
                    expect(state.items.some(item => item.kind === 'plank')).toBe(false);
                }

                expect(snapshot(legacy).foundationSiteId).toBeUndefined();
            }

            store.close();
            store = new SoloWorldStore(path);
            const planks = () =>
                store.initialItemLocations.filter(({ item }) => item.kind === 'plank');
            const deck = packed.map(({ item }) => ({ type: 'foundation', siteId: farm.id, item }));
            expect(planks()).toEqual(isFailure ? packed : deck);
            expect(store.initialItemLocations).toEqual(expect.arrayContaining(oldLoot));
            expect(store.initialWorldTimeMs).toBe(isFailure ? startMs : startMs + 3000);
            expect(store.initialLootRestocks.get(deadwood.id)).toBe(result.readyAtWorldMs);
            if (isDying) {
                expect(store.initialCorpses).toHaveLength(1);
                expect(
                    store.initialItemLocations.some(location => location.type === 'corpse'),
                ).toBe(true);
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                store.close();
                vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
                store = new SoloWorldStore(path);
                expect(store.initialCorpses).toEqual([]);
                expect(store.initialWorldTimeMs).toBe(startMs + 3000);
                expect(planks()).toEqual(deck);
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each(
    ['success', 'SQLite failure', 'death'].flatMap(outcome => [
        { type: 'wall', y: 135, outcome },
        { type: 'gate', y: 139, outcome },
    ]),
)(
    '$type, player position and a simultaneous shot share the same commit ($outcome)',
    ({ type, y, outcome }) => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { playerId, result } = chopBundle(path);
        const items = playerInventory(result.locations, playerId);
        const bundle = items.find(item => item.kind === 'firewood');
        if (bundle === undefined) throw new Error('Missing firewood');
        const boards = sawFirewood(items, bundle.itemId);
        const first = boards?.[0];
        const second = boards?.[1];
        if (first === undefined || second === undefined) throw new Error('Missing boards');

        const siteId = baseSites[1].id;
        const deck = [1, 2].map(number => ({
            type: 'foundation' as const,
            siteId,
            item: {
                kind: 'plank' as const,
                itemId: `deadwood:restock:${String(startMs)}:plank:${String(number)}`,
            },
        }));
        const pistol = {
            kind: 'pistol' as const,
            itemId: 'pistol-v1:0:0',
            rounds: 2,
            magazineCapacity: 8,
        };
        const equipment = result.locations
            .filter(location => location.item.itemId !== bundle.itemId)
            .map(location => {
                if (location.type === 'hands')
                    return { type: 'expired' as const, item: location.item };
                if (location.item.itemId === pistol.itemId)
                    return { type: 'hands' as const, playerId, item: pistol };

                return location;
            });
        const stock = [first, second].map(({ cell, ...item }) => ({
            type: 'container' as const,
            playerId,
            cell,
            item,
        }));
        const seed = new SoloWorldStore(path);
        const isGate = type === 'gate';
        const isDying = outcome === 'death';
        const failed = outcome === 'SQLite failure';
        // The last position checkpoint would be inside the barrier if placement only saved items.
        const start = { xMeters: -48, yMeters: y + 0.4 };
        const zombie = { xMeters: -48, yMeters: y - 0.6 };
        seed.saveCombat(
            isDying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
            [...equipment, ...deck, ...stock],
            start,
            undefined,
            undefined,
            new Map([['slow-zombie-1', zombie]]),
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, result.readyAtWorldMs]]) },
        );
        seed.close();
        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(
                `CREATE TRIGGER reject_build BEFORE UPDATE OF item_location ON solo_world WHEN instr(NEW.item_location,'"${type}"') > 0 BEGIN SELECT RAISE(ABORT, 'build failure'); END`,
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, tab, send, snapshot, onSaveError } = openRoom(store);
        const noise = vi.spyOn(LocalWorldZombie.prototype, 'hearConstruction');
        const shot = vi.spyOn(LocalWorldZombie.prototype, 'hearShot');
        try {
            const client = tab('builder');
            const other = tab('other');
            handlers.get('movement-input')?.(client, {
                type: 'movement-input',
                protocolVersion,
                sequence: 1,
                direction: { x: 0, y: 1 },
                isSneaking: false,
                isSprinting: false,
            });
            const action = isGate ? 'build-gate' : 'build-wall';
            handlers.get(action)?.(client, {
                type: action,
                inventoryVersion,
                protocolVersion,
                siteId,
                ...(isGate ? { revision: 0 } : { sectionId: 'north-1' }),
                itemId: first.itemId,
            });
            handlers.get('shoot-pistol')?.(other, {
                type: 'shoot-pistol',
                protocolVersion,
                firearmVersion,
                itemId: pistol.itemId,
                weaponRevision: 0,
                aim: { x: 0, y: -1 },
            });
            step();
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(other).items).toContainEqual(first);
            expect(noise).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(noise).toHaveBeenCalledTimes(failed ? 0 : 1);
            if (!failed) {
                expect(noise).toHaveBeenCalledWith(
                    expect.objectContaining({ position: { xMeters: -48, yMeters: y } }),
                );
                expect(noise).toHaveBeenCalledBefore(shot);
            }

            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'build failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(snapshot(client).items).toContainEqual(first);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(send).toHaveBeenCalledWith(
                    'movement-snapshot',
                    expect.objectContaining({
                        baseWalls: {
                            siteId,
                            hasRoof: false,
                            hasBed: false,
                            potatoBed: null,
                            yard: { hearthUntilWorldMs: null, stones: 'pile' },
                            chest: null,
                            sectionIds: isGate ? [] : ['north-1'],
                            constructionNoiseRadiusMeters: 12,
                            health: isGate ? { gate: 4 } : { 'north-1': 4 },
                            gate: isGate
                                ? { itemId: first.itemId, isOpen: false, revision: 0 }
                                : null,
                        },
                    }),
                );
                expect(send).toHaveBeenCalledWith(
                    'shot-action',
                    expect.objectContaining({
                        impact: { outcome: 'miss', position: { xMeters: -48, yMeters: y + 0.2 } },
                    }),
                );
            }

            store.close();
            store = new SoloWorldStore(path);
            const installed = () =>
                store.initialItemLocations.filter(location => location.type === type);
            const spare = () =>
                store.initialItemLocations.find(location => location.item.itemId === second.itemId);
            expect(store.initialWorldTimeMs).toBe(failed ? startMs : startMs + 3000);
            expect(store.initialLootRestocks.get(deadwood.id)).toBe(result.readyAtWorldMs);
            expect(store.initialZombiePositions.get('slow-zombie-1')).toEqual(zombie);
            expect(store.initialZombieHealth.has('slow-zombie-1')).toBe(false);
            if (failed) {
                expect(store.initialWorld.position).toEqual(start);
                expect(installed()).toEqual([]);
                expect(store.initialItemLocations).toEqual(expect.arrayContaining(stock));
                return;
            }

            expect(store.initialWorld.position.yMeters).toBeCloseTo(y + 0.6);
            const barrier = {
                type,
                siteId,
                ...(isGate ? { revision: 0, isOpen: false } : { sectionId: 'north-1' }),
                item: { kind: 'plank', itemId: first.itemId },
            };
            expect(installed()).toEqual([barrier]);
            if (isDying) {
                expect(spare()?.type).toBe('corpse');
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                store.close();
                vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
                store = new SoloWorldStore(path);
                expect(store.initialCorpses).toEqual([]);
                expect(spare()?.type).toBe('expired');
                expect(installed()).toEqual([barrier]);
                expect(store.initialWorldTimeMs).toBe(startMs + 3000);
            } else {
                expect(spare()?.type).toBe('container');
                store.savePosition(start);
                store.close();
                expect(() => new SoloWorldStore(path)).toThrow('occupied wall section');
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test('a 0.8.0 save keeps both old deadlines and starts longer cycles only on success', () => {
    const folder = directory();
    const path = join(folder, 'world.sqlite');
    const { playerId, axeId, locations } = oldWorld(path);
    const hour = 3_600_000;
    const woodAt = startMs + 6 * hour;
    const rowAt = startMs + 48 * hour;
    const rowId = farmstead.rows[0].id;
    const restocks = new Map([
        [deadwood.id, woodAt],
        [rowId, rowAt],
    ]);
    let store = new SoloWorldStore(path);
    try {
        store.saveItemLocations(
            [
                ...locations,
                {
                    type: 'consumed',
                    item: { kind: 'firewood', itemId: `${deadwood.id}:restock:${String(woodAt)}` },
                },
                {
                    type: 'consumed',
                    item: {
                        kind: 'potato-stew',
                        itemId: `${rowId}:restock:${String(rowAt)}`,
                        harvestedAtWorldMs: startMs,
                    },
                },
            ],
            { worldTimeMs: startMs, restocks },
        );
        store.close();
        store = new SoloWorldStore(path);
        const timers = new LocalWorldLootTimers([], store.initialLootRestocks);
        const chop = (worldTimeMs: number) =>
            stepChopping({
                playerId,
                axeId,
                locations: store.initialItemLocations,
                ticks: deadwood.chopTicks,
                expectedReadyAtWorldMs: woodAt,
                readyAtWorldMs: timers.deadwoodReadyAt(),
                worldTimeMs,
            });
        expect(chop(woodAt - 1).state).toBe('cancelled');
        const bundle = chop(woodAt);
        if (bundle.state !== 'finished') throw new Error('Missing firewood');
        expect(bundle.readyAtWorldMs).toBe(woodAt + 8 * hour);

        const harvest = (worldTimeMs: number) =>
            harvestPotato({
                playerId,
                rowId,
                locations: bundle.locations,
                revision: rowAt,
                readyAtWorldMs: timers.potatoReadyAt(rowId),
                worldTimeMs,
            });
        expect(harvest(rowAt - 1)).toBeNull();
        expect(harvest(rowAt)?.readyAtWorldMs).toBe(rowAt + 60 * hour);
    } finally {
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each([false, true])(
    'ignition, fuel and same-step death are published together (SQLite failure: %s)',
    failed => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { result } = chopBundle(path);
        const seed = new SoloWorldStore(path);
        seed.saveCombat(
            { health: 1, bleedingTicks: 1, cooldownTicks: 0 },
            result.locations,
            workshopHearth.position,
            undefined,
            undefined,
            undefined,
            {
                worldTimeMs: startMs,
                workshop: { ...seed.initialWorkshop, burnerFuel: 0 },
                restocks: new Map([[deadwood.id, result.readyAtWorldMs]]),
            },
        );
        seed.close();
        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_fire BEFORE UPDATE OF workshop ON solo_world BEGIN SELECT RAISE(ABORT, 'hearth failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, inventory } = openRoom(store);
        try {
            const client = tab('first');
            const bundle = inventory(client).wood[0];
            if (bundle === undefined) throw new Error('Legacy bundle missing');
            expect(store.initialWorkshop.hearthUntilWorldMs).toBeUndefined();
            expect(store.initialWorld.position).toEqual(workshopHearth.position);
            handlers.get('light-hearth')?.(client, {
                type: 'light-hearth',
                inventoryVersion,
                protocolVersion,
                itemId: bundle.itemId,
                revision: 0,
            });
            step();
            expect(send).not.toHaveBeenCalled();
            expect(inventory(client).wood).toEqual([bundle]);
            vi.advanceTimersByTime(1);
            const deadline = startMs + 3000 + workshopHearth.burnDurationMs;
            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'hearth failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(inventory(client).wood).toEqual([bundle]);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(send).toHaveBeenCalledWith(
                    'movement-snapshot',
                    expect.objectContaining({
                        workshop: { ...store.initialWorkshop, hearthUntilWorldMs: deadline },
                    }),
                );
                expect(inventory(client).wood).toEqual([]);
            }

            store.close();
            store = new SoloWorldStore(path);
            expect(store.initialCombat.health).toBe(failed ? 1 : 0);
            expect(store.initialWorkshop.burnerFuel).toBe(0);
            expect(store.initialWorkshop.hearthUntilWorldMs).toBe(failed ? undefined : deadline);
            expect(store.initialLootRestocks.get(deadwood.id)).toBe(result.readyAtWorldMs);
            expect(
                store.initialItemLocations.find(({ item }) => item.itemId === bundle.itemId)?.type,
            ).toBe(failed ? 'container' : 'consumed');
            if (!failed) {
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                store.close();
                vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
                store = new SoloWorldStore(path);
                expect(store.initialCorpses).toEqual([]);
                expect(store.initialWorldTimeMs).toBe(startMs + 3000);
                expect(store.initialWorkshop.hearthUntilWorldMs).toBe(deadline);
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

const cookingCases = ['success', 'SQLite failure', 'death'].flatMap(outcome => [
    { outcome, source: 'yard' },
    { outcome, source: 'workshop' },
]);
const cookingFire = (source: string, hearthUntilWorldMs: number) => {
    const site = baseSites[0];
    const siteId = site.id;
    const yard = source === 'yard';
    const installation = yard
        ? [
              ...[1, 2].map(index => ({
                  type: 'foundation' as const,
                  siteId,
                  item: fencePlank(3000, index),
              })),
              {
                  type: 'yard-hearth' as const,
                  siteId,
                  hearthUntilWorldMs,
                  item: site.stonePile.item,
              },
          ]
        : [];
    const restocks = new Map<string, number>();
    if (yard) restocks.set(deadwood.id, 3000);

    return {
        installation,
        restocks,
        workshop: { hearthUntilWorldMs: yard ? 0 : hearthUntilWorldMs },
        position: yard ? site.yardHearth.position : workshopHearth.position,
        target: yard ? { hearthSiteId: siteId } : {},
    };
};

test.each(cookingCases)(
    'two tabs see only the committed water on the last boiling step ($source, $outcome)',
    ({ outcome, source }) => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { playerId, locations } = oldWorld(path);
        const { itemId } = workshopWater.item;
        const tabletId = workshopCrate.tablet.itemId;
        const cell = { column: 0, row: 0 };
        const water = { kind: 'waterBottle', itemId, servings: 1 } as const;
        const rain = { ...water, revision: 1, isRainwater: true } as const;
        const clean = { ...water, revision: 2 };
        const hearthUntilWorldMs = startMs + workshopHearth.burnDurationMs;
        const fire = cookingFire(source, hearthUntilWorldMs);
        const seed = new SoloWorldStore(path);
        const isDying = outcome === 'death';
        const isFailure = outcome === 'SQLite failure';
        try {
            seed.saveCombat(
                isDying
                    ? { health: 1, cooldownTicks: 0, bleedingTicks: workshopHearth.boilTicks }
                    : seed.initialCombat,
                [...locations, ...fire.installation].map(location => {
                    if (location.item.itemId === itemId)
                        return { type: 'container', item: rain, playerId, cell };
                    if (location.item.itemId === tabletId)
                        return {
                            type: 'container',
                            item: location.item,
                            playerId,
                            cell: { column: 1, row: 0 },
                        };

                    return location;
                }),
                fire.position,
                undefined,
                undefined,
                undefined,
                {
                    worldTimeMs: startMs,
                    workshop: { ...seed.initialWorkshop, ...fire.workshop },
                    restocks: fire.restocks,
                },
            );
        } finally {
            seed.close();
        }

        if (isFailure) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_boil BEFORE UPDATE OF item_location ON solo_world WHEN instr(NEW.item_location,'isRainwater') = 0 BEGIN SELECT RAISE(ABORT, 'boiling failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, snapshot } = openRoom(store);
        try {
            const first = tab('first');
            const second = tab('second');
            const command = {
                type: 'boil-water',
                ...fire.target,
                inventoryVersion,
                protocolVersion,
                itemId,
                hearthUntilWorldMs,
                revision: 1,
                sequence: 1,
            };
            const boil = handlers.get(command.type);
            const bottle = (client: Client) =>
                snapshot(client).items.find(item => item.itemId === itemId);
            boil?.(first, { ...command, lifeRevision: 1, sequence: 2, itemId: 'stale' });
            boil?.(first, command);
            boil?.(second, command);
            for (let tick = 1; tick < workshopHearth.boilTicks; tick++) {
                step();
                vi.advanceTimersByTime(1);
            }
            expect(snapshot(second).cookingId).toBe(itemId);
            expect(bottle(first)).toEqual({ ...rain, cell });
            send.mockClear();
            boil?.(first, command);
            handlers.get('prepare-water')?.(second, {
                type: 'prepare-water',
                inventoryVersion,
                protocolVersion,
                itemId,
                tabletId,
                revision: 1,
            });
            step();
            expect(send).not.toHaveBeenCalled();
            expect(bottle(second)).toEqual({ ...rain, cell });
            vi.advanceTimersByTime(1);
            if (isFailure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'boiling failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(bottle(first)).toEqual({ ...rain, cell });
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(snapshot(first).cookingId).toBeUndefined();
                expect(bottle(first)).toEqual(isDying ? undefined : { ...clean, cell });
                expect(bottle(second)).toEqual(bottle(first));
            }

            store.close();
            store = new SoloWorldStore(path);
            const saved = store.initialItemLocations.filter(
                location => location.item.itemId === itemId,
            );
            expect(saved).toHaveLength(1);
            expect(saved[0]?.item).toEqual(outcome === 'success' ? clean : rain);
            expect(saved[0]?.type).toBe(isDying ? 'corpse' : 'container');
            const tablet = store.initialItemLocations.find(
                location => location.item.itemId === tabletId,
            );
            expect(tablet?.type).toBe(isDying ? 'corpse' : 'container');
            expect(store.initialWorkshop.hearthUntilWorldMs).toBe(fire.workshop.hearthUntilWorldMs);
            expect(store.initialItemLocations.filter(row => row.type === 'yard-hearth')).toEqual(
                fire.installation.filter(row => row.type === 'yard-hearth'),
            );
            if (!isFailure)
                expect(store.initialWorldTimeMs).toBe(startMs + workshopHearth.boilTicks * 3000);
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each(cookingCases)(
    'two cooks share one potato, serving and commit ($source, $outcome)',
    ({ outcome, source }) => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { playerId, locations } = oldWorld(path);
        const rowId = farmstead.rows[0].id;
        const bottle = {
            kind: 'waterBottle',
            itemId: workshopWater.item.itemId,
            servings: 1,
        } as const;
        const harvest = harvestPotato({
            rowId,
            playerId,
            revision: 0,
            readyAtWorldMs: 0,
            worldTimeMs: startMs,
            locations: locations.map(location =>
                location.item.itemId === bottle.itemId
                    ? { type: 'container', playerId, cell: { column: 0, row: 0 }, item: bottle }
                    : location,
            ),
        });
        const potato = harvest?.locations.at(-1)?.item;
        if (harvest === null || potato?.kind !== 'potato') throw new Error('Missing harvest');
        const { itemId } = potato;
        const { cookTicks } = workshopHearth;
        const hearthUntilWorldMs = startMs + workshopHearth.burnDurationMs;
        const fire = cookingFire(source, hearthUntilWorldMs);
        const isDying = outcome === 'death';
        const isFailure = outcome === 'SQLite failure';
        const seed = new SoloWorldStore(path);
        seed.saveCombat(
            isDying
                ? { health: 1, bleedingTicks: cookTicks, cooldownTicks: 0 }
                : seed.initialCombat,
            [...harvest.locations, ...fire.installation],
            fire.position,
            undefined,
            undefined,
            undefined,
            {
                worldTimeMs: startMs,
                workshop: { ...seed.initialWorkshop, ...fire.workshop },
                restocks: new Map([...fire.restocks, [rowId, harvest.readyAtWorldMs]]),
            },
        );
        seed.close();
        if (isFailure) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_stew BEFORE UPDATE OF item_location ON solo_world WHEN instr(NEW.item_location,'potato-stew') > 0 BEGIN SELECT RAISE(ABORT, 'stew failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, snapshot } = openRoom(store);
        try {
            const first = tab('first');
            const second = tab('second');
            const legacy = tab('legacy', { firewood: true, potato: true });
            const command = {
                type: 'cook-stew',
                ...fire.target,
                protocolVersion,
                inventoryVersion,
                sequence: 1,
                itemId,
                bottleId: bottle.itemId,
                revision: 0,
                hearthUntilWorldMs,
            };
            const cook = handlers.get(command.type);
            const food = (client: Client) =>
                snapshot(client).items.filter(
                    item => item.itemId === itemId || item.itemId === bottle.itemId,
                );
            cook?.(first, { ...command, lifeRevision: 1, sequence: 2, revision: 1 });
            cook?.(first, command);
            cook?.(second, command);
            for (let tick = 1; tick < cookTicks; tick++) {
                step();
                vi.advanceTimersByTime(1);
            }
            expect(snapshot(second).cookingId).toBe(itemId);
            expect(food(legacy)).toMatchObject([bottle, potato]);
            send.mockClear();
            cook?.(first, command);
            step();
            expect(send).not.toHaveBeenCalled();
            expect(food(second)).toMatchObject([bottle, potato]);
            vi.advanceTimersByTime(1);
            const empty = { ...bottle, servings: 0, revision: 1 };
            const meal = {
                kind: 'potato-stew',
                itemId,
                harvestedAtWorldMs: startMs + cookTicks * 3000,
            };
            if (isFailure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'stew failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(food(first)).toMatchObject([bottle, potato]);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(food(first)).toMatchObject(isDying ? [] : [empty, meal]);
                expect(food(second)).toEqual(food(first));
                expect(food(legacy)).toMatchObject(isDying ? [] : [empty]);
            }

            store.close();
            store = new SoloWorldStore(path);
            const saved = store.initialItemLocations.filter(
                ({ item }) => item.itemId === itemId || item.itemId === bottle.itemId,
            );
            expect(saved.map(location => location.item)).toEqual(
                outcome === 'success' ? [empty, meal] : [bottle, potato],
            );
            const type = isDying ? 'corpse' : 'container';
            expect(saved.map(location => location.type)).toEqual([type, type]);
            expect(store.initialWorkshop.hearthUntilWorldMs).toBe(fire.workshop.hearthUntilWorldMs);
            expect(store.initialItemLocations.filter(row => row.type === 'yard-hearth')).toEqual(
                fire.installation.filter(row => row.type === 'yard-hearth'),
            );
            expect(store.initialLootRestocks.get(rowId)).toBe(harvest.readyAtWorldMs);
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test('death, respawn and 24 hours of stopped host time lose the bundle but keep the world deadline', () => {
    const folder = directory();
    const path = join(folder, 'world.sqlite');
    const { playerId, result } = chopBundle(path);
    const corpse = {
        playerId,
        corpseId: 'body',
        position: deadwood.position,
        diedAtMs: 1000,
        expiresAtMs: 1000 + corpseSettings.lifetimeMs,
    };
    let store = new SoloWorldStore(path, () => 1000);
    try {
        const pickup = new LocalWorldPickup(result.locations);
        pickup.stageDeath(corpse);
        store.saveCombat(
            { health: 0, cooldownTicks: 0, bleedingTicks: 0 },
            pickup.stagedLocations(),
            deadwood.position,
            [corpse],
            undefined,
            undefined,
            {
                worldTimeMs: startMs,
                restocks: new Map([[deadwood.id, result.readyAtWorldMs]]),
            },
        );
        store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
        store.close();
        store = new SoloWorldStore(path, () => corpse.expiresAtMs - 1);
        const bundle = () =>
            store.initialItemLocations.find(({ item }) => item.kind === 'firewood');
        expect(bundle()).toMatchObject({ type: 'corpse', corpseId: 'body' });
        store.close();
        store = new SoloWorldStore(path, () => corpse.expiresAtMs);
        expect(bundle()?.type).toBe('expired');
        expect(store.initialCorpses).toEqual([]);
        expect(store.initialWorldTimeMs).toBe(startMs);
        expect(store.initialLootRestocks.get(deadwood.id)).toBe(result.readyAtWorldMs);
        store.close();
        const database = new DatabaseSync(path);
        database.exec("UPDATE solo_world SET loot_restocks='[]'");
        database.close();
        expect(() => new SoloWorldStore(path)).toThrow('invalid loot restock');
    } finally {
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each(['success', 'pickup failure', 'fill failure', 'death'])(
    'two tabs recover and fill only one spring bottle, published after SQLite commit (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const { locations } = oldWorld(path);
        const { itemId } = workshopWater.item;
        const isDying = outcome === 'death';
        const seed = new SoloWorldStore(path);
        const manifest = [...locations, ...chunkLootForKey('1,1').map(initialChunkLootLocation)];
        const lost = manifest.map(location => {
            const { item } = location;
            if (item.kind !== 'waterBottle') return location;

            return {
                type: 'expired',
                item: { kind: item.kind, itemId: item.itemId, revision: 3, servings: 1 },
            } as const;
        });
        seed.saveCombat(
            isDying ? { health: 1, bleedingTicks: 2, cooldownTicks: 0 } : seed.initialCombat,
            lost,
            forestSpring.position,
        );
        seed.close();

        const isPickupFailure = outcome === 'pickup failure';
        const isFillFailure = outcome === 'fill failure';
        if (isPickupFailure || isFillFailure) {
            const database = new DatabaseSync(path);
            const condition = isFillFailure
                ? "WHEN instr(NEW.item_location,'isRainwater') > 0"
                : '';
            database.exec(
                `CREATE TRIGGER reject_spring BEFORE UPDATE OF item_location ON solo_world ${condition} BEGIN SELECT RAISE(ABORT, 'spring failure'); END`,
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, onSaveError, send, tab, snapshot } = openRoom(store);
        try {
            const first = tab('first');
            const second = tab('second');
            const compete = (type: 'pickup-item' | 'collect-spring') => {
                send.mockClear();
                const command = { type, protocolVersion, inventoryVersion, itemId, revision: 4 };
                for (const client of [first, second]) handlers.get(type)?.(client, command);
                step();
                expect(send).not.toHaveBeenCalled();
            };
            const bottles = (client: Client) =>
                snapshot(client).items.filter(item => item.kind === 'waterBottle');
            const empty = { kind: 'waterBottle', itemId, servings: 0, revision: 4 };
            const filled = { ...empty, revision: 5, servings: 1, isRainwater: true };
            compete('pickup-item');
            expect(snapshot(second).groundItem).toMatchObject(empty);
            expect(bottles(first)).toEqual([]);
            vi.advanceTimersByTime(1);
            if (!isPickupFailure) {
                expect(snapshot(first).groundItem).toBeNull();
                expect(bottles(second)).toMatchObject([empty]);
                compete('collect-spring');
                expect(bottles(first)).toMatchObject([empty]);
                vi.advanceTimersByTime(1);
            }

            if (isPickupFailure || isFillFailure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'spring failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(bottles(second)).toMatchObject(isPickupFailure ? [] : [empty]);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(bottles(first)).toMatchObject(isDying ? [] : [filled]);
                expect(bottles(second)).toEqual(bottles(first));
            }

            store.close();
            store = new SoloWorldStore(path);
            const current = store.initialItemLocations.filter(
                ({ item, type }) => item.kind === 'waterBottle' && type !== 'expired',
            );
            if (isPickupFailure) {
                expect(current).toEqual([]);
                expect(springBottle(store.initialItemLocations)?.item).toMatchObject(empty);
            } else {
                const expected = isFillFailure ? empty : filled;
                expect(current).toMatchObject([
                    { type: isDying ? 'corpse' : 'container', item: expected },
                ]);
                expect(springBottle(store.initialItemLocations)).toBeNull();
            }

            if (isDying) {
                const deadline = store.initialCorpses[0]?.expiresAtMs;
                if (deadline === undefined) throw new Error('Missing corpse');
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                store.close();
                store = new SoloWorldStore(path, () => deadline - 1);
                expect(springBottle(store.initialItemLocations)).toBeNull();
                store.close();
                store = new SoloWorldStore(path, () => deadline);
                expect(store.initialWorldTimeMs).toBe(startMs + 6000);
                expect(springBottle(store.initialItemLocations)?.item).toMatchObject({
                    ...empty,
                    revision: 6,
                });
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

const fencePlank = (timeMs: number, index: number) => ({
    kind: 'plank' as const,
    itemId: `deadwood:restock:${String(timeMs)}:plank:${String(index)}`,
});

const repairStock = (seed: SoloWorldStore) => {
    const { playerId } = seed.initialWorld;
    const equipment = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const board = (index: number) => ({
        type: 'container' as const,
        item: fencePlank(startMs + 3000, index),
        cell: { column: 2 * (index - 1), row: 0 },
        playerId,
    });

    return { equipment, first: board(1), second: board(2) };
};

test.each(['success', 'SQLite failure', 'death'])(
    'competing repairs of a single wall share one durable change (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const siteId = baseSites[1].id;
        const deadline = startMs + deadwood.restockMs;
        const { equipment, first, second } = repairStock(seed);
        const item = fencePlank(deadline, 1);
        const wall = {
            type: 'wall' as const,
            siteId,
            sectionId: 'north-1',
            item: { ...item, durability: 2 },
        };
        const isDying = outcome === 'death';
        const failed = outcome === 'SQLite failure';
        seed.saveCombat(
            isDying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
            [
                ...equipment,
                first,
                second,
                { type: 'foundation', siteId, item: fencePlank(startMs, 1) },
                { type: 'foundation', siteId, item: fencePlank(startMs, 2) },
                { type: 'wall', siteId, sectionId: 'north-0', item: fencePlank(deadline, 2) },
                wall,
            ],
            { xMeters: -48, yMeters: 136 },
            undefined,
            undefined,
            undefined,
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, deadline]]) },
        );
        seed.close();
        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(`CREATE TRIGGER reject_repair BEFORE UPDATE OF item_location ON solo_world
                WHEN instr(NEW.item_location, '"consumed"') > 0
                BEGIN SELECT RAISE(ABORT, 'repair failure'); END`);
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, tab, send, snapshot, onSaveError } = openRoom(store);
        const noise = vi.spyOn(LocalWorldZombie.prototype, 'hearConstruction');
        const reload = () => {
            store.close();
            store = new SoloWorldStore(path);
        };
        try {
            const builder = tab('builder');
            const other = tab('other');
            const repair = (client: Client, itemId: string) =>
                handlers.get('repair-fence')?.(client, {
                    type: 'repair-fence',
                    inventoryVersion,
                    protocolVersion,
                    siteId,
                    itemId,
                    sectionId: wall.sectionId,
                    targetId: item.itemId,
                    durability: 2,
                });
            const pack = () =>
                snapshot(other)
                    .items.filter(row => row.kind === 'plank')
                    .map(row => row.itemId);
            repair(builder, first.item.itemId);
            repair(other, second.item.itemId);
            step();
            expect(send).not.toHaveBeenCalled();
            expect(pack()).toEqual([first.item.itemId, second.item.itemId]);
            repair(other, second.item.itemId);
            expect(noise).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'repair failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(pack()).toEqual([first.item.itemId, second.item.itemId]);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                const updates = send.mock.calls.filter(([type]) => type === 'movement-snapshot');
                expect(updates).toHaveLength(2);
                for (const [, update] of updates)
                    expect(update).toMatchObject({
                        baseWalls: { health: { 'north-0': 4, 'north-1': isDying ? 2 : 4 } },
                    });
                step();
                vi.advanceTimersByTime(1);
                expect(pack()).toEqual(isDying ? [] : [second.item.itemId]);
            }

            expect(noise).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 0);
            if (outcome === 'success')
                expect(noise).toHaveBeenCalledWith(expect.objectContaining({ id: wall.sectionId }));

            reload();
            expect(store.initialLootRestocks.get(deadwood.id)).toBe(deadline);
            const saved = () => store.initialItemLocations;
            if (isDying) {
                expect(saved()).toContainEqual(wall);
                for (const board of [first, second])
                    expect(saved()).toContainEqual({
                        type: 'corpse',
                        corpseId: store.initialCorpses[0]?.corpseId,
                        item: board.item,
                    });
                store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
                reload();
                expect(store.initialCorpses).toEqual([]);
                expect(saved()).toContainEqual(wall);
                return;
            }

            // The listener's first step toward the repair commits its position and the clock.
            const listener = store.initialZombiePositions.get('slow:-1,2:24,0');
            if (failed) expect(listener).toBeUndefined();
            else {
                expect(listener?.xMeters).toBeLessThan(-40);
                expect(listener?.yMeters).toBeGreaterThan(128);
            }

            expect(store.initialWorldTimeMs).toBe(failed ? startMs : startMs + 6000);
            expect(saved()).toContainEqual(second);
            expect(saved()).toContainEqual(failed ? wall : { ...wall, item: first.item });
            expect(saved()).toContainEqual(failed ? first : { type: 'consumed', item });
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each([
    { durability: 4, failure: false, rebuild: false },
    { durability: 4, failure: false, rebuild: true },
    { durability: 1, failure: false, rebuild: false },
    { durability: 1, failure: true, rebuild: false },
])(
    'the pending strike at $durability HP respects commit and gate replacement (failure: $failure, rebuild: $rebuild)',
    ({ durability, failure, rebuild }) => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const siteId = baseSites[0].id;
        const deadline = startMs + deadwood.restockMs;
        const { equipment, first, second } = repairStock(seed);
        const item = fencePlank(deadline, 1);
        const neighbour = {
            type: 'wall' as const,
            siteId,
            sectionId: 'south-0',
            item: { ...fencePlank(deadline, 2), durability: 2 },
        };
        const gate = {
            type: 'gate' as const,
            siteId,
            isOpen: true,
            revision: 1,
            item: { ...item, durability },
        };
        const player = { xMeters: -61, yMeters: 51 };
        seed.saveCombat(
            { health: 1, bleedingTicks: 22, cooldownTicks: 0 },
            [
                ...equipment,
                first,
                second,
                { type: 'foundation', siteId, item: fencePlank(startMs, 1) },
                { type: 'foundation', siteId, item: fencePlank(startMs, 2) },
                gate,
                neighbour,
            ],
            player,
            undefined,
            undefined,
            new Map([['slow-zombie-1', { xMeters: -61, yMeters: 52.65 }]]),
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, deadline]]) },
        );
        seed.close();
        if (failure) {
            const database = new DatabaseSync(path);
            database.exec(`CREATE TRIGGER reject_strike BEFORE UPDATE OF item_location ON solo_world
            WHEN instr(NEW.item_location, '"gate"') = 0 BEGIN SELECT RAISE(ABORT, 'strike failure'); END`);
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, tab, send, snapshot, onSaveError } = openRoom(store);
        const noise = vi.spyOn(LocalWorldZombie.prototype, 'hearConstruction');
        const movements = () =>
            send.mock.calls
                .filter(([type]) => type === 'movement-snapshot')
                .map(([, movement]) => movement);
        const advance = () => {
            step();
            vi.advanceTimersByTime(1);
        };
        const reload = () => {
            store.close();
            store = new SoloWorldStore(path);
        };
        try {
            const client = tab('walker');
            tab('other');
            advance();
            handlers.get('close-gate')?.(client, {
                type: 'close-gate',
                protocolVersion,
                inventoryVersion,
                siteId,
                itemId: item.itemId,
                revision: 1,
            });
            const dismantle = () =>
                handlers.get('dismantle-base')?.(client, {
                    type: 'dismantle-base',
                    inventoryVersion,
                    protocolVersion,
                    siteId,
                    sectionId: 'gate',
                    baseRevision: snapshot(client).baseRevision,
                });
            for (let tick = 0; tick < 18; tick++) advance();
            if (rebuild) dismantle();
            advance();

            if (rebuild) {
                expect(snapshot(client).items).toContainEqual(expect.objectContaining(item));
                handlers.get('build-gate')?.(client, {
                    type: 'build-gate',
                    protocolVersion,
                    inventoryVersion,
                    siteId,
                    itemId: item.itemId,
                    revision: 0,
                    baseRevision: snapshot(client).baseRevision,
                });
                advance();
                expect(movements().at(-1)).toMatchObject({
                    tick: 21,
                    baseWalls: { health: { gate: 4, 'south-0': 2 } },
                });
                return;
            }

            expect(movements().at(-1)).toMatchObject({
                tick: 20,
                baseWalls: { health: { gate: durability, 'south-0': 2 } },
            });

            // A hit also invalidates the displayed refund for an intact gate.
            if (durability === 4) dismantle();

            // A valid request for a nearly broken gate loses to the last strike on this tick.
            if (durability === 1)
                handlers.get('repair-fence')?.(client, {
                    type: 'repair-fence',
                    inventoryVersion,
                    protocolVersion,
                    siteId,
                    sectionId: 'gate',
                    gateRevision: 2,
                    targetId: item.itemId,
                    itemId: first.item.itemId,
                    durability,
                });

            send.mockClear();
            step();
            expect(send).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(noise).not.toHaveBeenCalled();
            if (failure) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'strike failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                reload();
                expect(store.initialItemLocations).toContainEqual({
                    ...gate,
                    isOpen: false,
                    revision: 2,
                });
                expect(store.initialWorldTimeMs).toBe(startMs + 20 * 3000);
                return;
            }

            const health = durability === 1 ? { 'south-0': 2 } : { 'south-0': 2, gate: 3 };
            const published = movements();
            expect(published).toHaveLength(2);
            for (const movement of published)
                expect(movement).toMatchObject({ tick: 21, baseWalls: { health } });
            const inventories = send.mock.calls.filter(([type]) => type === 'pickup-state');
            expect(inventories).toHaveLength(2);
            for (const [, pickup] of inventories) {
                if (!isPickupSnapshot(pickup)) throw new Error('Invalid inventory');
                expect(pickup.items).toContainEqual({ ...first.item, cell: first.cell });
            }

            advance();
            expect(onSaveError).not.toHaveBeenCalled();
            reload();
            expect(store.initialCombat.health).toBe(0);
            expect(store.initialCorpses).toHaveLength(1);
            store.saveRespawn(0, { xMeters: 0, yMeters: 0 });
            vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
            reload();
            expect(store.initialCorpses).toEqual([]);
            expect(store.initialWorldTimeMs).toBe(startMs + 22 * 3000);
            expect(store.initialLootRestocks.get(deadwood.id)).toBe(deadline);
            expect(store.initialItemLocations).toContainEqual(neighbour);
            const expected =
                durability === 1
                    ? { type: 'consumed', item }
                    : { ...gate, item: { ...item, durability: 3 }, isOpen: false, revision: 2 };
            expect(store.initialItemLocations).toContainEqual(expected);
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each([false, true])(
    'closing as the player steps out commits the new position and gate together (failure: %s)',
    failed => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const siteId = baseSites[0].id;
        const deadline = startMs + deadwood.restockMs;
        const plank = (timeMs: number, index: number) => ({
            kind: 'plank' as const,
            itemId: `deadwood:restock:${String(timeMs)}:plank:${String(index)}`,
        });
        const gate = {
            type: 'gate' as const,
            siteId,
            item: plank(deadline, 1),
            isOpen: true,
            revision: 1,
        };
        const position = { xMeters: -61, yMeters: 52.4 };
        seed.savePosition(position, startMs);
        seed.saveItemLocations(
            [
                ...seed.initialItemLocations,
                { type: 'foundation', siteId, item: plank(startMs, 1) },
                { type: 'foundation', siteId, item: plank(startMs, 2) },
                gate,
                { type: 'wall', siteId, sectionId: 'south-0', item: plank(deadline, 2) },
            ],
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, deadline]]) },
        );
        seed.close();

        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(
                "CREATE TRIGGER reject_close BEFORE UPDATE OF item_location ON solo_world BEGIN SELECT RAISE(ABORT, 'close failure'); END",
            );
            database.close();
        }

        let store = new SoloWorldStore(path);
        const { room, step, handlers, tab, send, onSaveError } = openRoom(store);
        try {
            const client = tab('walker');
            const command = {
                type: 'close-gate',
                protocolVersion,
                inventoryVersion,
                siteId,
                itemId: gate.item.itemId,
                revision: 1,
            };
            handlers.get('movement-input')?.(client, {
                type: 'movement-input',
                protocolVersion,
                sequence: 1,
                direction: { x: 0, y: 1 },
                isSneaking: false,
                isSprinting: false,
            });
            handlers.get('close-gate')?.(client, command);
            step();
            expect(send).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'close failure' }),
                );
                expect(send).not.toHaveBeenCalled();
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(send).toHaveBeenCalledWith(
                    'movement-snapshot',
                    expect.objectContaining({
                        baseWalls: {
                            siteId,
                            hasRoof: false,
                            hasBed: false,
                            potatoBed: null,
                            yard: { hearthUntilWorldMs: null, stones: 'pile' },
                            chest: null,
                            sectionIds: ['south-0'],
                            constructionNoiseRadiusMeters: 12,
                            health: { 'south-0': 4, gate: 4 },
                            gate: { itemId: command.itemId, isOpen: false, revision: 2 },
                        },
                    }),
                );
            }

            store.close();
            store = new SoloWorldStore(path);
            expect(store.initialItemLocations.find(row => row.type === 'gate')).toEqual(
                failed ? gate : { ...gate, isOpen: false, revision: 2 },
            );
            expect(store.initialWorld.position.yMeters).toBeCloseTo(failed ? 52.4 : 52.6);
            expect(store.initialWorldTimeMs).toBe(failed ? startMs : startMs + 3000);
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each(['success', 'SQLite failure', 'death', 'death after removal'])(
    'the last deck and its refund change together only after commit (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const siteId = baseSites[1].id;
        const { equipment, first, second } = repairStock(seed);
        const deadline = startMs + 3000;
        const deck = [first, second].map(({ item }) => ({
            type: 'foundation' as const,
            siteId,
            item,
        }));
        const isDying = outcome === 'death';
        const diesAfter = outcome === 'death after removal';
        const failed = outcome === 'SQLite failure';
        const bleeding = { health: 1, bleedingTicks: diesAfter ? 2 : 1, cooldownTicks: 0 };
        seed.saveCombat(
            isDying || diesAfter ? bleeding : seed.initialCombat,
            [...equipment, ...deck],
            { xMeters: -48, yMeters: 140 },
            undefined,
            undefined,
            undefined,
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, deadline]]) },
        );
        seed.close();

        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(`CREATE TRIGGER reject_removal BEFORE UPDATE OF item_location ON solo_world
                WHEN instr(NEW.item_location, '"foundation"') = 0
                BEGIN SELECT RAISE(ABORT, 'removal failure'); END`);
            database.close();
        }

        const store = new SoloWorldStore(path);
        const { room, step, handlers, tab, send, snapshot, onSaveError } = openRoom(store);
        try {
            const firstTab = tab('one');
            const secondTab = tab('two');
            const command = {
                type: 'dismantle-base',
                inventoryVersion,
                protocolVersion,
                siteId,
                sectionId: 'foundation',
                baseRevision: snapshot(firstTab).baseRevision,
            };
            const request = (client: Client) => handlers.get(command.type)?.(client, command);
            request(firstTab);
            request(secondTab);
            step();
            request(secondTab);
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(firstTab).foundationSiteId).toBe(siteId);
            expect(snapshot(secondTab).items.some(item => item.kind === 'plank')).toBe(false);
            vi.advanceTimersByTime(1);
            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'removal failure' }),
                );
                expect(send).not.toHaveBeenCalled();
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                const movements = send.mock.calls.filter(([name]) => name === 'movement-snapshot');
                expect(movements).toHaveLength(2);
                for (const [, value] of movements) {
                    if (isDying) expect(value).toHaveProperty('baseWalls.siteId', siteId);
                    else expect(value).not.toHaveProperty('baseWalls');
                }
                if (!isDying)
                    expect(snapshot(firstTab).items).toContainEqual({
                        ...first.item,
                        cell: first.cell,
                    });
                step();
                vi.advanceTimersByTime(1);
            }
            if (diesAfter) {
                store.close();
                const dead = new SoloWorldStore(path);
                const body = dead.initialCorpses[0];
                if (body === undefined) throw new Error('Missing corpse after removal');

                expect(dead.initialItemLocations).toContainEqual({
                    type: 'corpse',
                    corpseId: body.corpseId,
                    item: first.item,
                });
                dead.saveRespawn(0, { xMeters: 0, yMeters: 0 });
                dead.close();

                const expired = new SoloWorldStore(path, () => body.expiresAtMs);
                expired.close();
                expect(expired.initialCorpses).toEqual([]);
                expect(expired.initialWorldTimeMs).toBe(startMs + 6000);
                expect(expired.initialLootRestocks.get(deadwood.id)).toBe(deadline);
                expect(
                    expired.initialItemLocations.filter(row => row.item.kind === 'plank'),
                ).toEqual([
                    { type: 'expired', item: first.item },
                    { type: 'consumed', item: second.item },
                ]);
                return;
            }

            const result = snapshot(secondTab);
            const keptDeck = failed || isDying;
            expect(result.foundationSiteId).toBe(keptDeck ? siteId : null);
            expect(result.items.filter(item => item.kind === 'plank')).toEqual(
                keptDeck ? [] : [{ ...first.item, cell: first.cell }],
            );
            store.close();
            const saved = new SoloWorldStore(path);
            saved.close();
            expect(saved.initialLootRestocks.get(deadwood.id)).toBe(deadline);
            expect(saved.initialWorldTimeMs).toBe(failed ? startMs : startMs + 3000);
            expect(saved.initialItemLocations.filter(row => row.item.kind === 'plank')).toEqual(
                keptDeck ? deck : [first, { type: 'consumed', item: second.item }],
            );
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

const houseFrame = (site: (typeof baseSites)[number], isOpen: boolean) => {
    const siteId = site.id;
    const deck = [1, 2].map(index => ({
        type: 'foundation' as const,
        siteId,
        item: fencePlank(startMs, index),
    }));
    const supports = site.sections.map((section, index) => {
        const item = fencePlank((Math.floor(index / 2) + 1) * 3000, (index % 2) + 1);
        return section.isEntrance
            ? { type: 'gate' as const, siteId, item, revision: 1, isOpen }
            : { type: 'wall' as const, siteId, item, sectionId: section.id };
    });

    return [...deck, ...supports];
};

const coveredHouse = (site: (typeof baseSites)[number]) => [
    ...houseFrame(site, true),
    ...[1, 2].map(index => ({
        type: 'roof' as const,
        siteId: site.id,
        item: fencePlank(18000, index),
    })),
];

test('a gate breach freezes the roof collector in the same save until the replacement goes up', () => {
    vi.useFakeTimers();
    const folder = directory();
    const path = join(folder, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const site = baseSites[0];
    const siteId = site.id;
    const { equipment, first, second } = repairStock(seed);
    const frame = coveredHouse(site).map(row =>
        row.type === 'gate' ? { ...row, item: { ...row.item, durability: 1 } } : row,
    );
    const gate = frame.find(row => row.type === 'gate');
    if (!gate) throw new Error('Missing gate');

    const hour = 3_600_000;
    const worldTimeMs = 5 * hour;
    const gutter = {
        type: 'roof-gutter',
        siteId,
        item: { kind: 'gutter', itemId: 'station-gutter:1' },
        collector: { stockMs: 0, worldTimeMs: 4 * hour },
    } as const;
    seed.saveCombat(
        seed.initialCombat,
        [...equipment, ...frame, first, second, gutter],
        { xMeters: -61, yMeters: 50.55 },
        undefined,
        undefined,
        new Map([['slow-zombie-1', { xMeters: -61, yMeters: 52.65 }]]),
        { worldTimeMs, restocks: new Map([[deadwood.id, startMs + 3000]]) },
    );
    seed.close();
    const store = new SoloWorldStore(path);
    const { room, step, handlers, tab, snapshot, onSaveError } = openRoom(store);
    const advance = (ticks: number) => {
        for (let tick = 0; tick < ticks; tick++) {
            step();
            vi.advanceTimersByTime(1);
        }
    };
    const savedWalls = () => {
        // The live store keeps an exclusive lock. Snapshot only between committed steps.
        const copy = join(folder, 'checkpoint.sqlite');
        copyFileSync(path, copy);
        const saved = new SoloWorldStore(copy);
        saved.close();

        return installedWalls(saved.initialItemLocations);
    };

    try {
        const client = tab('builder');
        const base = { siteId, protocolVersion, inventoryVersion };
        advance(1);
        handlers.get('close-gate')?.(client, {
            ...base,
            type: 'close-gate',
            itemId: gate.item.itemId,
            revision: 1,
        });
        advance(20);
        const broken = savedWalls();
        expect(broken?.gate).toBeNull();
        expect(broken?.roofRain).toEqual({
            stockMs: hour + 21 * 3000,
            worldTimeMs: worldTimeMs + 21 * 3000,
        });
        advance(24);
        handlers.get('build-gate')?.(client, {
            ...base,
            type: 'build-gate',
            itemId: first.item.itemId,
            revision: 0,
            baseRevision: snapshot(client).baseRevision,
        });
        advance(1);
        expect(onSaveError).not.toHaveBeenCalled();
        const restored = savedWalls();
        expect(restored?.gate?.itemId).toBe(first.item.itemId);
        expect(restored?.roofRain).toEqual({
            stockMs: hour + 21 * 3000,
            worldTimeMs: worldTimeMs + 46 * 3000,
        });
    } finally {
        room.onDispose();
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each([
    { kind: 'install', outcome: 'success' },
    { kind: 'draw', outcome: 'success' },
    { kind: 'detach', outcome: 'success' },
    { kind: 'install', outcome: 'failure' },
    { kind: 'draw', outcome: 'failure' },
    { kind: 'detach', outcome: 'failure' },
    { kind: 'install', outcome: 'death' },
    { kind: 'install', outcome: 'death after' },
])('roof rain $kind commits once across tabs ($outcome)', ({ kind, outcome }) => {
    vi.useFakeTimers();
    const folder = directory();
    const path = join(folder, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const site = baseSites[1];
    const siteId = site.id;
    const hour = 3_600_000;
    const worldTimeMs = 8 * hour;
    const item = { kind: 'gutter', itemId: 'station-gutter:1' } as const;
    const collector = { stockMs: kind === 'draw' ? 2 * hour : 0, worldTimeMs };
    const gutter: ItemLocation =
        kind === 'install'
            ? { type: 'container', playerId, item, cell: { column: 0, row: 0 } }
            : { type: 'roof-gutter', siteId, item, collector };
    const bottle = chunkLootForKey('-1,0').map(row =>
        row.itemId === workshopWater.item.itemId
            ? {
                  type: 'container' as const,
                  playerId,
                  cell: { column: 3, row: 0 },
                  item: {
                      kind: 'waterBottle' as const,
                      itemId: row.itemId,
                      servings: 0 as const,
                      revision: 1,
                  },
              }
            : initialChunkLootLocation(row),
    );
    const initial = [...repairStock(seed).equipment, ...coveredHouse(site), gutter, ...bottle];
    const dies = outcome === 'death' || outcome === 'death after';
    const bleeding = { health: 1, bleedingTicks: outcome === 'death' ? 1 : 2, cooldownTicks: 0 };
    seed.saveCombat(
        dies ? bleeding : seed.initialCombat,
        initial,
        site.roofRain.position,
        undefined,
        undefined,
        undefined,
        { worldTimeMs, restocks: new Map([[deadwood.id, startMs]]) },
    );
    seed.close();
    if (outcome === 'failure') {
        const db = new DatabaseSync(path);
        db.exec(
            "CREATE TRIGGER reject_rain BEFORE UPDATE OF item_location ON solo_world BEGIN SELECT RAISE(ABORT, 'rain failure'); END",
        );
        db.close();
    }

    const store = new SoloWorldStore(path);
    const { room, step, handlers, tab, snapshot, send, onSaveError } = openRoom(store);
    try {
        const first = tab('first');
        const second = tab('second');
        const before = snapshot(first);
        const request = handlers.get('roof-rain');
        const action = {
            kind,
            itemId: kind === 'draw' ? workshopWater.item.itemId : item.itemId,
            revision: 1,
            drainRemainder: false,
        };
        const command = {
            type: 'roof-rain',
            protocolVersion,
            inventoryVersion,
            action,
            siteId,
            baseRevision: before.baseRevision,
        };
        request?.(first, command);
        request?.(second, command);
        step();
        expect(send).not.toHaveBeenCalled();
        expect(snapshot(first).items).toEqual(before.items);
        vi.advanceTimersByTime(1);
        if (outcome === 'failure') {
            expect(onSaveError).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'rain failure' }),
            );
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(second).items).toEqual(before.items);
        } else {
            expect(onSaveError).not.toHaveBeenCalled();
            const after = snapshot(second);
            expect(snapshot(first).items).toEqual(after.items);
            if (outcome === 'success') {
                expect(after.baseRevision).toBe(worldTimeMs + 3000);
                const opposite =
                    kind === 'install'
                        ? { kind: 'detach', drainRemainder: false }
                        : { kind: 'install', itemId: item.itemId };
                request?.(first, command);
                request?.(second, { ...command, action: opposite });
            }
            step();
            vi.advanceTimersByTime(1);
            expect(snapshot(first).baseRevision).toBe(after.baseRevision);
        }

        store.close();
        const restored = new SoloWorldStore(path);
        const body = restored.initialCorpses[0];
        if (body) restored.saveRespawn(0, { xMeters: 0, yMeters: 0 });
        restored.close();
        const rows = restored.initialItemLocations;
        expect(stationGutterId(rows)).toBeNull();
        if (outcome === 'failure') {
            expect(rows).toEqual(initial);
            expect(restored.initialWorldTimeMs).toBe(worldTimeMs);
            return;
        }

        if (dies) {
            if (!body) throw new Error('Missing body');

            const expired = new SoloWorldStore(path, () => body.expiresAtMs);
            expired.close();
            expect(expired.initialCorpses).toEqual([]);
            expect(expired.initialWorldTimeMs).toBe(restored.initialWorldTimeMs);
            expect(stationGutterId(expired.initialItemLocations)).toBe(
                outcome === 'death' ? 'station-gutter:2' : null,
            );
        }

        const expected = kind === 'detach' ? 'container' : 'roof-gutter';
        expect(rows.filter(row => row.item.kind === 'gutter')).toMatchObject([
            { type: outcome === 'death' ? 'corpse' : expected, item },
        ]);
        if (kind === 'draw') {
            expect(installedWalls(rows)?.roofRain?.stockMs).toBe(hour);
            expect(
                rows.find(row => row.item.itemId === workshopWater.item.itemId)?.item,
            ).toMatchObject({ servings: 1, revision: 2, isRainwater: true });
        }
    } finally {
        room.onDispose();
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each(['success', 'SQLite failure', 'death', 'death after assembly'])(
    'two tabs build a roof only after combat and publish both boards together (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const site = baseSites[1];
        const siteId = site.id;
        const { equipment, first, second } = repairStock(seed);
        const frame = houseFrame(site, true);
        const isDying = outcome === 'death';
        const diesAfter = outcome === 'death after assembly';
        const failed = outcome === 'SQLite failure';
        const bleeding = { health: 1, bleedingTicks: diesAfter ? 2 : 1, cooldownTicks: 0 };
        const start = 4 * 3_600_000;
        const position = { xMeters: -48, yMeters: 138 };
        const deadline = startMs + 3000;
        seed.saveCombat(
            isDying || diesAfter ? bleeding : seed.initialCombat,
            [...equipment, ...frame, first, second],
            position,
            undefined,
            undefined,
            undefined,
            {
                worldTimeMs: start,
                restocks: new Map([[deadwood.id, deadline]]),
                needs: { ...seed.initialNeeds, wetnessMs: 12000 },
            },
        );
        seed.close();
        if (failed) {
            const database = new DatabaseSync(path);
            database.exec(`CREATE TRIGGER reject_roof BEFORE UPDATE OF item_location ON solo_world
                WHEN instr(NEW.item_location, '"roof"') > 0
                BEGIN SELECT RAISE(ABORT, 'roof failure'); END`);
            database.close();
        }

        const store = new SoloWorldStore(path);
        const { room, step, handlers, tab, snapshot, onSaveError, send } = openRoom(store);
        try {
            const builder = tab('builder');
            const other = tab('other');
            const plankIds = [first.item.itemId, second.item.itemId];
            const pack = () => snapshot(builder).items.filter(item => item.kind === 'plank');
            const build = (client: Client, baseRevision: number) =>
                handlers.get('build-roof')?.(client, {
                    type: 'build-roof',
                    siteId,
                    plankIds,
                    baseRevision,
                    inventoryVersion,
                    protocolVersion,
                });
            if (outcome === 'success') {
                build(builder, start - 3000);
                step();
                vi.advanceTimersByTime(1);
                expect(pack()).toHaveLength(2);
                expect(snapshot(builder).baseRevision).toBe(start);
                send.mockClear();
            }

            build(builder, start);
            build(other, start);
            step();
            build(other, start);
            expect(send).not.toHaveBeenCalled();
            expect(pack()).toHaveLength(2);
            vi.advanceTimersByTime(1);
            if (failed) {
                expect(onSaveError).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'roof failure' }),
                );
                expect(send).not.toHaveBeenCalled();
                expect(pack()).toHaveLength(2);
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(pack()).toEqual([]);
                const updates = send.mock.calls.filter(([name]) => name === 'movement-snapshot');
                expect(updates).toHaveLength(2);
                for (const [, update] of updates)
                    expect(update).toHaveProperty('baseWalls.hasRoof', !isDying);
                const revision = snapshot(builder).baseRevision;
                step();
                vi.advanceTimersByTime(1);
                expect(snapshot(other).baseRevision).toBe(revision);
                if (outcome === 'success') {
                    expect(revision).toBe(start + 6000);
                    expect(
                        send.mock.calls.filter(([name]) => name === 'health-state').at(-1)?.[1],
                    ).toHaveProperty('needs.wetnessMs', 12000);
                }
            }

            store.close();
            const saved = new SoloWorldStore(path);
            const materials = saved.initialItemLocations.filter(row =>
                plankIds.includes(row.item.itemId),
            );
            const body = saved.initialCorpses[0];
            if (body !== undefined) saved.saveRespawn(0, { xMeters: 0, yMeters: 0 });
            saved.close();
            expect(saved.initialWorld.position).toEqual(position);
            expect(saved.initialLootRestocks.get(deadwood.id)).toBe(deadline);
            if (failed) {
                expect(materials).toEqual([first, second]);
                expect(saved.initialWorldTimeMs).toBe(start);
                return;
            }

            const expected = isDying ? 'corpse' : 'roof';
            expect(materials.map(row => row.type)).toEqual([expected, expected]);
            if (!isDying && !diesAfter) return;
            if (body === undefined) throw new Error('Missing body');

            const expired = new SoloWorldStore(path, () => body.expiresAtMs);
            expired.close();
            expect(expired.initialWorldTimeMs).toBe(saved.initialWorldTimeMs);
            expect(expired.initialCorpses).toEqual([]);
            const retained = expired.initialItemLocations.filter(row =>
                plankIds.includes(row.item.itemId),
            );
            expect(retained.map(row => row.type)).toEqual(
                isDying ? ['expired', 'expired'] : ['roof', 'roof'],
            );
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test('reject old gate actions and stale dismantling even when the exact board is reinstalled', () => {
    vi.useFakeTimers();
    const folder = directory();
    const path = join(folder, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const siteId = baseSites[0].id;
    const { equipment, first, second } = repairStock(seed);
    const deck = [1, 2].map(index => ({
        type: 'foundation' as const,
        siteId,
        item: fencePlank(startMs, index),
    }));
    seed.saveCombat(
        seed.initialCombat,
        [...equipment, ...deck, first, second],
        { xMeters: -61, yMeters: 53 },
        undefined,
        undefined,
        undefined,
        { worldTimeMs: startMs, restocks: new Map([[deadwood.id, startMs + 3000]]) },
    );
    seed.close();
    const store = new SoloWorldStore(path);
    const { room, step, handlers, tab, snapshot, onSaveError } = openRoom(store);
    const noise = vi.spyOn(LocalWorldZombie.prototype, 'hearConstruction');
    try {
        const builder = tab('builder');
        const legacy = tab('legacy', {});
        const revision = () => snapshot(builder).baseRevision;
        expect(snapshot(legacy).baseRevision).toBeUndefined();
        expect(isPickupSnapshot({ ...snapshot(builder), baseRevision: -1 })).toBe(false);
        expect(isPickupSnapshot({ ...snapshot(legacy), baseRevision: 0 })).toBe(false);

        const command = (type: string, baseRevision: number | undefined, client = builder) => {
            handlers.get(type)?.(client, {
                type,
                inventoryVersion,
                protocolVersion,
                siteId,
                baseRevision,
                ...(type === 'dismantle-base'
                    ? { sectionId: 'gate' }
                    : { itemId: first.item.itemId, revision: 0 }),
            });
            step();
            vi.advanceTimersByTime(1);
        };
        const before = revision();
        command('build-gate', before);
        const installed = revision();
        command('build-gate', before);
        expect(installed).not.toBe(before);
        command('dismantle-base', installed, legacy);
        expect(revision()).toBe(installed);
        command('dismantle-base', installed);
        const removed = revision();
        expect(removed).not.toBe(installed);
        command('build-gate', before);
        command('discard-plank', before);
        expect(noise).toHaveBeenCalledTimes(1);
        expect(snapshot(builder).items.filter(item => item.kind === 'plank')).toHaveLength(2);
        command('build-gate', removed);
        const rebuilt = revision();
        expect(rebuilt).not.toBe(removed);
        command('open-gate', installed);
        command('dismantle-base', installed);
        expect(noise).toHaveBeenCalledTimes(2);
        expect(revision()).toBe(rebuilt);
        expect(snapshot(builder).items.filter(item => item.kind === 'plank')).toHaveLength(1);
        expect(onSaveError).not.toHaveBeenCalled();
    } finally {
        room.onDispose();
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each(['success', 'build failure', 'deposit failure', 'pickup failure', 'death'])(
    'the eastern chest and its contents commit once across two tabs (%s)',
    outcome => {
        vi.useFakeTimers();
        const folder = directory();
        const path = join(folder, 'world.sqlite');
        const seed = new SoloWorldStore(path);
        const site = baseSites[1];
        const siteId = site.id;
        const { playerId } = seed.initialWorld;
        const { equipment, first, second } = repairStock(seed);
        const deadline = startMs + 3000;
        const knife = { kind: 'knife', itemId: playerId + ':knife' };
        const stored = { type: 'storage', storageId: supplyChest.id, item: knife };
        const deck = [1, 2].map(index => ({
            type: 'foundation' as const,
            siteId,
            item: fencePlank(startMs, index),
        }));
        const position = site.chestSlots[1].position;
        seed.saveCombat(
            outcome === 'death'
                ? { health: 1, bleedingTicks: 3, cooldownTicks: 0 }
                : seed.initialCombat,
            [...equipment, ...deck, first, second],
            position,
            undefined,
            undefined,
            undefined,
            { worldTimeMs: startMs, restocks: new Map([[deadwood.id, deadline]]) },
        );
        seed.close();

        const failureTick =
            ['build failure', 'deposit failure', 'pickup failure'].indexOf(outcome) + 1;
        if (failureTick > 0) {
            const database = new DatabaseSync(path);
            database.exec(`CREATE TRIGGER reject_chest BEFORE UPDATE OF item_location ON solo_world
                WHEN NEW.world_time_ms = ${String(startMs + failureTick * 3000)}
                BEGIN SELECT RAISE(ABORT, 'chest failure'); END`);
            database.close();
        }

        const store = new SoloWorldStore(path);
        const { room, step, handlers, tab, snapshot, onSaveError, send } = openRoom(store);
        const reopen = () => {
            store.close();
            const saved = new SoloWorldStore(path);
            if (outcome === 'death') saved.saveRespawn(0, { xMeters: 0, yMeters: 0 });
            saved.close();

            return saved;
        };
        try {
            const builder = tab('builder');
            const other = tab('other');
            const legacy = tab('legacy', { planks: true });
            const request = (client: Client, type: string, fields: object) =>
                handlers.get(type)?.(client, {
                    type,
                    inventoryVersion,
                    protocolVersion,
                    siteId,
                    slot: 'east',
                    ...fields,
                });
            const command = (type: string, fields: object, failure: string) => {
                const before = snapshot(builder);
                const input = { ...fields, baseRevision: before.baseRevision };
                const failed = outcome === failure;
                send.mockClear();
                request(builder, type, input);
                request(other, type, input);
                step();
                expect(send).not.toHaveBeenCalled();
                expect(snapshot(other).storage).toEqual(before.storage);
                expect(snapshot(other).items).toEqual(before.items);
                vi.advanceTimersByTime(1);
                const after = snapshot(other);
                if (failed) {
                    expect(onSaveError).toHaveBeenCalledWith(
                        expect.objectContaining({ message: 'chest failure' }),
                    );
                    expect(send).not.toHaveBeenCalled();
                    expect(after.items).toEqual(before.items);
                    expect(after.storage).toEqual(before.storage);
                } else {
                    expect(onSaveError).not.toHaveBeenCalled();
                    expect(snapshot(builder).storage).toEqual(after.storage);
                    expect(snapshot(legacy).storage).toBeUndefined();
                }
                return after;
            };
            const plankIds = [first.item.itemId, second.item.itemId];
            const built = command('build-chest', { plankIds }, 'build failure');
            if (outcome === 'build failure') {
                const saved = reopen();
                expect(saved.initialWorldTimeMs).toBe(startMs);
                expect(saved.initialItemLocations).toContainEqual(first);
                expect(saved.initialItemLocations).toContainEqual(second);
                return;
            }

            expect(built.baseRevision).toBe(startMs + 3000);
            expect(built.storage).toEqual({ storageId: supplyChest.id, position, items: [] });
            expect(built.items.filter(item => item.kind === 'plank')).toHaveLength(0);
            const target = { itemId: knife.itemId };
            const deposit = command('store-in-chest', target, 'deposit failure');
            if (outcome === 'deposit failure') {
                const saved = reopen();
                expect(saved.initialWorldTimeMs).toBe(built.baseRevision);
                expect(
                    saved.initialItemLocations.find(row => row.item.itemId === knife.itemId)?.type,
                ).toBe('container');
                return;
            }
            expect(deposit.storage?.items).toEqual([knife]);
            expect(deposit.baseRevision).toBe(startMs + 6000);

            const taken = command('take-from-chest', target, 'pickup failure');
            if (outcome === 'success') {
                expect(taken.baseRevision).toBe(startMs + 9000);
                expect(taken.storage?.items).toEqual([]);
                expect(taken.items).toContainEqual(expect.objectContaining(knife));
                // The same knife is back in the same backpack. The first deposit must stay stale.
                request(other, 'store-in-chest', { ...target, baseRevision: built.baseRevision });
                request(builder, 'dismantle-base', {
                    sectionId: 'chest',
                    baseRevision: built.baseRevision,
                });
                request(legacy, 'dismantle-base', {
                    sectionId: 'chest',
                    baseRevision: taken.baseRevision,
                });
                step();
                vi.advanceTimersByTime(1);
                expect(snapshot(builder).storage?.items).toEqual([]);
                expect(snapshot(other).baseRevision).toBe(taken.baseRevision);
                request(builder, 'store-in-chest', { ...target, baseRevision: taken.baseRevision });
                step();
                vi.advanceTimersByTime(1);
                request(other, 'take-from-chest', {
                    ...target,
                    baseRevision: deposit.baseRevision,
                });
                request(legacy, 'pickup-item', target);
                step();
                vi.advanceTimersByTime(1);
                expect(snapshot(other).storage?.items).toEqual([knife]);
            }

            const saved = reopen();
            if (outcome === 'pickup failure')
                expect(saved.initialWorldTimeMs).toBe(deposit.baseRevision);
            expect(saved.initialItemLocations).toContainEqual(stored);
            expect(saved.initialWorld.position).toEqual(position);
            expect(saved.initialLootRestocks.get(deadwood.id)).toBe(deadline);
            expect(
                saved.initialItemLocations.filter(row => row.type === 'chest').map(row => row.item),
            ).toEqual([first.item, second.item]);
            if (outcome === 'death') {
                const body = saved.initialCorpses[0];
                if (body === undefined) throw new Error('Missing body');
                expect(saved.initialItemLocations).toContainEqual({
                    type: 'corpse',
                    corpseId: body.corpseId,
                    item: { kind: 'axe', itemId: playerId + ':axe' },
                });
                const expired = new SoloWorldStore(path, () => body.expiresAtMs);
                expired.close();
                expect(expired.initialCorpses).toEqual([]);
                expect(expired.initialItemLocations).toContainEqual(stored);
                expect(expired.initialWorldTimeMs).toBe(startMs + 9000);
                return;
            }
        } finally {
            room.onDispose();
            store.close();
            rmSync(folder, { recursive: true, force: true });
        }
    },
);

test.each([
    'success',
    'build failure',
    'sleep failure',
    'refund failure',
    'death during construction',
    'death in bed',
])('base bed, two tabs and durable fatigue (%s)', outcome => {
    vi.useFakeTimers();
    const folder = directory();
    const path = join(folder, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const site = baseSites[1];
    const siteId = site.id;
    const { equipment, first, second } = repairStock(seed);
    const roof = [1, 2].map(index => ({
        type: 'roof' as const,
        siteId,
        item: fencePlank(18000, index),
    }));
    const death = outcome.startsWith('death');
    const diesAtBuild = outcome === 'death during construction';
    const bleeding = { health: 1, bleedingTicks: diesAtBuild ? 1 : 3, cooldownTicks: 0 };
    const start = 15 * 3_600_000;
    const fatigueMs = restSettings.sleepThresholdMs;
    const deadline = startMs + 3000;
    seed.saveCombat(
        death ? bleeding : seed.initialCombat,
        [...equipment, ...houseFrame(site, false), ...roof, first, second],
        site.bedPosition,
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs: start,
            restocks: new Map([[deadwood.id, deadline]]),
            needs: { ...seed.initialNeeds, fatigueMs },
        },
    );
    seed.close();

    const ticks = restSettings.sleepDurationWorldMs / 3000;
    const failureTicks = new Map([
        ['build failure', 1],
        ['sleep failure', 2 + ticks],
        ['refund failure', 3 + ticks],
    ]);
    const failureTick = failureTicks.get(outcome);
    if (failureTick !== undefined) {
        const db = new DatabaseSync(path);
        db.exec(`CREATE TRIGGER reject_bed BEFORE UPDATE ON solo_world
            WHEN NEW.world_time_ms = ${String(start + failureTick * 3000)}
            BEGIN SELECT RAISE(ABORT, 'bed failure'); END`);
        db.close();
    }

    const store = new SoloWorldStore(path);
    const { room, step, handlers, tab, snapshot, onSaveError, send } = openRoom(store);
    try {
        const player = tab('player');
        const other = tab('other');
        const plankIds = [first.item.itemId, second.item.itemId];
        const pack = () => snapshot(other).items.filter(item => item.kind === 'plank');
        const currentHealth = () => send.mock.calls.find(([type]) => type === 'health-state')?.[1];
        const command = (client: Client, type: string, fields: object) =>
            handlers.get(type)?.(client, { type, inventoryVersion, protocolVersion, ...fields });
        const advance = () => {
            send.mockClear();
            step();
            vi.advanceTimersByTime(1);
        };
        const build = { siteId, baseRevision: start, plankIds };
        command(player, 'build-bed', build);
        command(other, 'build-bed', build);
        step();
        expect(send).not.toHaveBeenCalled();
        expect(pack()).toHaveLength(2);
        vi.advanceTimersByTime(1);
        if (!diesAtBuild && outcome !== 'build failure') {
            const base = { siteId, baseRevision: start + 3000 };
            const remove = { ...base, sectionId: 'bed' };
            expect(pack()).toHaveLength(0);
            expect(snapshot(player).baseRevision).toBe(base.baseRevision);
            command(other, 'build-bed', build);
            command(player, 'sleep', { sequence: 1, base });
            advance();
            expect(currentHealth()).toHaveProperty('rest.state', 'resting');
            command(other, 'dismantle-base', { ...remove, isBedOccupied: false });
            advance();
            expect(pack()).toHaveLength(0);
            expect(snapshot(player).baseRevision).toBe(base.baseRevision);
            if (death) {
                expect(currentHealth()).toHaveProperty('rest.reason', 'damage');
            } else {
                for (let tick = 2; tick < ticks; tick++) advance();
                expect(currentHealth()).toHaveProperty('rest.state', 'resting');
                command(other, 'dismantle-base', remove);
                send.mockClear();
                step();
                expect(send).not.toHaveBeenCalled();
                vi.advanceTimersByTime(1);
                if (outcome !== 'sleep failure') {
                    expect(currentHealth()).toHaveProperty('rest.state', 'completed');
                    expect(currentHealth()).toHaveProperty(
                        'needs.fatigueMs',
                        restSettings.awakeFatigueMs,
                    );
                    expect(pack()).toHaveLength(0);
                    command(player, 'dismantle-base', { ...remove, baseRevision: start });
                    command(other, 'dismantle-base', remove);
                    advance();
                    expect(pack()).toHaveLength(outcome === 'success' ? 1 : 0);
                }
            }
        }

        if (failureTick === undefined) expect(onSaveError).not.toHaveBeenCalled();
        else {
            expect(onSaveError).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'bed failure' }),
            );
            expect(send).not.toHaveBeenCalled();
        }

        store.close();
        const saved = new SoloWorldStore(path);
        const body = saved.initialCorpses[0];
        if (body !== undefined) saved.saveRespawn(0, { xMeters: 0, yMeters: 0 });
        saved.close();
        const boardLocations = (world: SoloWorldStore) =>
            world.initialItemLocations
                .filter(row => plankIds.includes(row.item.itemId))
                .map(row => row.type);
        expect(saved.initialLootRestocks.get(deadwood.id)).toBe(deadline);
        if (outcome === 'build failure') {
            expect(saved.initialWorldTimeMs).toBe(start);
            expect(boardLocations(saved)).toEqual(['container', 'container']);
        } else if (death) {
            if (body === undefined) throw new Error('Missing body');
            const expired = new SoloWorldStore(path, () => body.expiresAtMs);
            expired.close();
            expect(expired.initialCorpses).toEqual([]);
            expect(expired.initialWorldTimeMs).toBe(saved.initialWorldTimeMs);
            expect(boardLocations(expired)).toEqual(
                diesAtBuild ? ['expired', 'expired'] : ['bed', 'bed'],
            );
        } else {
            expect(boardLocations(saved)).toEqual(
                outcome === 'success' ? ['container', 'consumed'] : ['bed', 'bed'],
            );
            if (outcome === 'sleep failure')
                expect(saved.initialNeeds.fatigueMs).toBeGreaterThanOrEqual(fatigueMs);
            else
                expect(saved.initialNeeds.fatigueMs).toBe(
                    restSettings.awakeFatigueMs + (outcome === 'success' ? 3000 : 0),
                );
        }
    } finally {
        room.onDispose();
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each(
    ['gather-stones', 'build-hearth', 'light-yard-hearth', 'dismantle-base'].flatMap(type =>
        ['success', 'SQLite failure', 'death'].map(outcome => ({ type, outcome })),
    ),
)('yard $type has one durable outcome for two tabs ($outcome)', ({ type, outcome }) => {
    vi.useFakeTimers();
    const folder = directory();
    const path = join(folder, 'yard.sqlite');
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const { equipment } = repairStock(seed);
    const { id: siteId, stonePile, yardHearth } = baseSites[0];
    const installed = {
        type: 'yard-hearth' as const,
        siteId,
        item: stonePile.item,
        hearthUntilWorldMs: 0,
    };
    const stones = {
        type: 'container' as const,
        playerId,
        cell: { column: 2, row: 0 },
        item: stonePile.item,
    };
    const item = { kind: 'firewood' as const, itemId: 'deadwood:restock:6000' };
    const fuel = { type: 'container' as const, playerId, cell: { column: 0, row: 0 }, item };
    const deck = [1, 2].map(index => ({
        type: 'foundation' as const,
        siteId,
        item: fencePlank(3000, index),
    }));
    const gathering = type === 'gather-stones';
    const building = type === 'build-hearth';
    const lighting = type === 'light-yard-hearth';
    const dying = outcome === 'death';
    const failed = outcome === 'SQLite failure';
    const workshopDeadline = startMs + 60000;
    const initial = [...equipment, ...deck, fuel];
    if (building) initial.push(stones);
    else if (!gathering) initial.push(installed);
    seed.saveCombat(
        dying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
        initial,
        gathering ? stonePile.position : yardHearth.position,
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs: startMs,
            restocks: new Map([[deadwood.id, 6000]]),
            workshop: { ...seed.initialWorkshop, hearthUntilWorldMs: workshopDeadline },
        },
    );
    seed.close();

    if (failed) {
        const db = new DatabaseSync(path);
        db.exec(
            "CREATE TRIGGER reject_yard BEFORE UPDATE OF item_location ON solo_world BEGIN SELECT RAISE(ABORT, 'yard failure'); END",
        );
        db.close();
    }

    const store = new SoloWorldStore(path);
    const { room, step, handlers, tab, snapshot, send, onSaveError } = openRoom(store);
    try {
        const first = tab('builder');
        const second = tab('other');
        const legacy = tab('older', { firewood: true, planks: true, chest: true });
        const before = snapshot(first).items;
        expect(before.some(row => row.kind === 'hearthStones')).toBe(building);
        expect(snapshot(legacy).items).toEqual(before.filter(row => row.kind !== 'hearthStones'));
        const target =
            type === 'dismantle-base'
                ? { sectionId: 'hearth' }
                : { itemId: lighting ? item.itemId : stonePile.item.itemId };
        const command = {
            type,
            protocolVersion,
            inventoryVersion,
            siteId,
            baseRevision: startMs,
            ...target,
        };
        const request = handlers.get(type);
        request?.(first, command);
        request?.(second, command);
        step();
        expect(send).not.toHaveBeenCalled();
        expect(snapshot(second).items).toEqual(before);
        vi.advanceTimersByTime(1);
        if (failed) {
            expect(onSaveError).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'yard failure' }),
            );
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(first).items).toEqual(before);
        } else {
            expect(onSaveError).not.toHaveBeenCalled();
            const after = snapshot(first);
            expect(after.items).toEqual(snapshot(second).items);
            expect(snapshot(legacy).items.some(row => row.kind === 'hearthStones')).toBe(false);
            if (!dying) {
                expect(after.baseRevision).toBe(startMs + 3000);
                request?.(first, command);
                handlers.get('dismantle-base')?.(second, {
                    type: 'dismantle-base',
                    protocolVersion,
                    inventoryVersion,
                    siteId,
                    baseRevision: startMs,
                    sectionId: 'hearth',
                });
                step();
                vi.advanceTimersByTime(1);
                expect(snapshot(first).items).toEqual(after.items);
                expect(snapshot(second).baseRevision).toBe(after.baseRevision);
            }
        }

        store.close();
        const saved = new SoloWorldStore(path);
        const body = saved.initialCorpses[0];
        if (body !== undefined) saved.saveRespawn(0, { xMeters: 0, yMeters: 0 });
        saved.close();
        expect(saved.initialWorkshop.hearthUntilWorldMs).toBe(workshopDeadline);
        expect(saved.initialWorldTimeMs).toBe(failed ? startMs : startMs + 3000);
        expect(saved.initialLootRestocks.get(deadwood.id)).toBe(6000);
        const pile = saved.initialItemLocations.filter(row => row.item.kind === 'hearthStones');
        const logs = saved.initialItemLocations.filter(row => row.item.kind === 'firewood');
        if (failed) {
            expect(saved.initialItemLocations).toEqual(initial);
        } else if (dying) {
            if (body === undefined) throw new Error('Missing body');
            expect(logs).toMatchObject([{ type: 'corpse', item }]);
            if (building) expect(pile).toMatchObject([{ type: 'corpse', item: stonePile.item }]);
            else expect(pile).toEqual(gathering ? [] : [installed]);
            const expired = new SoloWorldStore(path, () => body.expiresAtMs);
            expired.close();
            expect(expired.initialCorpses).toEqual([]);
            expect(expired.initialWorldTimeMs).toBe(saved.initialWorldTimeMs);
            const remaining = expired.initialItemLocations.filter(
                row => row.item.kind === 'hearthStones',
            );
            if (building) expect(remaining).toEqual([{ type: 'expired', item: stonePile.item }]);
            else expect(remaining).toEqual(pile);
        } else {
            expect(logs).toEqual(lighting ? [{ type: 'consumed', item }] : [fuel]);
            if (gathering) expect(pile).toEqual([stones]);
            if (building) expect(pile).toEqual([installed]);
            if (lighting)
                expect(pile).toEqual([
                    {
                        ...installed,
                        hearthUntilWorldMs: startMs + 3000 + workshopHearth.burnDurationMs,
                    },
                ]);
            if (type === 'dismantle-base') expect(pile).toEqual([]);
        }
    } finally {
        room.onDispose();
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});

test.each(
    ['plant', 'water', 'harvest'].flatMap(kind =>
        ['success', 'SQLite failure', 'death'].map(outcome => ({ kind, outcome })),
    ),
)('potato bed $kind shares one committed result across tabs ($outcome)', ({ kind, outcome }) => {
    vi.useFakeTimers();
    const folder = directory();
    const path = join(folder, 'bed.sqlite');
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const site = baseSites[1];
    const { equipment } = repairStock(seed);
    const hour = 3_600_000;
    const worldTimeMs = 48 * hour;
    const plantedAtWorldMs = 0;
    const mature = { plantedAtWorldMs, wateredAtWorldMs: 30 * hour, grownMs: 30 * hour };
    const crop = kind === 'water' ? { plantedAtWorldMs } : mature;
    const potatoBed = kind === 'plant' ? 'empty' : crop;
    const deck = { type: 'foundation' as const, siteId: site.id };
    const [north, south] = farmstead.rows;
    const deadline = worldTimeMs + farmstead.maturityMs;
    const tuberId = (id: string) => `${id}:restock:${String(deadline)}`;
    const stock = farmstead.rows.map(({ id }, column) => ({
        type: 'container' as const,
        playerId,
        cell: { column, row: 0 },
        item: { kind: 'potato' as const, itemId: tuberId(id), harvestedAtWorldMs: worldTimeMs },
    }));
    const water = chunkLootForKey('-1,0').map(item =>
        item.itemId === workshopWater.item.itemId
            ? {
                  type: 'container' as const,
                  playerId,
                  cell: { column: 2, row: 0 },
                  item: {
                      kind: 'waterBottle' as const,
                      itemId: item.itemId,
                      servings: 1 as const,
                      isRainwater: true as const,
                      revision: 2,
                  },
              }
            : initialChunkLootLocation(item),
    );
    const dying = outcome === 'death';
    const failed = outcome === 'SQLite failure';
    const initial: readonly ItemLocation[] = [
        ...equipment,
        ...stock,
        ...water,
        { type: 'potato-bed', siteId: site.id, item: fencePlank(3000, 1), potatoBed },
        { ...deck, item: fencePlank(3000, 2) },
    ];
    seed.saveCombat(
        dying ? { health: 1, bleedingTicks: 1, cooldownTicks: 0 } : seed.initialCombat,
        initial,
        site.potatoBed.position,
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs,
            restocks: new Map([
                [deadwood.id, 3000],
                [north.id, deadline],
                [south.id, deadline],
            ]),
        },
    );
    seed.close();
    if (failed) {
        const db = new DatabaseSync(path);
        db.exec(
            "CREATE TRIGGER reject_bed BEFORE UPDATE OF item_location ON solo_world BEGIN SELECT RAISE(ABORT, 'bed failure'); END",
        );
        db.close();
    }
    const store = new SoloWorldStore(path);
    const { room, step, handlers, tab, snapshot, send, onSaveError } = openRoom(store);
    try {
        const first = tab('first');
        const second = tab('second');
        const before = snapshot(first);
        const request = handlers.get('potato-bed');
        const confirmCropAtWorldMs = kind === 'plant' ? worldTimeMs + 3000 : 0;
        const command = (id: string) => ({
            type: 'potato-bed',
            protocolVersion,
            inventoryVersion,
            siteId: site.id,
            baseRevision: before.baseRevision,
            action: {
                kind,
                itemId: kind === 'plant' ? tuberId(id) : workshopWater.item.itemId,
                revision: 2,
            },
        });
        request?.(first, command(north.id));
        request?.(second, command(south.id));
        step();
        expect(send).not.toHaveBeenCalled();
        expect(snapshot(second).items).toEqual(before.items);
        vi.advanceTimersByTime(1);
        if (failed) {
            expect(onSaveError).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'bed failure' }),
            );
            expect(send).not.toHaveBeenCalled();
            expect(snapshot(first).items).toEqual(before.items);
        } else if (!dying) {
            expect(onSaveError).not.toHaveBeenCalled();
            const after = snapshot(first);
            expect(after.baseRevision).toBe(worldTimeMs + 3000);
            expect(after.items).toEqual(snapshot(second).items);
            request?.(first, command(north.id));
            handlers.get('dismantle-base')?.(second, {
                type: 'dismantle-base',
                protocolVersion,
                inventoryVersion,
                siteId: site.id,
                sectionId: 'potato-bed',
                baseRevision: before.baseRevision,
                ...(kind === 'harvest' ? {} : { confirmCropAtWorldMs }),
            });
            step();
            vi.advanceTimersByTime(1);
            expect(snapshot(first).items).toEqual(after.items);
            expect(snapshot(second).baseRevision).toBe(after.baseRevision);
        }
        store.close();
        const restored = new SoloWorldStore(path);
        restored.close();
        const locations = restored.initialItemLocations;
        const bed = installedWalls(locations)?.potatoBed;
        const potatoes = locations.filter(row => row.item.kind === 'potato');
        const bottle = locations.find(row => row.item.kind === 'waterBottle');
        expect(restored.initialLootRestocks.get(north.id)).toBe(deadline);
        if (failed) {
            expect(locations).toEqual(initial);
        } else if (dying) {
            expect(bed).toEqual(potatoBed);
            expect(potatoes.map(row => row.type)).toEqual(['corpse', 'corpse']);
            expect(bottle?.type).toBe('corpse');
            vi.setSystemTime(Date.now() + corpseSettings.lifetimeMs);
            const expired = new SoloWorldStore(path);
            expired.close();
            expect(expired.initialCorpses).toEqual([]);
            expect(expired.initialWorldTimeMs).toBe(restored.initialWorldTimeMs);
            expect(installedWalls(expired.initialItemLocations)?.potatoBed).toEqual(potatoBed);
        } else if (kind === 'plant') {
            expect(bed).toEqual({ plantedAtWorldMs: worldTimeMs + 3000 });
            expect(potatoes.map(row => row.type)).toEqual(['consumed', 'container']);
        } else if (kind === 'water') {
            expect(bed).toMatchObject({ plantedAtWorldMs, wateredAtWorldMs: worldTimeMs + 3000 });
            expect(bottle?.item).toMatchObject({ servings: 0, revision: 3 });
        } else {
            expect(bed).toBe('empty');
            expect(potatoes).toHaveLength(4);
            expect(
                playerInventory(locations, playerId).filter(item => item.kind === 'potato'),
            ).toHaveLength(4);
        }
    } finally {
        room.onDispose();
        store.close();
        rmSync(folder, { recursive: true, force: true });
    }
});
