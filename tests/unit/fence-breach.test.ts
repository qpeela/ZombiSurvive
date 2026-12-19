import { type BaseSite, baseSites, initialGroundItem } from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import { firearmVersion, protocolVersion } from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    changeGate,
    installedWalls,
    isPositionVisible,
    movementStepSeconds,
    nearbyWallSections,
    type Pursuer,
    resolveMovement,
    stepFenceAttacks,
    stepZombie,
    tracePistolShot,
    wallObstacles,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { LocalWorldZombie } from '../../apps/server/src/local-world-zombie.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const playerId = 'carpenter';
const zombieId = 'slow-zombie-1';
const [mill] = baseSites;
const siteId = mill.id;
type FenceState = ReturnType<typeof stepFenceAttacks>;
const plank = (index: number) => ({
    kind: 'plank' as const,
    itemId: `deadwood:restock:${String(Math.floor(index / 2) + 1)}:plank:${String(1 + (index % 2))}`,
});
const fence = (site: BaseSite): readonly ItemLocation[] => [
    { type: 'foundation', siteId: site.id, item: plank(0) },
    { type: 'foundation', siteId: site.id, item: plank(1) },
    ...site.sections.map((section, index): ItemLocation => {
        const board = { item: plank(index + 2), siteId: site.id };

        return section.isEntrance
            ? { ...board, type: 'gate', isOpen: false, revision: 0 }
            : { ...board, type: 'wall', sectionId: section.id };
    }),
];
const wallsOf = (locations: readonly ItemLocation[]) => {
    const walls = installedWalls(locations);
    if (walls === undefined) throw new Error('Missing deck');

    return walls;
};
const snapshot = (position: WorldPosition) =>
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

test.each(baseSites)(
    'each face at $id delays pursuit for four strikes and only its own board is lost',
    site => {
        for (const section of site.sections) {
            const id = section.isEntrance ? 'gate' : section.id;
            const vertical = section.side === 'west' || section.side === 'east';
            const offset = (delta: number) => ({
                xMeters: section.position.xMeters + (vertical ? delta : 0),
                yMeters: section.position.yMeters + (vertical ? 0 : delta),
            });
            for (const sign of [-1, 1]) {
                const player = snapshot(offset(-1.6 * sign)).player;
                const step = (zombie: Pursuer, locations: readonly ItemLocation[]) =>
                    stepZombie({
                        zombie,
                        players: [player],
                        obstacles: wallObstacles(wallsOf(locations)),
                        stepSeconds: movementStepSeconds,
                    });
                const locations = fence(site);
                const board = locations.find(row =>
                    section.isEntrance
                        ? row.type === 'gate'
                        : row.type === 'wall' && row.sectionId === id,
                );
                if (board === undefined) throw new Error('Missing board');

                const open = locations.filter(row => row !== board);
                const start = offset(sign);
                const idle = { zombieId, position: start, targetPlayerId: null };
                expect(step(idle, locations)).toEqual(idle);
                let zombie = step(idle, open);
                expect(zombie.targetPlayerId).toBe(playerId);
                let state: FenceState = { locations, windups: new Map() };
                let contactTicks = 0;
                for (let tick = 0; tick < 100 && contactTicks < 80; tick++) {
                    zombie = step(zombie, state.locations);
                    if (zombie.fenceContact !== undefined) {
                        expect(zombie.fenceContact).toBe(id);
                        contactTicks++;
                    }
                    const before = state.locations;
                    state = stepFenceAttacks({ ...state, zombies: [zombie] });
                    if (state.locations !== before) {
                        expect([20, 40, 60, 80]).toContain(contactTicks);
                        expect(
                            state.locations.filter(row => row.item.itemId !== board.item.itemId),
                        ).toEqual(open);
                    }
                    const remaining = wallsOf(state.locations).health?.[id];
                    expect(remaining).toBe(
                        contactTicks === 80 ? undefined : 4 - Math.floor(contactTicks / 20),
                    );
                }
                expect(contactTicks).toBe(80);
                expect(state.locations).toContainEqual({ type: 'consumed', item: board.item });

                const obstacles = wallObstacles(wallsOf(state.locations));
                const end = player.position;
                const aim = { x: start.xMeters - end.xMeters, y: start.yMeters - end.yMeters };
                expect(resolveMovement(start, end, obstacles)).toEqual(end);
                expect(
                    isPositionVisible({ observer: start, target: end, phase: 'day', obstacles }),
                ).toBe(true);
                expect(
                    tracePistolShot({ origin: end, aim, obstacles, zombies: [zombie] })?.zombie,
                ).toBe(zombie);
                for (let index = 0; index < 24; index++) zombie = step(zombie, state.locations);
                expect(zombie.targetPlayerId).toBe(playerId);
                expect(zombie.position.xMeters).toBeCloseTo(offset(-sign * 0.7).xMeters);
                expect(zombie.position.yMeters).toBeCloseTo(offset(-sign * 0.7).yMeters);
            }
        }
    },
);

