import {
    collisionSettings,
    pickupSettings,
    workshopDoor,
    workshopWindow,
} from '@zombi-survive/content';
import type {
    BaseWalls,
    WorkshopAction,
    WorkshopState,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';

import { wallObstacles } from './base-walls.ts';
import { distanceBetween } from './zombie-navigation.ts';

export const worldObstacles = (
    chunks: readonly WorldChunk[],
    workshop?: WorkshopState,
    baseWalls?: BaseWalls,
): readonly WorldObstacle[] => {
    const walls = chunks.flatMap(chunk => chunk.obstacles);
    if (baseWalls !== undefined && baseWalls.sectionIds.length > 0)
        walls.push(...wallObstacles(baseWalls, chunks));

    const loaded = chunks.some(chunk => chunk.chunkX === -1 && chunk.chunkY === 0);
    if (!loaded || workshop === undefined) return walls;

    if (!workshop.doorOpen) walls.push(workshopDoor.obstacle);
    const { isTransparent, ...frame } = workshopWindow.obstacle;
    walls.push({
        ...frame,
        ...(workshop.curtainClosed === true ? {} : { isTransparent }),
        ...(workshop.windowOpen ? { passesShots: true } : {}),
    });

    return walls;
};

export const overlapsObstacle = (
    { xMeters, yMeters }: WorldPosition,
    obstacle: WorldObstacle,
): boolean => {
    const half = collisionSettings.playerHalfSizeMeters;
    const overlapsX = xMeters > obstacle.minXMeters - half && xMeters < obstacle.maxXMeters + half;
    const overlapsY = yMeters > obstacle.minYMeters - half && yMeters < obstacle.maxYMeters + half;

    return overlapsX && overlapsY;
};

export const isDoorOccupied = (player: WorldPosition, zombies: readonly WorldPosition[]): boolean =>
    overlapsObstacle(player, workshopDoor.obstacle) ||
    zombies.some(position => overlapsObstacle(position, workshopDoor.obstacle));

export const barricadeAction = (
    workshop: WorkshopState,
    player: WorldPosition,
): 'install-barricade' | 'remove-barricade' | undefined => {
    const isInside = player.yMeters > workshopDoor.position.yMeters;
    const isNear = distanceBetween(player, workshopDoor.position) <= pickupSettings.rangeMeters;
    if (!isInside || !isNear || workshop.doorOpen || workshop.barricadeHealth === 0)
        return undefined;

    return workshop.barricadeHealth === undefined ? 'install-barricade' : 'remove-barricade';
};

export const changeDoor = ({
    workshop,
    command,
    player,
    zombies,
}: {
    readonly workshop: WorkshopState;
    readonly command: WorkshopAction;
    readonly player: WorldPosition;
    readonly zombies: readonly WorldPosition[];
}): WorkshopState => {
    if (workshop.doorHealth === 0) return workshop;
    const isCurrent =
        command.revision === workshop.doorRevision && Number.isSafeInteger(command.revision + 1);
    if (!isCurrent) return workshop;

    if (command.action === barricadeAction(workshop, player)) {
        const barricadeHealth =
            command.action === 'install-barricade' ? workshopDoor.barricadeHealth : 0;

        return { ...workshop, barricadeHealth, doorRevision: command.revision + 1 };
    }

    if ((workshop.barricadeHealth ?? 0) > 0) return workshop;
    if (command.action !== 'open-door' && command.action !== 'close-door') return workshop;
    const doorOpen = command.action === 'open-door';

    const inRange = distanceBetween(player, workshopDoor.position) <= pickupSettings.rangeMeters;
    if (doorOpen === workshop.doorOpen || !inRange) return workshop;

    if (!doorOpen && isDoorOccupied(player, zombies)) return workshop;

    return { ...workshop, doorOpen, doorRevision: command.revision + 1 };
};

export const clearWindowSill = (position: WorldPosition): WorldPosition => {
    if (!overlapsObstacle(position, workshopWindow.obstacle)) return position;
    const { position: center, landingOffsetMeters } = workshopWindow;
    const side = position.yMeters < center.yMeters ? -1 : 1;

    return { ...position, yMeters: center.yMeters + side * landingOffsetMeters };
};

type Approach = {
    readonly workshop: WorkshopState;
    readonly player: WorldPosition;
    readonly zombies: readonly WorldPosition[];
    readonly obstacles: readonly WorldObstacle[];
};

export const windowLanding = ({
    workshop,
    player,
    zombies,
    obstacles,
}: Approach): {
    readonly action: 'climb-in' | 'climb-out';
    readonly destination: WorldPosition;
} | null => {
    const { position, obstacle, landingOffsetMeters } = workshopWindow;
    if (!workshop.windowOpen || distanceBetween(player, position) > pickupSettings.rangeMeters)
        return null;

    const half = collisionSettings.playerHalfSizeMeters;
    const aligned =
        player.xMeters >= obstacle.minXMeters + half &&
        player.xMeters <= obstacle.maxXMeters - half;
    if (!aligned || overlapsObstacle(player, obstacle)) return null;

    const outside = player.yMeters > position.yMeters;
    const destination = {
        xMeters: position.xMeters,
        yMeters: position.yMeters + (outside ? -landingOffsetMeters : landingOffsetMeters),
    };
    if (obstacles.some(wall => overlapsObstacle(destination, wall))) return null;

    const occupied = zombies.some(zombie => {
        const overlapsX = Math.abs(zombie.xMeters - destination.xMeters) < 2 * half;
        const overlapsY = Math.abs(zombie.yMeters - destination.yMeters) < 2 * half;

        return overlapsX && overlapsY;
    });
    if (occupied) return null;

    return { action: outside ? 'climb-in' : 'climb-out', destination };
};

export const useWindow = (
    input: Approach & { readonly command: WorkshopAction },
): { readonly workshop: WorkshopState; readonly destination?: WorldPosition } => {
    const { workshop, player, command } = input;
    const { action, revision } = command;
    const isCurrent = revision === workshop.windowRevision && Number.isSafeInteger(revision + 1);
    const isNear = distanceBetween(player, workshopWindow.position) <= pickupSettings.rangeMeters;
    if (!isCurrent || !isNear) return { workshop };

    const windowRevision = revision + 1;
    if (action === 'open-curtain' || action === 'close-curtain') {
        const curtainClosed = action === 'close-curtain';
        if ((workshop.curtainClosed ?? false) === curtainClosed) return { workshop };

        return { workshop: { ...workshop, curtainClosed, windowRevision } };
    }

    if (action === 'open-window' || action === 'close-window') {
        const windowOpen = action === 'open-window';
        if (workshop.windowOpen === windowOpen) return { workshop };

        return { workshop: { ...workshop, windowOpen, windowRevision } };
    }

    const landing = windowLanding(input);
    if (landing === null || landing.action !== action) return { workshop };

    return { workshop: { ...workshop, windowRevision }, destination: landing.destination };
};
