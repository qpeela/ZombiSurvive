import {
    baseBed,
    type BaseSite,
    baseSites,
    foundation,
    roofSettings,
    supplyChest,
    towerCache,
} from '@zombi-survive/content';
import type {
    BaseWalls,
    ChestSlot,
    Corpse,
    ItemLocation,
    PlayerMovementState,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';

import {
    canReachBed,
    hasRoofSupports,
    installedWalls,
    nearbyWallSections,
    shelteredFloor,
} from './base-walls.ts';
import { canReachPickupPosition } from './pickup.ts';
import { canReachChestSlot, canReachTowerCache } from './supply-chest.ts';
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

type Construction = Surroundings & {
    readonly player: PlayerMovementState;
    readonly siteId: string;
    readonly itemId: string;
};

type PlankUse = Pick<Construction, 'player' | 'locations' | 'itemId'>;

const carriedPlank = ({ player, locations, itemId }: PlankUse) => {
    const plank = locations.find(location => location.item.itemId === itemId);
    if (plank?.type !== 'container' || plank.playerId !== player.playerId) return;

    return plank.item.kind === 'plank' ? plank.item : undefined;
};

const placeSection = ({
    player,
    siteId,
    itemId,
    section,
    walls,
    ...surroundings
}: Construction & {
    readonly section: BaseSite['sections'][number];
    readonly walls: BaseWalls;
}): readonly ItemLocation[] => {
    const { locations, chunks } = surroundings;
    const item = carriedPlank({ player, locations, itemId });
    if (item === undefined) return locations;

    const inReach = canReachPickupPosition({
        from: player.position,
        to: section.position,
        obstacles: worldObstacles(chunks, undefined, walls),
    });
    if (!inReach) return locations;
    if (isFootprintOccupied({ ...surroundings, footprint: section, player: player.position }))
        return locations;

    const installed: ItemLocation = section.isEntrance
        ? { type: 'gate', siteId, item, isOpen: false, revision: 0 }
        : { type: 'wall', siteId, sectionId: section.id, item };

    return locations.map(location => (location.item === item ? installed : location));
};

/** Replace only the board inspected by the player. A later hit on the replacement
 * cannot make a delayed command valid again, even at the same durability. */
export const repairFence = (
    input: PlankUse & {
        readonly siteId: string;
        readonly sectionId: string;
        readonly targetId: string;
        readonly durability: number;
        readonly gateRevision?: number;
    },
): readonly ItemLocation[] => {
    const { player, locations, siteId, sectionId, targetId, durability, gateRevision } = input;
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.damagedPlanks?.[sectionId] !== targetId) return locations;
    if (walls.health?.[sectionId] !== durability) return locations;

    const isGate = sectionId === 'gate';
    const revision = isGate ? walls.gate?.revision : undefined;
    if (revision !== gateRevision) return locations;

    const inReach = nearbyWallSections(walls, player.position, 'inspect').some(section =>
        isGate ? section.isEntrance : section.id === sectionId,
    );
    if (!inReach) return locations;

    const item = carriedPlank(input);
    if (item === undefined) return locations;

    return locations.map(location => {
        if (location.item === item)
            return { type: 'consumed', item: { kind: 'plank', itemId: targetId } };
        if (location.type !== 'wall' && location.type !== 'gate') return location;

        return location.item.itemId === targetId ? { ...location, item } : location;
    });
};

export const buildWall = (
    input: Construction & {
        readonly sectionId: string;
    },
): readonly ItemLocation[] => {
    const { siteId, sectionId, locations } = input;
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.sectionIds.includes(sectionId)) return locations;

    const site = baseSites.find(candidate => candidate.id === siteId);
    const section = site?.sections.find(candidate => candidate.id === sectionId);
    if (section === undefined || section.isEntrance) return locations;

    return placeSection({ ...input, walls, section });
};

