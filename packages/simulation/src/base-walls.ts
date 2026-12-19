import { type BaseSite, baseSites, foundation, pickupSettings } from '@zombi-survive/content';
import type {
    BaseWalls,
    ItemLocation,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';

import { distanceBetween } from './zombie-navigation.ts';

/** Project the durable wood locations into the small snapshot used for movement. */
export const installedWalls = (locations: readonly ItemLocation[]): BaseWalls | undefined => {
    const deck = locations.filter(location => location.type === 'foundation');
    const siteId = deck[0]?.siteId;
    if (siteId === undefined || deck.length !== foundation.planks) return undefined;
    if (deck.some(plank => plank.siteId !== siteId)) return undefined;

    const sectionIds: string[] = [];
    let gate: BaseWalls['gate'] = null;
    for (const location of locations) {
        if (location.type === 'wall' && location.siteId === siteId)
            sectionIds.push(location.sectionId);

        if (location.type === 'gate' && location.siteId === siteId) {
            const { item, isOpen, revision } = location;
            gate = { itemId: item.itemId, isOpen, revision };
        }
    }

    return { siteId, sectionIds, gate };
};

type Section = BaseSite['sections'][number];

export const nearbyWallSections = (walls: BaseWalls, player: WorldPosition): readonly Section[] => {
    const site = baseSites.find(candidate => candidate.id === walls.siteId);
    if (site === undefined) return [];

    const distance = (section: Section) => distanceBetween(player, section.position);

    return site.sections
        .filter(section => {
            const isAvailable = section.isEntrance
                ? walls.gate !== undefined
                : !walls.sectionIds.includes(section.id);

            return isAvailable && distance(section) <= pickupSettings.rangeMeters;
        })
        .sort((first, second) => distance(first) - distance(second));
};

export const wallObstacles = (
    walls: BaseWalls,
    chunks?: readonly WorldChunk[],
): readonly WorldObstacle[] => {
    const site = baseSites.find(candidate => candidate.id === walls.siteId);
    if (site === undefined) return [];

    // Both v1 decks fit entirely in their stake's chunk. Save validation has no active window.
    const loaded = chunks?.some(chunk => {
        const { xMeters, yMeters } = site.position;
        const inX = xMeters >= chunk.minXMeters && xMeters < chunk.minXMeters + chunk.sizeMeters;
        const inY = yMeters >= chunk.minYMeters && yMeters < chunk.minYMeters + chunk.sizeMeters;

        return inX && inY;
    });
    if (loaded === false) return [];

    const built = site.sections.filter(section =>
        section.isEntrance ? walls.gate?.isOpen === false : walls.sectionIds.includes(section.id),
    );

    // Sight and melee ignore a tangent face. Overlap only inside an installed neighbour
    // so a ray exactly along the joint meets solid wood without narrowing any gap.
    return built.map(section => {
        const next = built.find(candidate => {
            if (section.side !== candidate.side) return false;

            return (
                section.maxXMeters === candidate.minXMeters ||
                section.maxYMeters === candidate.minYMeters
            );
        });
        if (next === undefined) return section;
        if (section.maxXMeters === next.minXMeters)
            return { ...section, maxXMeters: next.position.xMeters };

        return { ...section, maxYMeters: next.position.yMeters };
    });
};
