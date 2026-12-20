import { baseSites, initialGroundItem, workshopCrate } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isBuildWallCommand,
    isGateCommand,
    isPickupSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    buildWall,
    changeGate,
    findInventorySpace,
    findMeleeTarget,
    installedWalls,
    isPositionVisible,
    movementStepSeconds,
    nearbyWallSections,
    overlapsObstacle,
    resolveMovement,
    stepZombie,
    tracePistolShot,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { MovementPrediction } from '../../apps/client/src/movement-prediction.ts';
import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { LocalWorldZombie } from '../../apps/server/src/local-world-zombie.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const [mill, farm] = baseSites;
const siteId = mill.id;
const playerId = 'carpenter';
const board = (deadline: number, number: number) => ({
    kind: 'plank' as const,
    itemId: `deadwood:restock:${String(deadline)}:plank:${String(number)}`,
});
const deck = [1, 2].map(number => ({
    type: 'foundation' as const,
    siteId,
    item: board(28803000, number),
}));
const first = {
    type: 'container' as const,
    playerId,
    item: board(57606000, 1),
    cell: { column: 0, row: 0 },
};
const spare = { ...first, item: board(57606000, 2), cell: { column: 2, row: 0 } };
const stock = [...deck, first, spare];
const command = {
    type: 'build-wall',
    inventoryVersion,
    protocolVersion,
    siteId,
    sectionId: 'north-1',
    itemId: first.item.itemId,
};
const inside = { xMeters: -61, yMeters: 49 };
const outside = { xMeters: -61, yMeters: 47 };
const joint = { xMeters: -62, yMeters: 48 };
const chunks = loadWorldChunks({ positions: [inside], previousChunks: [] });
const snapshot = (position: WorldPosition = inside) =>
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
const walls = { siteId, sectionIds: ['north-0', 'north-1'] };
const obstacles = worldObstacles(chunks, undefined, walls);

test('the client accepts legacy movement and owns a bounded copy of wall IDs', () => {
    expect(isBuildWallCommand(command)).toBe(true);
    for (const invalid of [
        { inventoryVersion: 0 },
        { protocolVersion: 0 },
        { siteId: '' },
        { sectionId: 1 },
        { itemId: ' ' },
    ])
        expect(isBuildWallCommand({ ...command, ...invalid })).toBe(false);

    const legacy = snapshot();
    expect(readMovementSnapshot(legacy)).toEqual(legacy);
    const sectionIds = ['north-0'];
    const copy = readMovementSnapshot({ ...legacy, baseWalls: { siteId, sectionIds } });
    sectionIds.push('north-1');
    expect(copy?.baseWalls?.sectionIds).toEqual(['north-0']);
    const pickup = new LocalWorldPickup(stock).snapshot(legacy);
    for (const ids of [
        null,
        ['x', 'x'],
        [0],
        [''],
        Array.from({ length: 10 }, (_, index) => String(index)),
    ]) {
        expect(
            readMovementSnapshot({ ...legacy, baseWalls: { siteId, sectionIds: ids } }),
        ).toBeNull();
        expect(isPickupSnapshot({ ...pickup, blockedSectionIds: ids })).toBe(false);
    }
    expect(nearbyWallSections(walls, inside)).toEqual([]);
    expect(nearbyWallSections(walls, mill.position)).toEqual([]);
});

test('both faces are usable, but the host requires the exact plank, deck and open slot', () => {
    const options = {
        ...command,
        player: snapshot().player,
        locations: stock,
        chunks,
        zombies: [],
        corpses: [],
    };
    const placed = buildWall(options);
    expect(installedWalls(placed)).toEqual({
        siteId,
        sectionIds: ['north-1'],
        gate: null,
        hasRoof: false,
        hasBed: false,
        potatoBed: null,
        yard: { hearthUntilWorldMs: null, stones: 'pile' },
        chest: null,
        constructionNoiseRadiusMeters: 12,
        health: { 'north-1': 4 },
    });
    expect(buildWall({ ...options, player: snapshot(outside).player })).toEqual(placed);
    expect(buildWall({ ...options, siteId: farm.id })).toBe(stock);
    expect(buildWall({ ...options, sectionId: 'unknown' })).toBe(stock);
    expect(
        buildWall({
            ...options,
            sectionId: 'south-1',
            player: snapshot({ ...mill.position, yMeters: 53 }).player,
        }),
    ).toBe(stock);
    expect(buildWall({ ...options, player: snapshot({ ...inside, yMeters: 49.501 }).player })).toBe(
        stock,
    );
    expect(
        buildWall({ ...options, player: snapshot({ ...inside, yMeters: 49.5 }).player }),
    ).toEqual(placed);
    expect(buildWall({ ...options, player: snapshot(joint).player })).toBe(stock);
    for (const locations of [
        [first, spare],
        [...deck, spare],
        [...deck, { ...first, playerId: 'other' }],
        [...deck, { ...first, item: { ...first.item, kind: 'firewood' as const } }],
        [...deck, { type: 'storage' as const, item: first.item, storageId: workshopCrate.id }],
        [...deck, { type: 'corpse' as const, item: first.item, corpseId: 'body' }],
        [...stock, { type: 'ground' as const, item: { ...initialGroundItem, position: joint } }],
    ])
        expect(buildWall({ ...options, locations })).toBe(locations);
});

