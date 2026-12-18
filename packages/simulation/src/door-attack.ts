import { collisionSettings, workshopDoor } from '@zombi-survive/content';
import type { WorkshopState, WorldObstacle, WorldPosition } from '@zombi-survive/domain';

import type { Pursuer } from './zombie-movement.ts';
import { distanceBetween, isSegmentClear } from './zombie-navigation.ts';

export const doorFace = (outside: boolean): number => {
    const { obstacle } = workshopDoor;
    const half = collisionSettings.playerHalfSizeMeters;

    return outside ? obstacle.minYMeters - half : obstacle.maxYMeters + half;
};

// Only an existing pursuit may approach a blocked door. A sound alone never starts a strike.
export const doorContact = ({
    start,
    end,
    obstacles,
}: {
    readonly start: WorldPosition;
    readonly end: WorldPosition;
    readonly obstacles: readonly WorldObstacle[];
}): WorldPosition | null => {
    const { obstacle, position } = workshopDoor;
    const outside = start.yMeters < position.yMeters;
    const targetOutside = end.yMeters < position.yMeters;
    const sameSide = outside === targetOutside;
    if (sameSide || isSegmentClear({ start, end, obstacles: [obstacle] })) return null;

    const closed = obstacles.some(wall => wall.id === obstacle.id);
    if (!closed) return null;

    const half = collisionSettings.playerHalfSizeMeters;
    return {
        xMeters: Math.min(
            obstacle.maxXMeters - half,
            Math.max(obstacle.minXMeters + half, start.xMeters),
        ),
        yMeters: doorFace(outside),
    };
};

export const stepDoorAttacks = ({
    workshop,
    zombies,
    playerId,
    player,
    obstacles,
    windups,
}: {
    readonly workshop: WorkshopState;
    readonly zombies: readonly Pursuer[];
    readonly playerId: string;
    readonly player: WorldPosition;
    readonly obstacles: readonly WorldObstacle[];
    readonly windups: ReadonlyMap<string, number>;
}): { readonly workshop: WorkshopState; readonly windups: ReadonlyMap<string, number> } => {
    const next = new Map<string, number>();
    if (workshop.doorOpen) return { workshop, windups: next };

    let doorHealth = workshop.doorHealth;
    let { barricadeHealth, doorRevision } = workshop;
    for (const zombie of zombies) {
        if ((zombie.lastSeen?.playerId ?? zombie.targetPlayerId) !== playerId) continue;

        const contact = doorContact({
            start: zombie.position,
            end: zombie.lastSeen?.position ?? player,
            obstacles,
        });
        if (contact === null || distanceBetween(contact, zombie.position) > 1e-8) continue;

        const ticks = (windups.get(zombie.zombieId) ?? 0) + 1;
        if (ticks < workshopDoor.hitIntervalTicks) {
            next.set(zombie.zombieId, ticks);
            continue;
        }

        if (barricadeHealth !== undefined && barricadeHealth > 0) {
            barricadeHealth--;
            if (barricadeHealth === 0) doorRevision++;
            continue;
        }

        doorHealth--;
        if (doorHealth === 0) {
            return {
                workshop: {
                    ...workshop,
                    doorOpen: true,
                    doorHealth,
                    doorRevision: doorRevision + 1,
                    ...(barricadeHealth === undefined ? {} : { barricadeHealth }),
                },
                windups: new Map(),
            };
        }
    }

    if (barricadeHealth !== undefined && barricadeHealth !== workshop.barricadeHealth) {
        return {
            workshop: { ...workshop, doorHealth, barricadeHealth, doorRevision },
            windups: next,
        };
    }

    return {
        workshop: doorHealth === workshop.doorHealth ? workshop : { ...workshop, doorHealth },
        windups: next,
    };
};
