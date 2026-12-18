import { workshopDoor } from '@zombi-survive/content';
import { isWorkshopCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    changeDoor,
    isPositionVisible,
    movementStepSeconds,
    resolveMovement,
    stepDoorAttacks,
    stepZombie,
    tracePistolShot,
    useWindow,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

const outside = { xMeters: -65, yMeters: -5 };
const inside = { xMeters: -65, yMeters: -2 };
const open = {
    doorHealth: 4,
    doorOpen: true,
    doorRevision: 0,
    windowOpen: false,
    windowRevision: 0,
};
const close = { action: 'close-door', revision: 0 } as const;
const request = { workshop: open, command: close, player: outside, zombies: [] };
const closed = changeDoor(request);
const chunks = loadWorldChunks({ positions: [inside], previousChunks: [] });

test('both bodies block closing and duplicate or out of range requests cannot toggle a door', () => {
    expect(closed).toEqual({
        doorOpen: false,
        doorHealth: 4,
        doorRevision: 1,
        windowOpen: false,
        windowRevision: 0,
    });
    expect(changeDoor({ ...request, player: workshopDoor.position })).toBe(open);
    expect(changeDoor({ ...request, player: inside })).toBe(open);
    expect(changeDoor({ ...request, zombies: [{ xMeters: -63.3, yMeters: -4.3 }] })).toBe(open);
    expect(changeDoor({ ...request, workshop: closed })).toBe(closed);
    const reopened = changeDoor({
        ...request,
        workshop: closed,
        command: { action: 'open-door', revision: 1 },
    });
    expect(reopened.doorOpen).toBe(true);
    expect(changeDoor({ ...request, workshop: reopened })).toBe(reopened);
    const command = { ...close, type: 'workshop-action', protocolVersion };
    expect(isWorkshopCommand(command)).toBe(true);
    expect(isWorkshopCommand({ ...command, revision: -1 })).toBe(false);
    expect(isWorkshopCommand({ ...command, action: 'toggle' })).toBe(false);
});

test.each([open, closed])(
    'door open=$doorOpen governs traversal, detection, light and the first pistol intersection',
    workshop => {
        const obstacles = worldObstacles(chunks, workshop);
        const zombie = { position: inside, zombieId: 'guard', targetPlayerId: null };
        const player = {
            position: outside,
            playerId: 'solo',
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
            stamina: 1,
        };
        const sight = { observer: outside, target: inside, obstacles };
        expect(isPositionVisible({ ...sight, phase: 'day' })).toBe(workshop.doorOpen);
        expect(
            isPositionVisible({
                ...sight,
                observer: { ...outside, yMeters: -7 },
                phase: 'night',
                flashlight: { angleRadians: Math.PI / 2 },
            }),
        ).toBe(workshop.doorOpen);
        expect(resolveMovement(outside, inside, obstacles).yMeters).toBeCloseTo(
            workshop.doorOpen ? -2 : -4.55,
        );
        expect(resolveMovement(inside, outside, obstacles).yMeters).toBeCloseTo(
            workshop.doorOpen ? -5 : -3.45,
        );
        expect(
            stepZombie({ zombie, players: [player], obstacles, stepSeconds: movementStepSeconds })
                .targetPlayerId,
        ).toBe(workshop.doorOpen ? 'solo' : null);
        const hit = tracePistolShot({
            origin: outside,
            aim: { x: 0, y: 1 },
            zombies: [zombie],
            obstacles,
        });
        expect(hit?.zombie).toBe(workshop.doorOpen ? zombie : null);
        if (!workshop.doorOpen) expect(hit?.position.yMeters).toBeCloseTo(-4.2);
    },
);

const yard = { xMeters: -60, yMeters: 6.25 };
const room = { xMeters: -60, yMeters: 4.25 };
test.each([true, false])(
    'window open=%s passes light and sight but always stops bodies',
    windowOpen => {
        const obstacles = worldObstacles(chunks, { ...closed, windowOpen });
        expect(isPositionVisible({ observer: yard, target: room, phase: 'day', obstacles })).toBe(
            true,
        );
        expect(
            isPositionVisible({
                observer: yard,
                target: { ...room, yMeters: 0 },
                phase: 'night',
                obstacles,
                flashlight: { angleRadians: -Math.PI / 2 },
            }),
        ).toBe(true);
        expect(resolveMovement(yard, room, obstacles).yMeters).toBeCloseTo(5.8);
        expect(resolveMovement(room, yard, obstacles).yMeters).toBeCloseTo(4.7);
        const zombie = { position: room, zombieId: 'guard', targetPlayerId: null };
        const player = {
            position: yard,
            playerId: 'solo',
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
            stamina: 1,
        };
        const next = stepZombie({
            zombie,
            players: [player],
            obstacles,
            stepSeconds: movementStepSeconds,
        });
        expect(next.targetPlayerId).toBe('solo');
        expect(
            tracePistolShot({ origin: yard, aim: { x: 0, y: -1 }, zombies: [zombie], obstacles })
                ?.zombie,
        ).toBe(windowOpen ? zombie : null);
    },
);

test('climbing requires an open window, correct approach, current revision and empty landing area', () => {
    const initial = {
        workshop: closed,
        player: yard,
        zombies: [],
        obstacles: worldObstacles(chunks, closed),
    };
    const openCommand = { action: 'open-window', revision: 0 } as const;
    expect(useWindow({ ...initial, command: { action: 'climb-in', revision: 0 } })).toEqual({
        workshop: closed,
    });
    expect(useWindow({ ...initial, command: openCommand, player: inside })).toEqual({
        workshop: closed,
    });
    const { workshop } = useWindow({ ...initial, command: openCommand });
    const attempt = { ...initial, workshop, command: { action: 'climb-in', revision: 1 } as const };
    expect(useWindow({ ...attempt, command: openCommand })).toEqual({ workshop });
    expect(useWindow({ ...attempt, player: room })).toEqual({ workshop });
    expect(useWindow({ ...attempt, player: { xMeters: -59, yMeters: 5.8 } })).toEqual({ workshop });
    expect(useWindow({ ...attempt, zombies: [{ ...room, xMeters: -60.6 }] })).toEqual({ workshop });
    const wall = {
        id: 'block',
        minXMeters: -60.2,
        maxXMeters: -59.9,
        minYMeters: 4,
        maxYMeters: 4.5,
    };
    expect(useWindow({ ...attempt, obstacles: [wall] })).toEqual({ workshop });
    const crossed = useWindow(attempt);
    expect(crossed.destination).toEqual(room);
    expect(crossed.workshop.doorOpen).toBe(false);
    expect(useWindow({ ...attempt, workshop: crossed.workshop })).toEqual({
        workshop: crossed.workshop,
    });
    expect(
        useWindow({
            ...attempt,
            workshop: crossed.workshop,
            player: room,
            command: { action: 'climb-out', revision: 2 },
        }).destination,
    ).toEqual(yard);
});

test('a pursuer reaches the door, strikes only on full intervals and passes through after four hits', () => {
    const player = {
        position: inside,
        playerId: 'solo',
        isExhausted: false,
        isSneaking: false,
        noiseRadiusMeters: 0,
        stamina: 1,
    };
    let zombie = stepZombie({
        zombie: { zombieId: 'guard', position: outside, targetPlayerId: null },
        players: [player],
        obstacles: worldObstacles(chunks, open),
        stepSeconds: movementStepSeconds,
    });
    expect(zombie.targetPlayerId).toBe('solo');
    let workshop = closed;
    let windups: ReadonlyMap<string, number> = new Map();
    const tick = () => {
        const obstacles = worldObstacles(chunks, workshop);
        zombie = stepZombie({
            zombie,
            players: [player],
            obstacles,
            stepSeconds: movementStepSeconds,
        });
        const result = stepDoorAttacks({
            workshop,
            windups,
            zombies: [zombie],
            playerId: player.playerId,
            player: outside, // The live position must not steer a search.
            obstacles,
        });
        workshop = result.workshop;
        windups = result.windups;
    };
    for (let i = 0; i < 20 && windups.size === 0; i++) tick();
    expect(zombie.position.yMeters).toBeCloseTo(-4.55);
    expect(windups.get('guard')).toBe(1);
    for (let contactTicks = 2; contactTicks <= 80; contactTicks++) {
        tick();
        expect(workshop.doorHealth).toBe(4 - Math.floor(contactTicks / 20));
        expect(workshop.doorOpen).toBe(contactTicks === 80);
        expect(zombie.position.yMeters).toBeCloseTo(-4.55);
    }
    expect(windups.size).toBe(0);
    expect(
        changeDoor({
            ...request,
            workshop,
            command: { ...close, revision: workshop.doorRevision },
        }),
    ).toBe(workshop);
    expect(resolveMovement(outside, inside, worldObstacles(chunks, workshop))).toEqual(inside);
    for (let i = 0; i < 20; i++) tick();
    expect(zombie.position.yMeters).toBeGreaterThan(-3.45);
});

test('opening, lost pursuit, leaving contact and unloading each cancel the windup', () => {
    const zombie = {
        zombieId: 'guard',
        position: { ...outside, yMeters: -4.55 },
        targetPlayerId: 'solo',
    };
    const input = {
        workshop: closed,
        windups: new Map([['guard', 19]]),
        zombies: [zombie],
        player: inside,
        playerId: 'solo',
        obstacles: worldObstacles(chunks, closed),
    };
    for (const partial of [
        { workshop: open },
        { zombies: [] },
        { playerId: 'other' },
        { zombies: [{ ...zombie, position: outside }] },
        { player: { ...outside, yMeters: -7 } },
    ]) {
        const result = stepDoorAttacks({ ...input, ...partial });
        expect(result.workshop.doorHealth).toBe(4);
        expect(result.windups.size).toBe(0);
    }
    const result = stepDoorAttacks(input);
    expect(result.workshop.doorHealth).toBe(3);
    const reopened = changeDoor({
        ...request,
        workshop: result.workshop,
        command: { action: 'open-door', revision: 1 },
    });
    expect(reopened.doorHealth).toBe(3);
    expect(reopened.doorOpen).toBe(true);
});

test('one inside kit protects a closed door, leaves the window usable and cannot be reclaimed', () => {
    const player = { ...inside, yMeters: -3 };
    const command = { action: 'install-barricade', revision: 1 } as const;
    const input = { ...request, player, workshop: closed, command };
    expect(changeDoor({ ...input, player: outside })).toBe(closed);
    expect(changeDoor({ ...input, player: inside })).toBe(closed);
    expect(changeDoor({ ...input, workshop: open, command: { ...command, revision: 0 } })).toBe(
        open,
    );
    const workshop = changeDoor(input);
    expect(workshop.barricadeHealth).toBe(6);
    expect(changeDoor({ ...input, workshop })).toBe(workshop);
    expect(changeDoor({ ...input, workshop, command: { action: 'open-door', revision: 2 } })).toBe(
        workshop,
    );
    const remove = {
        ...input,
        workshop,
        command: { action: 'remove-barricade', revision: 2 } as const,
    };
    expect(changeDoor({ ...remove, player: outside })).toBe(workshop);
    const spent = changeDoor(remove);
    expect(spent.barricadeHealth).toBe(0);
    expect(changeDoor({ ...input, workshop: spent, command: { ...command, revision: 3 } })).toBe(
        spent,
    );
    expect(
        changeDoor({ ...input, workshop: spent, command: { action: 'open-door', revision: 3 } })
            .doorOpen,
    ).toBe(true);
    const escape = { ...workshop, windowOpen: true };
    expect(
        useWindow({
            workshop: escape,
            player: { xMeters: -60, yMeters: 4.25 },
            zombies: [],
            obstacles: worldObstacles(chunks, escape),
            command: { action: 'climb-out', revision: 0 },
        }).destination?.yMeters,
    ).toBeGreaterThan(5);
});

test('six hits break only the barricade, then the original damaged door takes hits', () => {
    let workshop = { ...closed, doorHealth: 2, barricadeHealth: 6 };
    for (let i = 1; i <= 7; i++) {
        const result = stepDoorAttacks({
            workshop,
            windups: new Map([['guard', 19]]),
            zombies: [
                {
                    zombieId: 'guard',
                    position: { ...outside, yMeters: -4.55 },
                    targetPlayerId: 'solo',
                },
            ],
            player: inside,
            playerId: 'solo',
            obstacles: worldObstacles(chunks, workshop),
        });
        expect(result.workshop.barricadeHealth).toBe(Math.max(0, 6 - i));
        expect(result.workshop.doorHealth).toBe(i === 7 ? 1 : 2);
        workshop = { ...result.workshop, barricadeHealth: result.workshop.barricadeHealth ?? -1 };
    }
});

test.each([true, false])(
    'a curtain interrupts pursuit and sight independently of pane open=%s',
    windowOpen => {
        const workshop = { ...closed, windowOpen };
        const command = { action: 'close-curtain', revision: 0 } as const;
        const input = {
            workshop,
            command,
            player: room,
            zombies: [],
            obstacles: worldObstacles(chunks, workshop),
        };
        const player = {
            position: room,
            playerId: 'solo',
            isExhausted: false,
            isSneaking: false,
            noiseRadiusMeters: 0,
            stamina: 1,
        };
        const visible = stepZombie({
            zombie: { zombieId: 'guard', position: yard, targetPlayerId: null },
            players: [player],
            obstacles: input.obstacles,
            stepSeconds: movementStepSeconds,
        });
        expect(visible.targetPlayerId).toBe('solo');
        expect(useWindow({ ...input, player: outside }).workshop).toBe(workshop);
        const drawn = useWindow(input).workshop;
        expect(drawn).toMatchObject({ curtainClosed: true, windowOpen, windowRevision: 1 });
        expect(useWindow({ ...input, workshop: drawn }).workshop).toBe(drawn);
        const obstacles = worldObstacles(chunks, drawn);
        expect(isPositionVisible({ observer: yard, target: room, phase: 'day', obstacles })).toBe(
            false,
        );
        expect(
            isPositionVisible({
                observer: room,
                target: yard,
                phase: 'night',
                obstacles,
                flashlight: { angleRadians: Math.PI / 2 },
            }),
        ).toBe(false);
        const search = stepZombie({
            zombie: visible,
            players: [player],
            obstacles,
            stepSeconds: movementStepSeconds,
        });
        expect(search.targetPlayerId).toBeNull();
        expect(search.lastSeen?.position).toEqual(room);
        expect(
            tracePistolShot({ origin: room, aim: { x: 0, y: 1 }, zombies: [search], obstacles })
                ?.zombie,
        ).toBe(windowOpen ? search : null);
        const reopened = useWindow({
            ...input,
            workshop: drawn,
            command: { action: 'open-curtain', revision: 1 },
        }).workshop;
        expect(reopened.windowOpen).toBe(windowOpen);
        expect(
            stepZombie({
                zombie: search,
                players: [player],
                obstacles: worldObstacles(chunks, reopened),
                stepSeconds: movementStepSeconds,
            }).targetPlayerId,
        ).toBe('solo');
    },
);
