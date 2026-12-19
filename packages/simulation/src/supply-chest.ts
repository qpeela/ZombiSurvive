import { baseSites, supplyChest } from '@zombi-survive/content';
import type {
    BaseWalls,
    ChestSlot,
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

/** Uncooled storage changes only the owner. Food and loaded rounds keep their instance data. */
export const transferChestItem = ({
    type,
    player,
    locations,
    siteId,
    slot,
    itemId,
}: {
    readonly type: 'store-in-chest' | 'take-from-chest';
    readonly player: PlayerMovementState;
    readonly locations: readonly ItemLocation[];
    readonly siteId: string;
    readonly slot: ChestSlot;
    readonly itemId: string;
}): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.chest?.slot !== slot) return locations;
    if (!canReachChestSlot({ walls, slot, from: player.position })) return locations;

    const { playerId } = player;
    const source = locations.find(location => location.item.itemId === itemId);
    let destination: ItemLocation;
    if (type === 'store-in-chest') {
        if (source?.type !== 'container' || source.playerId !== playerId) return locations;
        if (walls.chest.count >= supplyChest.capacity) return locations;

        destination = { type: 'storage', storageId: supplyChest.id, item: source.item };
    } else {
        if (source?.type !== 'storage' || source.storageId !== supplyChest.id) return locations;

        const cell = findInventorySpace({
            items: playerInventory(locations, playerId),
            item: source.item,
        });
        if (cell === null) return locations;

        destination = { type: 'container', playerId, cell, item: source.item };
    }

    return locations.map(location => (location === source ? destination : location));
};
