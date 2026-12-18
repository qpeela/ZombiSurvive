import { workshopDoor } from '@zombi-survive/content';
import { isWorkshopCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    changeDoor,
    isPositionVisible,
    movementStepSeconds,
    resolveMovement,
    stepZombie,
    tracePistolShot,
    useWindow,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

const outside = { xMeters: -65, yMeters: -5 };
const inside = { xMeters: -65, yMeters: -2 };
const open = { doorOpen: true, doorRevision: 0, windowOpen: false, windowRevision: 0 };
const close = { action: 'close-door', revision: 0 } as const;
const request = { workshop: open, command: close, player: outside, zombies: [] };
const closed = changeDoor(request);
const chunks = loadWorldChunks({ positions: [inside], previousChunks: [] });

test('both bodies block closing and duplicate or out of range requests cannot toggle a door', () => {
    expect(closed).toEqual({
        doorOpen: false,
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
