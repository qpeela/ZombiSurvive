import { baseSites, fireTower, supplyChest, towerCache } from '@zombi-survive/content';
import type {
    BaseWalls,
    ChestSlot,
    Item,
    ItemLocation,
    PlayerMovementState,
    WorldPosition,
} from '@zombi-survive/domain';

import { installedWalls, wallObstacles } from './base-walls.ts';
import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';
import { canReachPickupPosition } from './pickup.ts';

export const chestPosition = (siteId: string, slot: ChestSlot): WorldPosition | undefined =>
    baseSites.find(site => site.id === siteId)?.chestSlots.find(place => place.side === slot)
        ?.position;

export const canReachChestSlot = ({
    walls,
    slot,
    from,
}: {
    readonly walls: BaseWalls;
    readonly slot: ChestSlot;
    readonly from: WorldPosition;
}): boolean => {
    const to = chestPosition(walls.siteId, slot);
    if (to === undefined) return false;

    // Both reach circles fit on the surveyed floor, which has no terrain obstacles.
    return canReachPickupPosition({ from, to, obstacles: wallObstacles(walls) });
};

// The v1 approach trail is clear across the whole reach circle, outside both base sites.
export const canReachTowerCache = (siteId: string, from: WorldPosition): boolean =>
    siteId === fireTower.id &&
    canReachPickupPosition({ from, to: towerCache.position, obstacles: [] });

export const isTowerSupply = (item: Item): boolean =>
    'harvestedAtWorldMs' in item ||
    item.kind === 'ration' ||
    (item.kind === 'waterBottle' && item.servings === 1);

type Transfer = {
    readonly player: PlayerMovementState;
    readonly locations: readonly ItemLocation[];
    readonly siteId: string;
    readonly itemId: string;
};

export const transferTowerCacheItem = ({
    type,
    player,
    locations,
    siteId,
    itemId,
}: Transfer & { readonly type: 'store-in-cache' | 'take-from-cache' }): readonly ItemLocation[] => {
    if (!canReachTowerCache(siteId, player.position)) return locations;

    const built = locations.some(row => row.type === 'tower-cache' && row.siteId === siteId);
    if (!built) return locations;

    return transferItem({
        storage: towerCache,
        isDeposit: type === 'store-in-cache',
        playerId: player.playerId,
        locations,
        itemId,
    });
};

export const transferChestItem = ({
    type,
    player,
    locations,
    siteId,
    slot,
    itemId,
}: Transfer & {
    readonly type: 'store-in-chest' | 'take-from-chest';
    readonly slot: ChestSlot;
}): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.chest?.slot !== slot) return locations;
    if (!canReachChestSlot({ walls, slot, from: player.position })) return locations;

    return transferItem({
        storage: supplyChest,
        isDeposit: type === 'store-in-chest',
        playerId: player.playerId,
        locations,
        itemId,
    });
};

/** Uncooled storage changes only the owner. Keep the entire item instance. */
const transferItem = ({
    storage,
    isDeposit,
    playerId,
    locations,
    itemId,
}: Pick<Transfer, 'locations' | 'itemId'> & {
    readonly storage: typeof supplyChest | typeof towerCache;
    readonly isDeposit: boolean;
    readonly playerId: string;
}): readonly ItemLocation[] => {
    const source = locations.find(location => location.item.itemId === itemId);
    let destination: ItemLocation;
    if (isDeposit) {
        if (source?.type !== 'container' || source.playerId !== playerId) return locations;
        if (storage.id === towerCache.id && !isTowerSupply(source.item)) return locations;

        const contents = locations.filter(
            row => row.type === 'storage' && row.storageId === storage.id,
        );
        if (contents.length >= storage.capacity) return locations;

        destination = { type: 'storage', storageId: storage.id, item: source.item };
    } else {
        if (source?.type !== 'storage' || source.storageId !== storage.id) return locations;

        const cell = findInventorySpace({
            items: playerInventory(locations, playerId),
            item: source.item,
        });
        if (cell === null) return locations;

        destination = { type: 'container', playerId, cell, item: source.item };
    }

    return locations.map(location => (location === source ? destination : location));
};
