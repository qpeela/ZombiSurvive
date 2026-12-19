import { type BaseSite, baseSites, foundation } from '@zombi-survive/content';
import type {
    Corpse,
    ItemLocation,
    PlayerMovementState,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';

import { installedWalls } from './base-walls.ts';
import { canReachPickupPosition } from './pickup.ts';
import { overlapsObstacle, worldObstacles } from './workshop.ts';

type Surroundings = {
    readonly zombies: readonly WorldPosition[];
    readonly corpses: readonly Corpse[];
    readonly locations: readonly ItemLocation[];
    readonly chunks: readonly WorldChunk[];
};

export const isFootprintOccupied = ({
    footprint,
    player,
    zombies,
    corpses,
    locations,
    chunks,
}: Surroundings & {
    readonly footprint: WorldObstacle;
    readonly player: WorldPosition;
}): boolean => {
    const overlaps = (position: WorldPosition) => overlapsObstacle(position, footprint);
    if (overlaps(player) || zombies.some(overlaps)) return true;
    if (corpses.some(body => overlaps(body.position))) return true;
    if (locations.some(location => location.type === 'ground' && overlaps(location.item.position)))
        return true;

    return chunks.some(chunk =>
        chunk.obstacles.some(obstacle => {
            const overlapsX =
                obstacle.minXMeters < footprint.maxXMeters &&
                obstacle.maxXMeters > footprint.minXMeters;
            const overlapsY =
                obstacle.minYMeters < footprint.maxYMeters &&
                obstacle.maxYMeters > footprint.minYMeters;

            return overlapsX && overlapsY;
        }),
    );
};

export const buildWall = ({
    player,
    siteId,
    sectionId,
    itemId,
    ...surroundings
}: Surroundings & {
    readonly player: PlayerMovementState;
    readonly siteId: string;
    readonly sectionId: string;
    readonly itemId: string;
}): readonly ItemLocation[] => {
    const { locations, chunks } = surroundings;
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.sectionIds.includes(sectionId)) return locations;

    const site = baseSites.find(candidate => candidate.id === siteId);
    const section = site?.sections.find(candidate => candidate.id === sectionId);
    if (section === undefined || section.isEntrance) return locations;

    const plank = locations.find(location => location.item.itemId === itemId);
    if (plank?.type !== 'container' || plank.playerId !== player.playerId) return locations;
    const { item } = plank;
    if (item.kind !== 'plank') return locations;

    const inReach = canReachPickupPosition({
        from: player.position,
        to: section.position,
        obstacles: worldObstacles(chunks, undefined, walls),
    });
    if (!inReach) return locations;
    if (isFootprintOccupied({ ...surroundings, footprint: section, player: player.position }))
        return locations;

    return locations.map(location =>
        location === plank ? { type: 'wall', siteId, sectionId, item } : location,
    );
};

/** The installed boards are the world record. A second command sees the first one's result. */
export const layFoundation = ({
    locations,
    playerId,
    plankIds,
    site,
}: {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly plankIds: readonly string[];
    readonly site: BaseSite;
}): readonly ItemLocation[] => {
    if (locations.some(location => location.type === 'foundation')) return locations;
    const selected = new Set(plankIds);
    if (plankIds.length !== foundation.planks || selected.size !== foundation.planks)
        return locations;

    const installed: ItemLocation[] = [];
    for (const location of locations) {
        const { item } = location;
        if (!selected.has(item.itemId)) continue;
        if (location.type !== 'container' || location.playerId !== playerId) return locations;
        if (item.kind !== 'plank') return locations;

        installed.push({ type: 'foundation', siteId: site.id, item });
    }

    if (installed.length !== foundation.planks) return locations;

    return [...locations.filter(location => !selected.has(location.item.itemId)), ...installed];
};
