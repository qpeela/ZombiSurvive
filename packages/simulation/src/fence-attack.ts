import { collisionSettings, fenceSettings } from '@zombi-survive/content';
import type { ItemLocation, WorldObstacle, WorldPosition } from '@zombi-survive/domain';

import { obstacleRayDistance } from './obstacle-ray.ts';
import type { Pursuer } from './zombie-movement.ts';
import { isSegmentClear } from './zombie-navigation.ts';

type Section = NonNullable<WorldObstacle['fenceSection']>;

// Aim at the middle of the blocking face, leaving room for the body at corners.
export const fenceApproach = (start: WorldPosition, section: Section): WorldPosition => {
    const { minXMeters, maxXMeters, minYMeters, maxYMeters } = section;
    const half = collisionSettings.playerHalfSizeMeters;
    const x = (minXMeters + maxXMeters) / 2;
    const y = (minYMeters + maxYMeters) / 2;
    const horizontal = maxXMeters - minXMeters > maxYMeters - minYMeters;

    return horizontal
        ? { xMeters: x, yMeters: start.yMeters < y ? minYMeters - half : maxYMeters + half }
        : { xMeters: start.xMeters < x ? minXMeters - half : maxXMeters + half, yMeters: y };
};

/** Follow the last visible position. A sealed seam blocks sight but doesn't own a neighbour's hits. */
export const fenceContact = ({
    start,
    end,
    obstacles,
}: {
    readonly start: WorldPosition;
    readonly end: WorldPosition;
    readonly obstacles: readonly WorldObstacle[];
}): { readonly id: string; readonly position: WorldPosition } | null => {
    const direction = { x: end.xMeters - start.xMeters, y: end.yMeters - start.yMeters };
    let nearest: Section | undefined;
    let fraction = 1;
    for (const obstacle of obstacles) {
        const section = obstacle.fenceSection;
        if (section === undefined) continue;

        const hit = obstacleRayDistance({
            origin: start,
            direction,
            wall: section,
            rangeMeters: 1,
        });
        if (hit === null || hit >= fraction) continue;
        if (isSegmentClear({ start, end, obstacles: [obstacle] })) continue;

        nearest = section;
        fraction = hit;
    }

    if (nearest === undefined) return null;

    return {
        id: nearest.isEntrance ? 'gate' : nearest.id,
        position: fenceApproach(start, nearest),
    };
};

export type FenceWindups = ReadonlyMap<string, { readonly itemId: string; readonly ticks: number }>;

/** Only this step's living pursuers at contact can finish a swing. */
export const stepFenceAttacks = ({
    locations,
    zombies,
    windups,
}: {
    readonly locations: readonly ItemLocation[];
    readonly zombies: readonly Pursuer[];
    readonly windups: FenceWindups;
}): { readonly locations: readonly ItemLocation[]; readonly windups: FenceWindups } => {
    const next = new Map<string, { itemId: string; ticks: number }>();
    const hits = new Map<string, number>();
    for (const { zombieId, fenceContact } of zombies) {
        if (fenceContact === undefined) continue;

        const part = locations.find(location => {
            if (location.type === 'gate') return fenceContact === 'gate' && !location.isOpen;

            return location.type === 'wall' && location.sectionId === fenceContact;
        });
        if (part === undefined) continue;

        const { itemId } = part.item;
        const previous = windups.get(zombieId);
        const ticks = previous?.itemId === itemId ? previous.ticks + 1 : 1;
        if (ticks < fenceSettings.hitIntervalTicks) {
            next.set(zombieId, { itemId, ticks });
            continue;
        }

        hits.set(itemId, (hits.get(itemId) ?? 0) + 1);
    }

    if (hits.size === 0) return { locations, windups: next };

    const damaged = locations.map((location): ItemLocation => {
        if (location.type !== 'wall' && location.type !== 'gate') return location;

        const { item } = location;
        const damage = hits.get(item.itemId);
        if (damage === undefined) return location;

        const durability = (item.durability ?? fenceSettings.maxHealth) - damage;
        if (durability <= 0)
            return { type: 'consumed', item: { kind: 'plank', itemId: item.itemId } };

        return { ...location, item: { ...item, durability } };
    });

    return { locations: damaged, windups: next };
};