export const changeGate = (
    input: Construction & {
        readonly type: 'build-gate' | 'open-gate' | 'close-gate';
        readonly revision: number;
    },
): readonly ItemLocation[] => {
    const { locations, player, siteId, itemId, type, revision } = input;
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId) return locations;

    const section = nearbyWallSections(walls, player.position).find(slot => slot.isEntrance);
    if (section === undefined) return locations;

    if (type === 'build-gate') {
        if (walls.gate !== null || revision !== 0) return locations;

        return placeSection({ ...input, walls, section });
    }

    const { gate } = walls;
    if (gate?.itemId !== itemId || gate.revision !== revision) return locations;

    const isOpen = type === 'open-gate';
    if (gate.isOpen === isOpen || !Number.isSafeInteger(revision + 1)) return locations;
    if (!isOpen && isFootprintOccupied({ ...input, footprint: section, player: player.position }))
        return locations;

    return locations.map(location =>
        location.type === 'gate' && location.item.itemId === itemId
            ? { ...location, isOpen, revision: revision + 1 }
            : location,
    );
};

type BoardInstallation = {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly plankIds: readonly string[];
};

type BoardPart =
    | { readonly type: 'foundation' | 'roof' | 'bed' | 'tower-cache' }
    | { readonly type: 'chest'; readonly slot: ChestSlot };
const boardSettings = {
    foundation,
    roof: roofSettings,
    chest: supplyChest,
    bed: baseBed,
    'tower-cache': towerCache,
};

/** The installed boards are the world record. A second command sees the first one's result. */
const installBoards = ({
    locations,
    playerId,
    plankIds,
    siteId,
    part,
}: BoardInstallation & {
    readonly siteId: string;
    readonly part: BoardPart;
}): readonly ItemLocation[] => {
    const { type } = part;
    if (locations.some(location => location.type === type)) return locations;

    const cost = boardSettings[type].planks;
    const selected = new Set(plankIds);
    if (plankIds.length !== cost || selected.size !== cost) return locations;

    const installed: ItemLocation[] = [];
    for (const location of locations) {
        const { item } = location;
        if (!selected.has(item.itemId)) continue;
        if (location.type !== 'container' || location.playerId !== playerId) return locations;
        if (item.kind !== 'plank') return locations;

        installed.push({ ...part, siteId, item });
    }

    if (installed.length !== cost) return locations;

    return [...locations.filter(location => !selected.has(location.item.itemId)), ...installed];
};

export const layFoundation = ({
    site,
    ...input
}: BoardInstallation & { readonly site: BaseSite }): readonly ItemLocation[] =>
    installBoards({ ...input, siteId: site.id, part: { type: 'foundation' } });

type DeckInstallation = {
    readonly locations: readonly ItemLocation[];
    readonly player: PlayerMovementState;
    readonly siteId: string;
    readonly plankIds: readonly string[];
};

export const buildTowerCache = ({
    locations,
    player,
    siteId,
    plankIds,
}: DeckInstallation): readonly ItemLocation[] => {
    if (!canReachTowerCache(siteId, player.position)) return locations;

    return installBoards({
        part: { type: 'tower-cache' },
        siteId,
        playerId: player.playerId,
        locations,
        plankIds,
    });
};

export const buildBed = ({
    locations,
    player,
    siteId,
    plankIds,
}: DeckInstallation): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || shelteredFloor(walls) === undefined) return locations;
    if (!canReachBed(walls, player.position)) return locations;

    return installBoards({
        part: { type: 'bed' },
        siteId,
        playerId: player.playerId,
        locations,
        plankIds,
    });
};

export const buildChest = ({
    locations,
    player,
    siteId,
    slot,
    plankIds,
}: DeckInstallation & { readonly slot: ChestSlot }): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.chest !== null) return locations;
    if (!canReachChestSlot({ walls, slot, from: player.position })) return locations;

    return installBoards({
        part: { type: 'chest', slot },
        siteId,
        playerId: player.playerId,
        locations,
        plankIds,
    });
};

export const buildRoof = ({
    locations,
    player,
    siteId,
    plankIds,
}: DeckInstallation): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || !hasRoofSupports(walls)) return locations;

    const inReach = nearbyWallSections(walls, player.position).some(section => section.isEntrance);
    if (!inReach) return locations;

    return installBoards({
        part: { type: 'roof' },
        siteId,
        playerId: player.playerId,
        locations,
        plankIds,
    });
};