test('reject a late obstruction at the seam, then serialize two tabs, a retry and a stale plank', () => {
    let zombies: WorldPosition[] = [];
    const pickup = new LocalWorldPickup(
        stock,
        [],
        () => 5,
        Infinity,
        () => zombies,
    );
    const movement = snapshot({ xMeters: -62, yMeters: 49 });
    const sessions = new Map([
        ['a', movement],
        ['b', movement],
    ]);
    const step = (hp = 100) => {
        pickup.step(sessions, () => hp, undefined, undefined, { chunks, isTapRunning: false });
    };
    pickup.receiveSupplyUse('a', command);
    step(0);
    expect(pickup.takePendingSave()).toBeNull();
    pickup.receiveSupplyUse('a', command);
    zombies = [joint];
    step();
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement).blockedSectionIds).toEqual(['north-0', 'north-1']);
    zombies = [];
    pickup.setCorpses([
        { corpseId: 'body', playerId, position: joint, diedAtMs: 0, expiresAtMs: 10 },
    ]);
    pickup.receiveSupplyUse('a', command);
    step();
    expect(pickup.takePendingSave()).toBeNull();
    pickup.setCorpses([]);
    const competing = { ...command, itemId: spare.item.itemId };
    pickup.receiveSupplyUse('a', command);
    pickup.receiveSupplyUse('b', competing);
    step();
    expect(pickup.takePendingSave()?.filter(location => location.type === 'wall')).toEqual([
        { type: 'wall', siteId, sectionId: 'north-1', item: first.item },
    ]);
    expect(pickup.baseWalls?.sectionIds).toEqual([]);
    expect(pickup.stagedWalls()?.sectionIds).toEqual(['north-1']);
    expect(pickup.weightGrams(playerId)).toBe(500);
    pickup.confirmSave();
    pickup.receiveSupplyUse('a', { ...command, sectionId: 'north-0' });
    pickup.receiveSupplyUse('b', competing);
    step();
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.weightGrams(playerId)).toBe(250);
    const items = pickup.snapshot(movement).items;
    expect(findInventorySpace({ items, item: first.item })).toEqual(first.cell);
    pickup.receiveSupplyUse('a', { ...competing, sectionId: 'north-0' });
    step();
    expect(installedWalls(pickup.takePendingSave() ?? [])?.sectionIds).toEqual([
        'north-1',
        'north-0',
    ]);
    pickup.confirmSave();
    expect(pickup.baseWalls?.sectionIds).toEqual(['north-1', 'north-0']);
    expect(pickup.weightGrams(playerId)).toBe(0);
});

test.each(baseSites)(
    'each edge of $id blocks both ways, but the southern entrance stays clear',
    site => {
        const terrain = loadWorldChunks({ positions: [site.position], previousChunks: [] });
        const all = {
            siteId: site.id,
            sectionIds: site.sections.filter(slot => !slot.isEntrance).map(slot => slot.id),
        };
        const closed = worldObstacles(terrain, undefined, all);
        expect(worldObstacles([], undefined, all)).toEqual([]);
        for (const section of site.sections) {
            const vertical = section.side === 'west' || section.side === 'east';
            const offset = (delta: number) => ({
                xMeters: section.position.xMeters + (vertical ? delta : 0),
                yMeters: section.position.yMeters + (vertical ? 0 : delta),
            });
            for (const sign of [-1, 1]) {
                const from = offset(sign);
                const to = offset(-sign);
                const result = resolveMovement(from, to, closed);
                const shot = tracePistolShot({
                    origin: from,
                    aim: { x: to.xMeters - from.xMeters, y: to.yMeters - from.yMeters },
                    zombies: [],
                    obstacles: closed,
                });
                if (section.isEntrance) {
                    expect(result).toEqual(to);
                    expect(shot?.position.yMeters).not.toBeCloseTo(
                        section.position.yMeters + sign * 0.2,
                    );
                } else {
                    expect(result.xMeters).toBeCloseTo(offset(sign * 0.55).xMeters);
                    expect(result.yMeters).toBeCloseTo(offset(sign * 0.55).yMeters);
                    expect(shot?.position.xMeters).toBeCloseTo(offset(sign * 0.2).xMeters);
                    expect(shot?.position.yMeters).toBeCloseTo(offset(sign * 0.2).yMeters);
                }
                expect(
                    isPositionVisible({
                        observer: from,
                        target: to,
                        phase: 'day',
                        obstacles: closed,
                    }),
                ).toBe(section.isEntrance);
            }
        }
    },
);

