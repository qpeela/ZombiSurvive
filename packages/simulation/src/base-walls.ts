import {
    baseBed,
    type BaseSite,
    baseSites,
    fenceSettings,
    foundation,
    pickupSettings,
    roofSettings,
    supplyChest,
} from '@zombi-survive/content';
import type {
    BaseSleepThreat,
    BaseWalls,
    ChestSlot,
    ItemLocation,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';

import { distanceBetween } from './zombie-navigation.ts';

type Yard = NonNullable<BaseWalls['yard']>;

const stonesLocation = (location: ItemLocation): Yard['stones'] => {
    if (location.type === 'container') return 'pack';
    if (location.type === 'corpse') return 'corpse';
    if (location.type === 'storage')
        return location.storageId === supplyChest.id ? 'chest' : 'crate';

    return 'pile';
};

/** Project the durable building locations into the small snapshot used for movement. */
export const installedWalls = (locations: readonly ItemLocation[]): BaseWalls | undefined => {
    const deck = locations.filter(
        location => location.type === 'foundation' || location.type === 'potato-bed',
    );
    const siteId = deck[0]?.siteId;
    if (siteId === undefined || deck.length !== foundation.planks) return undefined;
    if (deck.some(plank => plank.siteId !== siteId)) return undefined;

    const sectionIds: string[] = [];
    let roofPlanks = 0;
    let roofRain: BaseWalls['roofRain'] = null;
    let bedPlanks = 0;
    const pileId = baseSites.find(site => site.id === siteId)?.stonePile.item.itemId;
    let stones: Yard['stones'] = 'pile';
    let hearthUntilWorldMs: number | null = null;
    let rackId: string | null = null;
    let chestSlot: ChestSlot | undefined;
    let count = 0;
    const health: Record<string, number> = {};
    let damagedPlanks: Record<string, string> | undefined;
    let gate: BaseWalls['gate'] = null;
    for (const location of locations) {
        if (location.item.itemId === pileId) stones = stonesLocation(location);
        if (location.type === 'hearth-rack' && location.siteId === siteId)
            rackId = location.item.itemId;
        if (location.type === 'yard-hearth' && location.siteId === siteId)
            hearthUntilWorldMs = location.hearthUntilWorldMs;
        if (location.type === 'bed' && location.siteId === siteId) bedPlanks++;
        if (location.type === 'chest' && location.siteId === siteId) chestSlot = location.slot;
        if (location.type === 'storage' && location.storageId === supplyChest.id) count++;
        if (location.type === 'roof' && location.siteId === siteId) roofPlanks++;
        if (location.type === 'roof-gutter' && location.siteId === siteId)
            roofRain = location.collector;
        if (location.type !== 'wall' && location.type !== 'gate') continue;
        if (location.siteId !== siteId) continue;

        const { item } = location;
        const key = location.type === 'gate' ? 'gate' : location.sectionId;
        const durability = item.durability ?? fenceSettings.maxHealth;
        health[key] = durability;
        if (durability < fenceSettings.maxHealth) {
            damagedPlanks ??= {};
            damagedPlanks[key] = item.itemId;
        }

        if (location.type === 'wall') {
            sectionIds.push(location.sectionId);
        } else {
            const { isOpen, revision } = location;
            gate = { itemId: item.itemId, isOpen, revision };
        }
    }

    const hasRoof = roofPlanks === roofSettings.planks;
    const chest = chestSlot === undefined ? null : { slot: chestSlot, count };

    return {
        siteId,
        sectionIds,
        gate,
        health,
        constructionNoiseRadiusMeters: fenceSettings.noiseRadiusMeters,
        hasRoof,
        ...(hasRoof && { roofRain }),
        potatoBed: deck.find(row => row.type === 'potato-bed')?.potatoBed ?? null,
        hasBed: bedPlanks === baseBed.planks,
        yard: {
            hearthUntilWorldMs,
            stones: hearthUntilWorldMs === null ? stones : 'hearth',
            ...(hearthUntilWorldMs === null ? {} : { rackId }),
        },
        chest,
        ...(damagedPlanks && { damagedPlanks }),
    };
};

/** An open gate still supports the roof. Only a missing part breaks the perimeter. */
const supportedSite = (walls: BaseWalls): BaseSite | undefined => {
    if (!walls.gate) return;

    const site = baseSites.find(candidate => candidate.id === walls.siteId);
    if (site === undefined) return;

    const isComplete = site.sections.every(
        section => section.isEntrance || walls.sectionIds.includes(section.id),
    );

    return isComplete ? site : undefined;
};

export const hasRoofSupports = (walls: BaseWalls): boolean => supportedSite(walls) !== undefined;

export const shelteredFloor = (walls?: BaseWalls): BaseSite['floor'] | undefined =>
    walls?.hasRoof === true ? supportedSite(walls)?.floor : undefined;

export const baseSleepThreat = (walls: BaseWalls): BaseSleepThreat | null => {
    if (walls.hasRoof !== true) return 'roof';
    if (!hasRoofSupports(walls)) return 'perimeter';

    return walls.gate?.isOpen === false ? null : 'gate';
};

/** The entire reach circle lies inside the obstacle-free deck, between the two chest slots. */
export const canReachBed = (walls: BaseWalls, player: WorldPosition): boolean => {
    const site = baseSites.find(candidate => candidate.id === walls.siteId);
    if (site === undefined) return false;

    return distanceBetween(player, site.bedPosition) <= pickupSettings.rangeMeters;
};

type Section = BaseSite['sections'][number];

/** Only installation and repair raise a part's health between committed snapshots. */
export const builtOrRepairedSections = ({
    previous,
    current,
}: {
    readonly previous: BaseWalls | undefined;
    readonly current: BaseWalls | undefined;
}): readonly Section[] => {
    if (current?.health === undefined) return [];

    const site = baseSites.find(candidate => candidate.id === current.siteId);
    if (site === undefined) return [];

    const before = previous?.siteId === current.siteId ? previous.health : undefined;
    const { health } = current;

    return site.sections.filter(section => {
        const key = section.isEntrance ? 'gate' : section.id;

        return (health[key] ?? 0) > (before?.[key] ?? 0);
    });
};

export const nearbyWallSections = (
    walls: BaseWalls,
    player: WorldPosition,
    mode: 'build' | 'inspect' = 'build',
): readonly Section[] => {
    const site = baseSites.find(candidate => candidate.id === walls.siteId);
    if (site === undefined) return [];

    const distance = (section: Section) => distanceBetween(player, section.position);
    const canInspect = mode === 'inspect' && walls.health !== undefined;

    return site.sections
        .filter(section => {
            const isAvailable = section.isEntrance
                ? walls.gate !== undefined
                : canInspect || !walls.sectionIds.includes(section.id);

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
        const obstacle = { ...section, fenceSection: section };
        if (next === undefined) return obstacle;
        if (section.maxXMeters === next.minXMeters)
            return { ...obstacle, maxXMeters: next.position.xMeters };

        return { ...obstacle, maxYMeters: next.position.yMeters };
    });
};
