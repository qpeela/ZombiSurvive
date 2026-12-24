import { baseSites, pickupSettings, rainBarrel } from '@zombi-survive/content';
import type {
    BaseWalls,
    ItemLocation,
    PlayerMovementState,
    RoofRainAction,
} from '@zombi-survive/domain';

import { hasRoofSupports, installedWalls } from './base-walls.ts';
import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';
import { fillBottle, rainStockAt } from './water.ts';
import { distanceBetween } from './zombie-navigation.ts';

export const roofRainStockAt = (walls: BaseWalls, worldTimeMs: number): number => {
    const { roofRain } = walls;
    if (!roofRain) return 0;

    return hasRoofSupports(walls) ? rainStockAt(roofRain, worldTimeMs) : roofRain.stockMs;
};

/** Close the previous rain interval exactly when the last support is lost or restored. */
export const checkpointRoofRain = ({
    previous,
    locations,
    worldTimeMs,
}: {
    readonly previous: BaseWalls;
    readonly locations: readonly ItemLocation[];
    readonly worldTimeMs: number;
}): readonly ItemLocation[] => {
    if (!previous.roofRain) return locations;

    const current = installedWalls(locations);
    if (!current?.roofRain || hasRoofSupports(previous) === hasRoofSupports(current))
        return locations;

    const collector = { stockMs: roofRainStockAt(previous, worldTimeMs), worldTimeMs };

    return locations.map(location =>
        location.type === 'roof-gutter' ? { ...location, collector } : location,
    );
};

export const changeRoofRain = ({
    player,
    siteId,
    action,
    locations,
    worldTimeMs,
}: {
    readonly player: PlayerMovementState;
    readonly siteId: string;
    readonly action: RoofRainAction;
    readonly locations: readonly ItemLocation[];
    readonly worldTimeMs: number;
}): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.hasRoof !== true) return locations;

    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined) return locations;
    if (distanceBetween(player.position, site.roofRain.position) > pickupSettings.rangeMeters)
        return locations;

    const { playerId } = player;
    const gutter = locations.find(location => location.item.kind === 'gutter');
    if (action.kind === 'install') {
        if (gutter?.type !== 'container' || gutter.playerId !== playerId) return locations;

        const { item } = gutter;
        if (item.kind !== 'gutter' || item.itemId !== action.itemId) return locations;
        if (!hasRoofSupports(walls)) return locations;

        const collector = { stockMs: 0, worldTimeMs };

        return locations.map(location =>
            location === gutter ? { type: 'roof-gutter', siteId, item, collector } : location,
        );
    }

    if (gutter?.type !== 'roof-gutter' || gutter.siteId !== siteId) return locations;
    if (worldTimeMs < gutter.collector.worldTimeMs) return locations;

    const stockMs = roofRainStockAt(walls, worldTimeMs);
    const hasServing = stockMs >= rainBarrel.rainMsPerServing;
    if (action.kind === 'detach') {
        const hasRemainder = stockMs > 0;
        if (hasServing || hasRemainder !== action.drainRemainder) return locations;

        const { item } = gutter;
        const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
        if (cell === null) return locations;

        return locations.map(location =>
            location === gutter ? { type: 'container', playerId, item, cell } : location,
        );
    }

    if (!hasServing) return locations;

    const filled = fillBottle({ ...action, locations, playerId, isRainwater: true });
    if (filled === locations) return locations;

    const collector = { stockMs: stockMs - rainBarrel.rainMsPerServing, worldTimeMs };

    return filled.map(location => (location === gutter ? { ...gutter, collector } : location));
};