test('solid boards and their straight joint stop sight, the beam, melee and shots, not the gap', () => {
    for (const xMeters of [-63, -62, -61, -59]) {
        const origin = { xMeters, yMeters: 49 };
        const target = { xMeters, yMeters: 44 };
        const zombie = { zombieId: 'test', position: target, targetPlayerId: null };
        const open = xMeters === -59;
        expect(
            isPositionVisible({
                observer: origin,
                target,
                phase: 'night',
                obstacles,
                flashlight: { angleRadians: -Math.PI / 2 },
            }),
        ).toBe(open);
        const shot = tracePistolShot({
            origin,
            aim: { x: 0, y: -1 },
            zombies: [zombie],
            obstacles,
        });
        expect(shot?.zombie).toBe(open ? zombie : null);
        if (!open) expect(shot?.position.yMeters).toBeCloseTo(48.2);
        const close = { ...zombie, position: { xMeters, yMeters: 47.4 } };
        const position = { xMeters, yMeters: 48.6 };
        expect(findMeleeTarget({ position, zombies: [close], weapon: 'axe', obstacles })).toBe(
            open ? close : undefined,
        );
        const next = stepZombie({
            zombie: close,
            players: [snapshot(position).player],
            obstacles,
            stepSeconds: movementStepSeconds,
        });
        expect(next.targetPlayerId).toBe(open ? playerId : null);
    }
});

test('a pursuer at the joint targets one face without crossing either standing section', () => {
    const id = 'slow-zombie-1';
    const zombies = new LocalWorldZombie(new Map(), new Map([[id, { xMeters: -62, yMeters: 46 }]]));
    const movement = snapshot({ xMeters: -62, yMeters: 50 });
    const sessions = new Map([['a', movement]]);
    const pursuer = () => zombies.shotTargets().find(zombie => zombie.zombieId === id);
    zombies.step(sessions);
    expect(pursuer()?.targetPlayerId).toBe(playerId);
    const contacts = new Set<string>();
    for (let i = 0; i < 130; i++) {
        const active = zombies.step(sessions, undefined, undefined, walls);
        const contact = active.zombies.find(zombie => zombie.zombieId === id)?.fenceContact;
        if (contact !== undefined) contacts.add(contact);
        const zombie = pursuer();
        if (zombie === undefined) throw new Error('Missing pursuer');
        if (i === 0) expect(zombie.targetPlayerId).toBeNull();
        expect(obstacles.some(wall => overlapsObstacle(zombie.position, wall))).toBe(false);
        expect(zombie.position.yMeters).toBeLessThan(48);
    }
    expect(contacts).toEqual(new Set(['north-0']));
    expect(pursuer()?.position.yMeters).toBeCloseTo(47.45);
});

test.each(['direction', 'target'])('a new snapshot stops pending %s input at the seam', kind => {
    const prediction = new MovementPrediction();
    const before = snapshot({ xMeters: -62, yMeters: 49 });
    prediction.accept(before, 0);
    const mode = { isSprinting: false, isSneaking: false };
    prediction.setIntent(
        kind === 'target'
            ? { type: 'target', target: { xMeters: -62, yMeters: 47 }, ...mode }
            : { type: 'direction', direction: { x: 0, y: -1 }, ...mode },
        0,
    );
    expect(prediction.sample(450)?.position.yMeters).toBeLessThan(48);
    prediction.accept({ ...before, tick: 2, baseWalls: walls }, 100);
    expect(prediction.sample(450)?.position.yMeters).toBeCloseTo(48.55);
});

