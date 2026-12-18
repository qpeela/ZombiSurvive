import { collisionSettings, pickupSettings, workshopDoor } from '@zombi-survive/content';
import type {
    WorkshopAction,
    WorkshopState,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';

import { distanceBetween } from './zombie-navigation.ts';

export const worldObstacles = (
    chunks: readonly WorldChunk[],
    workshop?: WorkshopState,
): readonly WorldObstacle[] => {
    const walls = chunks.flatMap(chunk => chunk.obstacles);
    if (
        workshop?.doorOpen === false &&
        chunks.some(chunk => chunk.chunkX === -1 && chunk.chunkY === 0)
    )
        walls.push(workshopDoor.obstacle);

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
    const doorOpen = command.action === 'open-door';
    const isStale = command.revision !== workshop.doorRevision || doorOpen === workshop.doorOpen;
    const inRange = distanceBetween(player, workshopDoor.position) <= pickupSettings.rangeMeters;
    if (isStale || !inRange || !Number.isSafeInteger(command.revision + 1)) return workshop;

    if (!doorOpen && isDoorOccupied(player, zombies)) return workshop;

    return { ...workshop, doorOpen, doorRevision: command.revision + 1 };
};
