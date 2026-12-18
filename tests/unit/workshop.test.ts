import { workshopDoor } from '@zombi-survive/content';
import { isWorkshopCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    changeDoor,
    isPositionVisible,
    movementStepSeconds,
    resolveMovement,
    stepZombie,
    tracePistolShot,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

const outside = { xMeters: -65, yMeters: -5 };
const inside = { xMeters: -65, yMeters: -2 };
const open = { doorOpen: true, doorRevision: 0 };
const close = { action: 'close-door', revision: 0 } as const;
const request = { workshop: open, command: close, player: outside, zombies: [] };
const closed = changeDoor(request);
const chunks = loadWorldChunks({ positions: [inside], previousChunks: [] });

test('both bodies block closing and duplicate or out of range requests cannot toggle a door', () => {
    expect(closed).toEqual({ doorOpen: false, doorRevision: 1 });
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