test('saved walls require unique slots on the same complete deck in any record order', () => {
    const base = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const read = (rows: unknown[]) => readSavedItems(JSON.stringify([...base, ...rows]), playerId);
    const wall = { type: 'wall', siteId, sectionId: 'north-1', item: first.item };
    const other = { ...wall, item: spare.item, sectionId: 'north-0' };
    expect(read([wall, ...deck, other])).toEqual([...base, wall, ...deck, other]);
    expect(() => read([wall, other])).toThrow('invalid item');
    for (const invalid of [
        { siteId: farm.id },
        { sectionId: 'north-0' },
        { sectionId: 'south-1' },
        { sectionId: 'bad' },
        { playerId },
        { cell: first.cell },
    ]) {
        expect(() => read([...deck, { ...wall, ...invalid }, other])).toThrow('invalid item');
    }
});

const entrance = (dy: number) => ({ ...mill.position, yMeters: mill.position.yMeters + dy });
const install = {
    type: 'build-gate' as const,
    siteId,
    itemId: first.item.itemId,
    revision: 0,
    protocolVersion,
    inventoryVersion,
};
const open = { ...install, type: 'open-gate' as const };
const close = { ...install, type: 'close-gate' as const, revision: 1 };
const closedGate = { itemId: first.item.itemId, isOpen: false, revision: 0 };
const openGate = { ...closedGate, isOpen: true, revision: 1 };

test('only a gate-aware host offers the entrance, gate commands and snapshots are validated', () => {
    const legacy = { ...snapshot(entrance(1)), baseWalls: walls };
    expect(readMovementSnapshot(legacy)).toEqual(legacy);
    expect(nearbyWallSections(walls, entrance(1))).toEqual([]);
    const supported = { ...walls, gate: null };
    expect(nearbyWallSections(supported, entrance(1)).map(section => section.id)).toEqual([
        'south-1',
    ]);
    expect(readMovementSnapshot({ ...legacy, baseWalls: supported })?.baseWalls).toEqual(supported);
    const gate = { ...openGate };
    const copy = readMovementSnapshot({ ...legacy, baseWalls: { ...walls, gate } });
    gate.isOpen = false;
    expect(copy?.baseWalls?.gate).toEqual(openGate);
    for (const invalid of [
        false,
        {},
        { ...gate, isOpen: 0 },
        { ...gate, itemId: ' ' },
        { ...gate, revision: -1 },
    ]) {
        expect(
            readMovementSnapshot({ ...legacy, baseWalls: { ...walls, gate: invalid } }),
        ).toBeNull();
    }

    for (const action of [install, open, close]) {
        expect(isGateCommand(action)).toBe(true);
        for (const invalid of [
            { type: 'toggle' },
            { protocolVersion: 0 },
            { inventoryVersion: 0 },
            { siteId: '' },
            { itemId: 1 },
            { revision: -1 },
            { revision: 1.5 },
        ]) {
            expect(isGateCommand({ ...action, ...invalid })).toBe(false);
        }
    }

    expect(isGateCommand({ ...install, revision: 1 })).toBe(false);
});