test('only the first board on the route takes a hit, even inside the overlap with its neighbour', () => {
    const obstacles = wallObstacles(wallsOf(fence(mill)));
    for (const [xMeters, id] of [
        [-62.1, 'south-0'],
        [-61.9, 'gate'],
        [-59.9, 'south-2'],
    ] as const) {
        const player = snapshot({ xMeters, yMeters: 47 }).player;
        let zombie: Pursuer = {
            zombieId,
            position: { xMeters, yMeters: 53 },
            targetPlayerId: null,
            lastSeen: { playerId, position: player.position, remainingTicks: 160 },
        };
        for (let tick = 0; tick < 40; tick++)
            zombie = stepZombie({
                zombie,
                players: [player],
                obstacles,
                stepSeconds: movementStepSeconds,
            });
        expect(zombie.fenceContact).toBe(id);
    }
});

test('only continuous contact with the same installation counts, simultaneous strikes add up', () => {
    const locations = fence(mill);
    const gate = locations.find(row => row.type === 'gate');
    if (gate === undefined) throw new Error('Missing gate');
    const attacker = {
        zombieId,
        targetPlayerId: null,
        position: { xMeters: -61, yMeters: 52.55 },
        fenceContact: 'gate',
    };
    const zombies = [attacker, { ...attacker, zombieId: 'second' }];
    const windups = new Map(
        zombies.map(zombie => [zombie.zombieId, { itemId: gate.item.itemId, ticks: 19 }]),
    );
    const swing = { locations, windups, zombies };
    const pair = stepFenceAttacks(swing);
    expect(wallsOf(pair.locations).health?.['gate']).toBe(2);
    expect(pair.windups.size).toBe(0);
    const opened = locations.map(row => (row === gate ? { ...gate, isOpen: true } : row));
    const interrupted = stepFenceAttacks({ ...swing, locations: opened });
    expect(interrupted.locations).toBe(opened);
    expect(interrupted.windups.size).toBe(0);
    const switched = stepFenceAttacks({
        ...swing,
        zombies: [{ ...attacker, fenceContact: 'south-0' }],
    });
    expect(switched.locations).toBe(locations);
    expect(switched.windups.get(zombieId)?.ticks).toBe(1);
    const replaced = locations.map(row => (row === gate ? { ...gate, item: plank(20) } : row));
    expect(stepFenceAttacks({ ...swing, locations: replaced }).locations).toBe(replaced);
    expect(stepFenceAttacks({ ...swing, zombies: [] }).windups.size).toBe(0);
});

test('unloading mid-swing erases pursuit and the timer, a hidden player does not restart it', () => {
    const start = { xMeters: -61, yMeters: 52.7 };
    const host = new LocalWorldZombie(new Map(), new Map([[zombieId, start]]));
    const walls = wallsOf(fence(mill));
    const nearby = new Map([['tab', snapshot({ xMeters: -61, yMeters: 51 })]]);
    const away = new Map([['tab', snapshot({ xMeters: 0, yMeters: -128 })]]);
    host.step(nearby);
    const locations = fence(mill);
    let state: FenceState = { locations, windups: new Map() };
    const advance = (sessions: typeof nearby, count: number) => {
        for (let tick = 0; tick < count; tick++) {
            const { zombies } = host.step(sessions, undefined, undefined, walls);
            state = stepFenceAttacks({ ...state, zombies });
        }
        expect(state.locations).toBe(locations);
    };
    advance(nearby, 19);
    expect(state.windups.get(zombieId)?.ticks).toBeGreaterThan(15);
    advance(away, 200);
    expect(state.windups.size).toBe(0);
    advance(nearby, 200);
    expect(state.windups.size).toBe(0);
});

