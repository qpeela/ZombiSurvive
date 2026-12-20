import { type BaseSite, baseSites, initialGroundItem } from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import {
    firearmVersion,
    inventoryVersion,
    isBuildBedCommand,
    isBuildRoofCommand,
    isDiscardPlankCommand,
    isDismantleBaseCommand,
    isRepairFenceCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    advanceWetness,
    buildBed,
    buildRoof,
    buildWall,
    builtOrRepairedSections,
    changeGate,
    discardPlank,
    dismantleBase,
    hearNoise,
    installedWalls,
    isPositionVisible,
    movementStepSeconds,
    nearbyWallSections,
    planDismantling,
    playerInventory,
    type Pursuer,
    repairFence,
    resolveMovement,
    stepFenceAttacks,
    stepNoiseInvestigation,
    stepZombie,
    tracePistolShot,
    wallObstacles,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import {
    bedAction,
    dismantlingAction,
    fenceRepair,
    roofAssembly,
} from '../../apps/client/src/base-site.ts';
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

const spare = {
    type: 'container' as const,
    playerId,
    item: plank(12),
    cell: { column: 0, row: 0 },
};

const roofBoards = [spare, { ...spare, item: plank(13), cell: { column: 2, row: 0 } }];
const plankIds = roofBoards.map(board => board.item.itemId);

test('roof commands require a revision and a real pair, older hosts do not offer them', () => {
    const movement = snapshot(mill.position);
    const walls = wallsOf(fence(mill));
    const boards = roofBoards.map(({ item, cell }) => ({ ...item, cell }));
    const input = { boards, baseRevision: 0, walls };
    const command = { ...roofAssembly(input)?.command, inventoryVersion, protocolVersion };
    expect(isBuildRoofCommand(command)).toBe(true);
    for (const invalid of [
        { baseRevision: undefined },
        { baseRevision: -1 },
        { siteId: '' },
        { plankIds: [] },
        { plankIds: ['one', 'one'] },
        { inventoryVersion: 0 },
    ])
        expect(isBuildRoofCommand({ ...command, ...invalid })).toBe(false);

    const baseWalls = { siteId, sectionIds: walls.sectionIds, gate: null };
    expect(roofAssembly({ ...input, walls: baseWalls })).toBeUndefined();
    expect(roofAssembly({ ...input, boards: boards.slice(1) })?.reason).toContain('2 доски');
    expect(readMovementSnapshot({ ...movement, baseWalls })?.baseWalls).toEqual(baseWalls);
    const read = (hasRoof: unknown) =>
        readMovementSnapshot({ ...movement, baseWalls: { ...walls, hasRoof } });
    expect(read(true)?.baseWalls?.hasRoof).toBe(true);
    expect(read(false)?.baseWalls?.hasRoof).toBe(false);
    expect(read(1)).toBeNull();
});

test.each(baseSites)(
    'the roof at $id costs two owned boards, dries to the threshold and comes off first',
    site => {
        const { id: siteId, position } = site;
        const at = (offset: number) => ({ ...position, yMeters: position.yMeters + offset });
        const locations = [...fence(site), ...roofBoards];
        const player = snapshot(at(1.5)).player;
        const input = { locations, player, siteId, plankIds };
        for (const invalid of [
            { player: snapshot(at(1.51)).player },
            { player: { ...player, playerId: 'other' } },
            { siteId: 'other' },
            { plankIds: [spare.item.itemId, 'gone'] },
            { plankIds: [spare.item.itemId, spare.item.itemId] },
        ])
            expect(buildRoof({ ...input, ...invalid })).toBe(locations);

        const covered = buildRoof(input);
        const walls = wallsOf(covered);
        expect(walls.hasRoof).toBe(true);
        expect(playerInventory(covered, playerId)).toEqual([]);
        expect(buildRoof({ ...input, locations: covered })).toBe(covered);
        const shelter = { ...input, locations: covered };
        for (const sectionId of ['foundation', 'gate']) {
            expect(dismantleBase({ ...shelter, sectionId })).toBe(covered);
        }

        const gate = walls.gate;
        if (!gate) throw new Error('Missing gate');
        const opened = changeGate({
            ...shelter,
            ...gate,
            type: 'open-gate',
            chunks: [],
            corpses: [],
            zombies: [],
        });
        expect(wallsOf(opened).gate?.isOpen).toBe(true);
        const weather = { wetnessMs: 12000, elapsedWorldMs: 3000, weather: 'rain' } as const;
        for (const baseWalls of [walls, wallsOf(opened)]) {
            const wetness = (offset: number) =>
                advanceWetness({ ...weather, baseWalls, position: at(offset) });
            expect(wetness(-4.001)).toBe(15000);
            expect(wetness(-4)).toBe(6000);
            expect(wetness(-1)).toBe(6000);
            expect(wetness(0)).toBe(6000);
            expect(wetness(0.001)).toBe(15000);
            for (const side of [-1, 1]) {
                const edge = (distance: number) => ({
                    ...at(-2),
                    xMeters: position.xMeters + side * distance,
                });
                expect(advanceWetness({ ...weather, baseWalls, position: edge(3) })).toBe(6000);
                expect(advanceWetness({ ...weather, baseWalls, position: edge(3.001) })).toBe(
                    15000,
                );
            }
        }

        const removed = dismantleBase({ ...shelter, sectionId: 'roof' });
        expect(wallsOf(removed)).toEqual(wallsOf(locations));
        expect(playerInventory(removed, playerId)).toEqual([{ ...spare.item, cell: spare.cell }]);
        expect(removed).toContainEqual({ type: 'consumed', item: plank(13) });
        expect(buildRoof({ ...input, locations: removed })).toBe(removed);
        expect(dismantleBase({ ...shelter, locations: removed, sectionId: 'roof' })).toBe(removed);
    },
);

test.each(baseSites)(
    'losing any support at $id disables shelter until that part is rebuilt',
    site => {
        const { id: siteId, position } = site;
        const player = snapshot({ ...position, yMeters: position.yMeters - 1 }).player;
        const locations = [...fence(site), ...roofBoards];
        const input = { player, locations, siteId, plankIds };
        const replacement = { ...spare, item: plank(14) };
        const covered = [...buildRoof(input), replacement];
        const wetness = (rows: readonly ItemLocation[]) =>
            advanceWetness({
                baseWalls: wallsOf(rows),
                wetnessMs: 6000,
                elapsedWorldMs: 3000,
                position: player.position,
                weather: 'rain',
            });
        for (const section of site.sections) {
            const sectionId = section.isEntrance ? 'gate' : section.id;
            const target = locations.find(row =>
                row.type === 'gate'
                    ? section.isEntrance
                    : row.type === 'wall' && row.sectionId === sectionId,
            );
            if (!target) throw new Error('Missing support');
            const incomplete = locations.filter(row => row !== target);
            expect(buildRoof({ ...input, locations: incomplete })).toBe(incomplete);

            const position = section.position;
            const offset =
                section.side === 'west' || section.side === 'east' ? 'xMeters' : 'yMeters';
            const builder = snapshot({ ...position, [offset]: position[offset] + 1 }).player;
            const request = { siteId, player: builder, sectionId, locations: covered };
            expect(dismantleBase(request)).toBe(covered);

            let rows: readonly ItemLocation[] = covered;
            for (let hit = 0; hit < 4; hit++) {
                expect(wetness(rows)).toBe(0);
                rows = stepFenceAttacks({
                    locations: rows,
                    zombies: [
                        { zombieId, position, targetPlayerId: null, fenceContact: sectionId },
                    ],
                    windups: new Map([[zombieId, { itemId: target.item.itemId, ticks: 19 }]]),
                }).locations;
            }
            expect(wallsOf(rows).hasRoof).toBe(true);
            expect(wetness(rows)).toBe(9000);
            const rebuild = {
                ...request,
                locations: rows,
                itemId: replacement.item.itemId,
                chunks: [],
                corpses: [],
                zombies: [],
            };
            const rebuilt = section.isEntrance
                ? changeGate({ ...rebuild, type: 'build-gate', revision: 0 })
                : buildWall(rebuild);
            expect(wetness(rebuilt)).toBe(0);
            expect(rebuilt.filter(row => row.type === 'roof').map(row => row.item.itemId)).toEqual(
                plankIds,
            );
            const removed = dismantleBase({ player, siteId, locations: rows, sectionId: 'roof' });
            expect(wallsOf(removed).hasRoof).toBe(false);
        }
    },
);

test.each(baseSites)(
    'build one bed under a supported roof at $id and recover just one board',
    site => {
        const { id: siteId, bedPosition } = site;
        const playerAt = (offset: number) =>
            snapshot({ ...bedPosition, xMeters: bedPosition.xMeters + offset }).player;
        const player = playerAt(1.5);
        const deck = [...fence(site), ...roofBoards];
        const roof = [14, 15].map(index => ({ type: 'roof' as const, item: plank(index), siteId }));
        const locations = [...deck, ...roof];
        const input = { locations, player, siteId, plankIds };
        const boards = playerInventory(locations, playerId);
        const walls = wallsOf(locations);
        const preview = { boards, items: boards, walls, isBedOccupied: false, baseRevision: 0 };
        const action = bedAction(preview);
        if (action?.kind !== 'build-bed') throw new Error('Missing build action');
        const command = { ...action.command, protocolVersion, inventoryVersion };
        expect(isBuildBedCommand(command)).toBe(true);
        expect(isBuildBedCommand({ ...command, baseRevision: undefined })).toBe(false);
        expect(isBuildBedCommand({ ...command, plankIds: [plankIds[0], plankIds[0]] })).toBe(false);
        expect(
            bedAction({ ...preview, walls: { siteId, sectionIds: [], hasRoof: true } }),
        ).toBeUndefined();
        expect(
            readMovementSnapshot({ ...snapshot(bedPosition), baseWalls: { ...walls, hasBed: 1 } }),
        ).toBeNull();
        expect(buildBed({ ...input, locations: deck })).toBe(deck);
        for (const type of ['wall', 'gate']) {
            const breach = locations.filter(row => row.type !== type);
            expect(buildBed({ ...input, locations: breach })).toBe(breach);
        }

        for (const invalid of [
            { player: playerAt(1.501) },
            { player: { ...player, playerId: 'other' } },
            { siteId: 'another-site' },
            { plankIds: [spare.item.itemId] },
            { plankIds: [spare.item.itemId, 'missing'] },
        ])
            expect(buildBed({ ...input, ...invalid })).toBe(locations);

        const built = buildBed(input);
        const installed = wallsOf(built);
        expect(
            readMovementSnapshot({ ...snapshot(bedPosition), baseWalls: installed })?.baseWalls
                ?.hasBed,
        ).toBe(true);
        expect(playerInventory(built, playerId)).toEqual([]);
        expect(buildBed({ ...input, locations: built })).toBe(built);
        const removal = { player, siteId, sectionId: 'bed', locations: built };
        expect(dismantleBase({ ...removal, player: playerAt(1.501) })).toBe(built);
        expect(dismantleBase({ ...removal, isBedOccupied: true })).toBe(built);
        const uncovered = built.filter(row => row.type === 'foundation' || row.type === 'bed');
        expect(
            planDismantling({ walls: wallsOf(uncovered), sectionId: 'foundation', items: [] }),
        ).toMatchObject({ blocked: 'bed' });
        const after = dismantleBase({ ...removal, locations: uncovered });
        expect(wallsOf(after).hasBed).toBe(false);
        expect(playerInventory(after, playerId)).toEqual([{ ...spare.item, cell: spare.cell }]);
        expect(after).toContainEqual({ type: 'consumed', item: plank(13) });
        expect(dismantleBase({ ...removal, locations: after })).toBe(after);
    },
);

test.each(['roof', 'bed'])(
    'saved %s requires a single deck and two distinct world boards even after a breach',
    type => {
        const base = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
        const deck = fence(mill).slice(0, 2);
        const parts = roofBoards.map(({ item }) => ({ type, siteId, item }));
        const read = (parts: unknown[]) =>
            readSavedItems(JSON.stringify([...base, ...parts]), playerId);
        expect(read([...deck, ...parts])).toEqual([...base, ...deck, ...parts]);
        for (const invalid of [
            parts,
            [...deck, parts[0], parts[0]],
            [...deck, parts[0], { type: 'consumed', item: plank(13) }],
            [...deck, parts[0], { ...parts[1], playerId }],
            [...deck, parts[0], { ...parts[1], siteId: baseSites[1].id }],
            [...deck, parts[0], { ...parts[1], item: { ...plank(13), durability: 2 } }],
        ])
            expect(() => read(invalid)).toThrow('invalid item');
    },
);

test.each(baseSites)(
    'each damaged part at $id can be repaired from either side without changing its neighbours',
    site => {
        const stock = [...fence(site), spare];
        for (const section of site.sections) {
            const sectionId = section.isEntrance ? 'gate' : section.id;
            const target = stock.find(row =>
                section.isEntrance
                    ? row.type === 'gate'
                    : row.type === 'wall' && row.sectionId === sectionId,
            );
            if (target?.type !== 'wall' && target?.type !== 'gate') throw new Error('Missing part');

            const damaged = { ...target, item: { ...target.item, durability: 2 } };
            const locations = stock.map(row => (row === target ? damaged : row));
            const walls = wallsOf(locations);
            const command = fenceRepair({ walls, section, plankId: spare.item.itemId });
            if (!command) throw new Error('Missing repair');
            expect(isRepairFenceCommand({ ...command, inventoryVersion, protocolVersion })).toBe(
                true,
            );
            expect(fenceRepair({ walls, section, plankId: undefined })).toBeNull();
            const vertical = section.side === 'west' || section.side === 'east';
            for (const side of [-1, 1]) {
                const player = snapshot({
                    xMeters: section.position.xMeters + (vertical ? 1.5 * side : 0),
                    yMeters: section.position.yMeters + (vertical ? 0 : 1.5 * side),
                }).player;
                const repaired = repairFence({ ...command, player, locations });
                expect(wallsOf(repaired).health?.[sectionId]).toBe(4);
                expect(repaired).toContainEqual({ ...target, item: spare.item });
                expect(
                    repaired.filter(
                        row =>
                            row.item.itemId !== spare.item.itemId &&
                            row.item.itemId !== target.item.itemId,
                    ),
                ).toEqual(stock.filter(row => row !== target && row !== spare));
                expect(repaired).toContainEqual({ type: 'consumed', item: target.item });
                expect(repaired.filter(row => row.type === 'container')).toEqual([]);
                expect(repairFence({ ...command, player, locations: repaired })).toBe(repaired);
            }
        }
    },
);

test('repair cannot rebuild a breach or spend a spare on another board at the same slot and health', () => {
    const sectionId = 'north-1';
    const target = fence(mill).find(row => row.type === 'wall' && row.sectionId === sectionId);
    if (target?.type !== 'wall') throw new Error('Missing wall');
    const second = { ...spare, item: plank(13), cell: { column: 2, row: 0 } };
    const stock = [...fence(mill), spare, second];
    const weaken = (row: ItemLocation) => {
        if (row.type !== 'wall' || row.sectionId !== sectionId) return row;

        return { ...row, item: { ...row.item, durability: 1 } };
    };
    const locations = stock.map(weaken);
    const player = snapshot({ xMeters: -61, yMeters: 49 }).player;
    const targetId = target.item.itemId;
    const command = {
        siteId,
        sectionId,
        player,
        targetId,
        itemId: spare.item.itemId,
        durability: 1,
    };
    for (const invalid of [
        { itemId: 'missing' },
        { itemId: plank(1).itemId },
        { siteId: baseSites[1].id },
        { sectionId: 'north-0' },
        { targetId: plank(2).itemId },
        { durability: 2 },
        { player: { ...player, playerId: 'other' } },
        { player: snapshot({ xMeters: -61, yMeters: 49.501 }).player },
    ])
        expect(repairFence({ ...command, ...invalid, locations })).toBe(locations);
    expect(repairFence({ ...command, locations: stock, durability: 4 })).toBe(stock);

    const breach = stepFenceAttacks({
        locations,
        zombies: [
            { zombieId, position: player.position, targetPlayerId: null, fenceContact: sectionId },
        ],
        windups: new Map([[zombieId, { itemId: targetId, ticks: 19 }]]),
    }).locations;
    expect(wallsOf(breach).sectionIds).not.toContain(sectionId);
    expect(repairFence({ ...command, locations: breach })).toBe(breach);

    const rebuilt = buildWall({
        ...command,
        locations: breach,
        itemId: second.item.itemId,
        chunks: [],
        zombies: [],
        corpses: [],
    });
    expect(wallsOf(rebuilt).health?.[sectionId]).toBe(4);
    const replacement = rebuilt.map(weaken);
    expect(repairFence({ ...command, locations: replacement })).toBe(replacement);
    const repaired = repairFence({ ...command, locations, itemId: second.item.itemId }).map(weaken);
    expect(repairFence({ ...command, locations: repaired })).toBe(repaired);
});

test('the client validates repair targets, copies the board IDs and only offers repairs on a supporting host', () => {
    const movement = snapshot(mill.position);
    const section = mill.sections.find(slot => slot.isEntrance);
    if (section === undefined) throw new Error('Missing entrance');
    const gate = { itemId: 'gate-plank', revision: 3, isOpen: true };
    const baseWalls = { siteId, sectionIds: ['north-1'], gate, health: { gate: 1, 'north-1': 4 } };
    const read = (damagedPlanks: unknown) =>
        readMovementSnapshot({ ...movement, baseWalls: { ...baseWalls, damagedPlanks } });
    const plankId = spare.item.itemId;
    expect(read(undefined)?.baseWalls).toEqual(baseWalls);
    expect(fenceRepair({ walls: baseWalls, section, plankId })).toBeUndefined();
    const valid = { gate: gate.itemId };
    for (const invalid of [
        null,
        [],
        {},
        { gate: 'wrong' },
        { ...valid, 'north-1': 'full' },
        { ...valid, missing: 'id' },
    ])
        expect(read(invalid)).toBeNull();

    const walls = read(valid)?.baseWalls;
    if (walls === undefined) throw new Error('Missing walls');
    valid.gate = 'changed';
    const command = {
        ...fenceRepair({ walls, section, plankId }),
        protocolVersion,
        inventoryVersion,
    };
    expect(command).toMatchObject({
        targetId: gate.itemId,
        itemId: plankId,
        gateRevision: 3,
        durability: 1,
    });
    expect(isRepairFenceCommand(command)).toBe(true);
    for (const invalid of [
        { type: 'build-wall' },
        { protocolVersion: 0 },
        { inventoryVersion: 0 },
        { itemId: gate.itemId },
        { targetId: ' ' },
        { sectionId: '' },
        { siteId: 1 },
        { durability: 0 },
        { durability: 1.5 },
        { gateRevision: undefined },
        { gateRevision: -1 },
    ])
        expect(isRepairFenceCommand({ ...command, ...invalid })).toBe(false);
});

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

test.each(baseSites)('work on either face of every part at $id attracts without damage', site => {
    const walls = wallsOf(fence(site));
    const obstacles = wallObstacles(walls);
    for (const section of site.sections) {
        const key = section.isEntrance ? 'gate' : section.id;
        const damaged = { ...walls, health: { ...walls.health, [key]: 2 } };
        expect(builtOrRepairedSections({ previous: walls, current: damaged })).toEqual([]);
        expect(builtOrRepairedSections({ previous: damaged, current: walls })).toEqual([section]);

        const source = { kind: 'construction' as const, section };
        const { xMeters, yMeters } = section.position;
        const isVertical = section.side === 'west' || section.side === 'east';
        const offset = (meters: number) => ({
            xMeters: isVertical ? xMeters + meters : xMeters,
            yMeters: isVertical ? yMeters : yMeters + meters,
        });
        for (const sign of [-1, 1]) {
            const position = offset(sign * 1.5);
            const heard = hearNoise({ source, position, noiseTick: 0, tick: 0 });
            if (heard === null) throw new Error('Missing construction noise');

            let zombie: Pursuer = { zombieId, position, targetPlayerId: null };
            for (let tick = 1; tick <= 40; tick++) {
                zombie = stepNoiseInvestigation({
                    zombie,
                    heard,
                    tick,
                    obstacles,
                    stepSeconds: movementStepSeconds,
                });
            }

            const face = offset(sign * 0.55);
            expect(zombie.position.xMeters).toBeCloseTo(face.xMeters);
            expect(zombie.position.yMeters).toBeCloseTo(face.yMeters);
            expect(zombie.targetPlayerId).toBeNull();
            expect(zombie.fenceContact).toBeUndefined();
        }
    }
});

test('construction reaches 12 m from the gate, expires at 160 ticks and leaves farther routes alone', () => {
    const section = mill.sections.find(slot => slot.isEntrance);
    if (section === undefined) throw new Error('Missing gate');
    const source = { kind: 'construction' as const, section };
    const onEdge = { xMeters: -61, yMeters: 64 };
    const outside = { ...onEdge, yMeters: 64.001 };
    const input = { source, position: onEdge, noiseTick: 5, tick: 164 };
    expect(hearNoise(input)).toMatchObject({ position: mill.position, expiresAtTick: 165 });
    expect(hearNoise({ ...input, tick: 165 })).toBeNull();
    expect(hearNoise({ ...input, position: outside })).toBeNull();

    const host = new LocalWorldZombie(
        new Map(),
        new Map([
            ['near', onEdge],
            ['far', outside],
        ]),
    );
    const walls = wallsOf(fence(mill));
    const step = (player: WorldPosition) =>
        host.step(new Map([['tab', snapshot(player)]]), undefined, undefined, walls);
    const hidden = { xMeters: -61, yMeters: 51 };
    step(hidden);
    host.hearShot({
        type: 'shot-action',
        protocolVersion,
        firearmVersion,
        worldId: 'world',
        playerId,
        itemId: 'pistol',
        weaponRevision: 1,
        tick: 1,
        origin: { xMeters: -61, yMeters: 70 },
        impact: { outcome: 'miss', position: mill.position },
    });
    host.hearConstruction(section);
    const { zombies } = step(hidden);
    const near = zombies.find(zombie => zombie.zombieId === 'near');
    expect(near?.position.yMeters).toBeLessThan(onEdge.yMeters);
    expect(zombies.find(zombie => zombie.zombieId === 'far')?.position.yMeters).toBeGreaterThan(
        outside.yMeters,
    );

    const visible = { xMeters: -63, yMeters: 65 };
    const chasing = step(visible).zombies.find(zombie => zombie.zombieId === 'near');
    expect(chasing?.targetPlayerId).toBe(playerId);
    expect(chasing?.position.xMeters).toBeLessThan(onEdge.xMeters);
    host.hearConstruction(section);
    const searching = step(hidden).zombies.find(zombie => zombie.zombieId === 'near');
    expect(searching?.lastSeen?.position).toEqual(visible);
    host.step(new Map());
    step(hidden);
    const returned = host.shotTargets().find(zombie => zombie.zombieId === 'near');
    expect(returned?.position).toEqual(searching?.position);
});

test('a listener goes around a sealed house to reach the gate without starting a swing', () => {
    const section = mill.sections.find(slot => slot.isEntrance);
    if (section === undefined) throw new Error('Missing gate');
    const start = { xMeters: -63, yMeters: 47 };
    const host = new LocalWorldZombie(new Map(), new Map([[zombieId, start]]));
    const locations = fence(mill);
    const walls = wallsOf(locations);
    const sessions = new Map([['tab', snapshot(mill.bedPosition)]]);
    const step = () => host.step(sessions, undefined, undefined, walls);
    step();
    host.hearConstruction(section);
    let state: FenceState = { locations, windups: new Map() };
    for (let tick = 0; tick < 200; tick++) {
        const { zombies } = step();
        state = stepFenceAttacks({ ...state, zombies });
        expect(state.windups.size).toBe(0);
    }

    expect(state.locations).toBe(locations);
    const listener = host.shotTargets().find(zombie => zombie.zombieId === zombieId);
    expect(listener?.targetPlayerId).toBeNull();
    expect(listener?.position.xMeters).toBeCloseTo(-61);
    expect(listener?.position.yMeters).toBeCloseTo(52.55);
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
    const withRadius = (constructionNoiseRadiusMeters: unknown) =>
        readMovementSnapshot({
            ...movement,
            baseWalls: { ...walls, constructionNoiseRadiusMeters },
        });
    expect(withRadius(14)?.baseWalls?.constructionNoiseRadiusMeters).toBe(14);
    for (const invalid of [null, 0, -1, 0.1, '12', Infinity])
        expect(withRadius(invalid)).toBeNull();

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
    const stock = [...opened, spare];
    const repair = {
        player: command.player,
        locations: stock,
        siteId,
        sectionId: 'gate',
        targetId: command.itemId,
        itemId: spare.item.itemId,
        durability: 2,
    };
    expect(repairFence({ ...repair, gateRevision: 0 })).toBe(stock);
    const repaired = wallsOf(repairFence({ ...repair, gateRevision: 1 }));
    expect(repaired.gate).toEqual({ itemId: spare.item.itemId, isOpen: true, revision: 1 });
    expect(repaired.health?.['gate']).toBe(4);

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

test.each(baseSites)('salvage only the selected board on either face at $id', site => {
    const locations = fence(site);
    const walls = wallsOf(locations);
    for (const [index, section] of site.sections.entries()) {
        const input = { walls, section, items: [] };
        expect(dismantlingAction({ ...input, baseRevision: undefined })).toBeUndefined();
        const action = dismantlingAction({ ...input, baseRevision: 0 });
        if (action === undefined) throw new Error('Missing dismantle action');
        const { command } = action;
        expect(isDismantleBaseCommand({ ...command, inventoryVersion, protocolVersion })).toBe(
            true,
        );
        expect(action.disabled).toBe(false);
        const vertical = section.side === 'west' || section.side === 'east';
        for (const offset of [-1.5, 1.5]) {
            const player = snapshot({
                xMeters: section.position.xMeters + (vertical ? offset : 0),
                yMeters: section.position.yMeters + (vertical ? 0 : offset),
            }).player;
            const after = dismantleBase({ ...command, player, locations });
            const board = plank(index + 2);
            expect(playerInventory(after, playerId)).toEqual([
                { ...board, cell: { column: 0, row: 0 } },
            ]);
            expect(wallObstacles(wallsOf(after))).toHaveLength(9);
            expect(after.filter(row => row.type !== 'container')).toEqual(
                locations.filter(row => row.item.itemId !== board.itemId),
            );
            expect(dismantleBase({ ...command, player, locations: after })).toBe(after);
        }
    }
});

test('reject malformed revisions, distant parts, another site and early deck removal', () => {
    const target = { siteId, sectionId: 'foundation', baseRevision: 0 };
    const envelope = { inventoryVersion, protocolVersion };
    const command = { ...envelope, ...target, type: 'dismantle-base' };
    const discard = {
        ...envelope,
        type: 'discard-plank',
        itemId: spare.item.itemId,
        baseRevision: 0,
    };
    expect(isDiscardPlankCommand(discard)).toBe(true);
    for (const invalid of [
        { baseRevision: undefined },
        { baseRevision: -1 },
        { baseRevision: 0.1 },
        { baseRevision: Number.MAX_SAFE_INTEGER + 1 },
        { protocolVersion: 0 },
        { inventoryVersion: 0 },
    ]) {
        expect(isDismantleBaseCommand({ ...command, ...invalid })).toBe(false);
        expect(isDiscardPlankCommand({ ...discard, ...invalid })).toBe(false);
    }
    expect(isDismantleBaseCommand({ ...command, siteId: '' })).toBe(false);
    expect(isDismantleBaseCommand({ ...command, sectionId: null })).toBe(false);
    expect(isDiscardPlankCommand({ ...discard, itemId: '' })).toBe(false);

    const full = fence(mill);
    const deck = full.filter(row => row.type === 'foundation');
    const player = snapshot(mill.position).player;
    const input = { ...target, player, locations: deck };
    for (const part of full.filter(row => row.type !== 'foundation')) {
        const locations = [...deck, part];
        expect(dismantleBase({ ...input, locations })).toBe(locations);
    }
    for (const change of [
        { player: snapshot({ xMeters: -61, yMeters: 53.501 }).player },
        { siteId: baseSites[1].id },
        { sectionId: 'gate' },
        { sectionId: 'south-1' },
        { sectionId: 'unknown' },
    ])
        expect(dismantleBase({ ...input, ...change })).toBe(deck);

    expect(dismantleBase({ ...input, locations: full, sectionId: 'north-0' })).toBe(full);
    expect(dismantleBase(input)).toEqual([
        { type: 'container', playerId, item: plank(0), cell: { column: 0, row: 0 } },
        { type: 'consumed', item: plank(1) },
    ]);
});

test('preserve the roof, bed, deck and gate on overweight or fragmented packs, never repair on removal', () => {
    const deck = fence(mill).filter(row => row.type === 'foundation');
    const player = snapshot({ ...mill.position, yMeters: mill.position.yMeters - 1 }).player;
    const gate = { type: 'gate' as const, siteId, isOpen: true, revision: 3, item: plank(2) };
    const fragmented = [0, 1, 2].flatMap(row =>
        [1, 3].map(column => ({
            ...spare,
            item: { kind: 'cloth' as const, itemId: `cloth-${String(row)}-${String(column)}` },
            cell: { column, row },
        })),
    );
    const heavy = [0, 1, 2].map(column => ({
        ...spare,
        item: { kind: 'crowbar' as const, itemId: `crowbar-${String(column)}` },
        cell: { column, row: 0 },
    }));
    const parts = {
        bed: [...deck, ...roofBoards.map(({ item }) => ({ type: 'bed' as const, item, siteId }))],
        foundation: deck,
        gate: [...deck, gate],
        roof: buildRoof({ siteId, player, locations: [...fence(mill), ...roofBoards], plankIds }),
    };
    for (const stock of [fragmented, heavy]) {
        for (const [sectionId, installed] of Object.entries(parts)) {
            const locations = [...stock, ...installed];
            const walls = wallsOf(locations);
            const items = playerInventory(locations, playerId);
            expect(planDismantling({ walls, sectionId, items })).toEqual({
                refund: 1,
                blocked: stock === fragmented ? 'space' : 'weight',
            });
            expect(dismantleBase({ player, locations, siteId, sectionId })).toBe(locations);
        }
    }

    const damaged = { ...gate, item: { ...gate.item, durability: 3 } };
    const locations = [...deck, ...heavy, damaged];
    const after = dismantleBase({ player, locations, siteId, sectionId: 'gate' });
    expect(after).toEqual([...deck, ...heavy, { type: 'consumed', item: gate.item }]);
    expect(discardPlank({ playerId, locations, itemId: gate.item.itemId })).toBe(locations);
    const packed = [...deck, spare];
    const itemId = spare.item.itemId;
    expect(discardPlank({ playerId: 'other', locations: packed, itemId })).toBe(packed);
    const discarded = discardPlank({ playerId, locations: packed, itemId });
    expect(discarded).toEqual([...deck, { type: 'consumed', item: spare.item }]);
    expect(discardPlank({ playerId, locations: discarded, itemId })).toBe(discarded);
});