test('one gate per deck costs the exact carried board, opening and closing need only the installed gate', () => {
    const input = {
        player: snapshot(entrance(-1.5)).player,
        locations: stock,
        chunks,
        zombies: [],
        corpses: [],
    };
    for (const locations of [
        [first],
        [...deck, spare],
        [...deck, { ...first, playerId: 'other' }],
        [...deck, { ...first, item: { ...first.item, kind: 'firewood' as const } }],
    ]) {
        expect(changeGate({ ...input, ...install, locations })).toBe(locations);
    }
    expect(changeGate({ ...input, ...install, siteId: farm.id })).toBe(stock);
    expect(changeGate({ ...input, ...install, player: snapshot(entrance(-1.501)).player })).toBe(
        stock,
    );
    expect(changeGate({ ...input, ...install, zombies: [entrance(0.54)] })).toBe(stock);
    expect(changeGate({ ...input, ...install, player: snapshot(entrance(0)).player })).toBe(stock);
    const placed = changeGate({ ...input, ...install });
    expect(installedWalls(placed)).toEqual({
        siteId,
        sectionIds: [],
        gate: closedGate,
        hasRoof: false,
        hasBed: false,
        potatoBed: null,
        yard: { hearthUntilWorldMs: null, stones: 'pile' },
        chest: null,
        constructionNoiseRadiusMeters: 12,
        health: { gate: 4 },
    });
    expect(changeGate({ ...input, ...install, locations: placed, itemId: spare.item.itemId })).toBe(
        placed,
    );
    expect(changeGate({ ...input, ...open, locations: placed, itemId: spare.item.itemId })).toBe(
        placed,
    );
    expect(
        changeGate({
            ...input,
            ...open,
            locations: placed,
            player: snapshot(entrance(1.51)).player,
        }),
    ).toBe(placed);
    const opened = changeGate({ ...input, ...open, locations: placed });
    expect(installedWalls(opened)?.gate).toEqual(openGate);
    const closing = { ...input, ...close, locations: opened, player: snapshot(entrance(1)).player };
    expect(changeGate({ ...closing, siteId: farm.id })).toBe(opened);
    expect(changeGate({ ...closing, player: snapshot(entrance(0.549)).player })).toBe(opened);
    expect(
        changeGate({
            ...closing,
            corpses: [
                { corpseId: 'body', playerId, position: entrance(0), diedAtMs: 1, expiresAtMs: 5 },
            ],
        }),
    ).toBe(opened);
    const closed = changeGate(closing);
    expect(installedWalls(closed)?.gate).toEqual({ ...closedGate, revision: 2 });
    expect(changeGate({ ...input, ...open, locations: closed })).toBe(closed);
    expect(closed.filter(row => row.type === 'container')).toEqual([spare]);
});

test('two tabs serialize gate changes, recheck a late zombie and expose only committed geometry', () => {
    let zombies: WorldPosition[] = [];
    const movement = snapshot(entrance(1));
    const pickup = new LocalWorldPickup(
        stock,
        [],
        () => 10,
        Infinity,
        () => zombies,
    );
    const sessions = new Map([
        ['a', movement],
        ['b', movement],
    ]);
    const step = () => {
        pickup.step(sessions, undefined, undefined, undefined, { isTapRunning: false, chunks });
    };
    pickup.receiveSupplyUse('a', install);
    pickup.receiveSupplyUse('b', { ...install, itemId: spare.item.itemId });
    step();
    expect(pickup.takePendingSave()?.filter(row => row.type === 'gate')).toHaveLength(1);
    expect(pickup.stagedWalls()?.gate).toEqual(closedGate);
    expect(pickup.baseWalls?.gate).toBeNull();
    expect(pickup.weightGrams(playerId)).toBe(500);
    pickup.confirmSave();
    expect(pickup.weightGrams(playerId)).toBe(250);
    expect(
        findInventorySpace({ items: pickup.snapshot(movement).items, item: first.item }),
    ).toEqual(first.cell);
    pickup.receiveSupplyUse('a', open);
    pickup.receiveSupplyUse('b', open);
    step();
    expect(pickup.takePendingSave()).not.toBeNull();
    expect(pickup.baseWalls?.gate).toEqual(closedGate);
    pickup.confirmSave();
    expect(pickup.baseWalls?.gate).toEqual(openGate);
    pickup.receiveSupplyUse('a', close);
    zombies = [{ xMeters: -62.3, yMeters: 52.2 }];
    step();
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.snapshot(movement).blockedSectionIds).toContain('south-1');
    zombies = [];
    pickup.receiveSupplyUse('b', close);
    step();
    expect(pickup.takePendingSave()).not.toBeNull();
    pickup.confirmSave();
    pickup.receiveSupplyUse('a', open);
    pickup.receiveSupplyUse('b', close);
    step();
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.baseWalls?.gate).toEqual({ ...closedGate, revision: 2 });
    expect(pickup.weightGrams(playerId)).toBe(250);
});