test('a gunshot beyond a standing wall does not give a hidden player away as a pursuit target', () => {
    const start = { xMeters: -61, yMeters: 53 };
    const host = new LocalWorldZombie(new Map(), new Map([[zombieId, start]]));
    const origin = { xMeters: -61, yMeters: 51 };
    const nearby = new Map([['tab', snapshot(origin)]]);
    const walls = wallsOf(fence(mill));
    const advance = () => host.step(nearby, undefined, undefined, walls);
    advance();
    host.hearShot({
        type: 'shot-action',
        protocolVersion,
        firearmVersion,
        worldId: 'world',
        playerId,
        itemId: 'pistol',
        weaponRevision: 1,
        tick: 1,
        origin,
        impact: { outcome: 'miss', position: mill.position },
    });
    for (let tick = 0; tick < 25; tick++) {
        const pursuer = advance().zombies.find(zombie => zombie.zombieId === zombieId);
        expect(pursuer?.targetPlayerId).toBeNull();
        expect(pursuer?.fenceContact).toBeUndefined();
    }
});

test('the client validates, copies and inspects health by part while accepting legacy hosts', () => {
    const movement = snapshot({ xMeters: -61, yMeters: 49 });
    const walls = {
        siteId,
        sectionIds: ['north-1'],
        gate: { itemId: 'board', revision: 0, isOpen: false },
    };
    const health = { 'north-1': 2, gate: 1 };
    const read = (input: unknown) =>
        readMovementSnapshot({ ...movement, baseWalls: { ...walls, health: input } });
    expect(read(undefined)?.baseWalls).toEqual(walls);
    expect(nearbyWallSections(walls, movement.player.position, 'inspect')).toEqual([]);
    const copy = read(health)?.baseWalls;
    if (copy === undefined) throw new Error('Invalid walls');
    health.gate = 4;
    expect(copy.health?.['gate']).toBe(1);
    expect(
        nearbyWallSections(copy, movement.player.position, 'inspect').map(slot => slot.id),
    ).toEqual(['north-1']);
    for (const invalid of [null, [], {}, { gate: 1 }, { 'north-1': 1 }, { ...health, wrong: 2 }])
        expect(read(invalid)).toBeNull();
    for (const gate of ['1', -1, 0, 1.5, 5, NaN]) expect(read({ ...health, gate })).toBeNull();
});

test('opening preserves durability and a spent board cannot operate or rebuild the gate', () => {
    const base = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const locations = fence(mill);
    const gate = locations.find(row => row.type === 'gate');
    if (gate === undefined) throw new Error('Missing gate');
    const read = (replacement: unknown) =>
        readSavedItems(
            JSON.stringify([...base, ...locations.map(row => (row === gate ? replacement : row))]),
            playerId,
        );
    const legacy = read(gate);
    expect(wallsOf(legacy).health?.['gate']).toBe(4);
    const damaged = read({ ...gate, item: { ...gate.item, durability: 2 } });
    const command = {
        type: 'open-gate' as const,
        siteId,
        itemId: gate.item.itemId,
        revision: 0,
        player: snapshot({ xMeters: -61, yMeters: 51 }).player,
        corpses: [],
        zombies: [],
        chunks: [],
    };
    const opened = changeGate({ ...command, locations: damaged });
    expect(wallsOf(opened).gate?.isOpen).toBe(true);
    expect(wallsOf(opened).health?.['gate']).toBe(2);
    const consumed = read({ type: 'consumed', item: gate.item });
    expect(changeGate({ ...command, locations: consumed })).toBe(consumed);
    expect(changeGate({ ...command, type: 'build-gate', locations: consumed })).toBe(consumed);

    const replacement = plank(12);
    const rebuilt = changeGate({
        ...command,
        type: 'build-gate',
        itemId: replacement.itemId,
        locations: [
            ...consumed,
            { type: 'container', item: replacement, playerId, cell: { column: 0, row: 0 } },
        ],
    });
    expect(wallsOf(rebuilt).gate?.itemId).toBe(replacement.itemId);
    expect(wallsOf(rebuilt).health?.['gate']).toBe(4);
    expect(changeGate({ ...command, locations: rebuilt })).toBe(rebuilt);

    for (const durability of [-1, 0, 1.5, 5, null, '2'])
        expect(() => read({ ...gate, item: { ...gate.item, durability } })).toThrow('invalid item');
    expect(() => read({ type: 'consumed', item: { ...gate.item, durability: 1 } })).toThrow(
        'invalid item',
    );
});
