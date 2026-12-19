import { type BaseSite, foundation } from '@zombi-survive/content';
import type { Corpse, ItemLocation, WorldChunk, WorldPosition } from '@zombi-survive/domain';

import { overlapsObstacle } from './workshop.ts';

export const isSiteOccupied = ({
    site,
    player,
    zombies,
    corpses,
    locations,
    chunks,
}: {
    readonly site: BaseSite;
    readonly player: WorldPosition;
    readonly zombies: readonly WorldPosition[];
    readonly corpses: readonly Corpse[];
    readonly locations: readonly ItemLocation[];
    readonly chunks: readonly WorldChunk[];
}): boolean => {
    const { footprint } = site;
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