test.each(baseSites)(
    'the entrance and both joints at $id switch between a solid barrier and a clear passage',
    site => {
        const terrain = loadWorldChunks({ positions: [site.position], previousChunks: [] });
        const { xMeters, yMeters } = site.position;
        for (const gate of [closedGate, openGate]) {
            const base = {
                siteId: site.id,
                sectionIds: site.sections.filter(slot => !slot.isEntrance).map(slot => slot.id),
                gate,
            };
            expect(worldObstacles([], undefined, base)).toEqual([]);
            const barriers = worldObstacles(terrain, undefined, base);
            const point = (dy: number, dx = 0) => ({
                xMeters: xMeters + dx,
                yMeters: yMeters + dy,
            });
            const isOpen = gate.isOpen;
            for (const sign of [-1, 1]) {
                const from = point(sign);
                const to = point(-sign);
                expect(resolveMovement(from, to, barriers).yMeters).toBeCloseTo(
                    isOpen ? to.yMeters : yMeters + sign * 0.55,
                );
                const zombie = {
                    zombieId: 'test',
                    targetPlayerId: null,
                    position: point(-sign * 0.6),
                };
                const player = point(sign * 0.6);
                expect(
                    findMeleeTarget({
                        position: player,
                        zombies: [zombie],
                        weapon: 'axe',
                        obstacles: barriers,
                    }),
                ).toBe(isOpen ? zombie : undefined);
                for (const dx of [-1, 0, 1]) {
                    const origin = point(sign, dx);
                    const shot = tracePistolShot({
                        origin,
                        aim: { x: 0, y: -sign },
                        zombies: [zombie],
                        obstacles: barriers,
                    });
                    const isClear = isOpen && dx === 0;
                    expect(shot?.zombie).toBe(isClear ? zombie : null);
                    if (!isClear) expect(shot?.position.yMeters).toBeCloseTo(yMeters + sign * 0.2);

                    const visible = isPositionVisible({
                        observer: origin,
                        target: point(-sign, dx),
                        phase: 'day',
                        obstacles: barriers,
                    });
                    expect(visible).toBe(isClear);
                }
            }
            expect(
                isPositionVisible({
                    observer: point(1),
                    target: point(-3),
                    phase: 'night',
                    obstacles: barriers,
                    flashlight: { angleRadians: -Math.PI / 2 },
                }),
            ).toBe(isOpen);
            const id = 'slow-zombie-1';
            const zombies = new LocalWorldZombie(new Map(), new Map([[id, point(2)]]));
            const sessions = new Map([['a', snapshot(point(-2))]]);
            zombies.step(sessions, undefined, undefined, { ...base, gate: openGate });
            for (let i = 0; i < 80; i++) zombies.step(sessions, undefined, undefined, base);
            const pursuer = zombies.shotTargets().find(zombie => zombie.zombieId === id);
            if (pursuer === undefined) throw new Error('Missing pursuer');
            if (isOpen) expect(pursuer.position.yMeters).toBeLessThan(yMeters);
            else {
                expect(pursuer.position.yMeters).toBeCloseTo(yMeters + 0.55, 10);
                expect(barriers.some(wall => overlapsObstacle(pursuer.position, wall))).toBe(false);
            }
        }
    },
);

test('the client replays one pending click when only the gate changes', () => {
    const prediction = new MovementPrediction();
    const before = snapshot(entrance(-1));
    const baseWalls = { siteId, sectionIds: ['south-0', 'south-2'], gate: closedGate };
    prediction.accept({ ...before, baseWalls }, 0);
    prediction.setIntent(
        { type: 'target', target: entrance(1), isSprinting: false, isSneaking: false },
        0,
    );
    expect(prediction.sample(450)?.position.yMeters).toBeCloseTo(51.45);

    prediction.accept({ ...before, tick: 2, baseWalls: { ...baseWalls, gate: openGate } }, 100);
    expect(prediction.sample(450)?.position.yMeters).toBeGreaterThan(52);
    prediction.accept(
        { ...before, tick: 3, baseWalls: { ...baseWalls, gate: { ...closedGate, revision: 2 } } },
        200,
    );
    expect(prediction.sample(450)?.position.yMeters).toBeCloseTo(51.45);
});

test('an installed gate needs a complete deck, unique plank, boolean state and durable revision', () => {
    const base = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const read = (rows: unknown[]) => readSavedItems(JSON.stringify([...base, ...rows]), playerId);
    const gate = { type: 'gate', siteId, item: first.item, isOpen: true, revision: 1 };
    const wall = { type: 'wall', siteId, item: spare.item, sectionId: 'south-0' };
    expect(read([gate, wall, ...deck])).toEqual([...base, gate, wall, ...deck]);
    expect(() => read([gate, wall])).toThrow('invalid item');
    expect(() => read([...deck, gate, { ...gate, item: spare.item }])).toThrow('invalid item');
    for (const invalid of [
        { siteId: farm.id },
        { item: spare.item },
        { sectionId: 'north-1' },
        { cell: first.cell },
        { playerId },
        { isOpen: 1 },
        { revision: -1 },
        { revision: 1.1 },
        { revision: undefined },
    ]) {
        expect(() => read([...deck, { ...gate, ...invalid }, wall])).toThrow('invalid item');
    }
});
