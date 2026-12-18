import { workshopTap } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { placeInventoryItem } from './inventory.ts';

export const isTapRunning = ({
    worldTimeMs,
    connectedAtMs,
}: {
    readonly worldTimeMs: number;
    readonly connectedAtMs: number;
}): boolean => worldTimeMs - connectedAtMs < workshopTap.supplyDurationMs;

export const fillBottle = ({
    locations,
    playerId,
    itemId,
    revision,
}: {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly itemId: string;
    readonly revision: number;
}): readonly ItemLocation[] => {
    const bottle = locations.find(location => location.item.itemId === itemId);
    if (bottle?.type !== 'container' || bottle.playerId !== playerId) return locations;

    const { item, cell } = bottle;
    if (item.kind !== 'waterBottle' || item.servings !== 0) return locations;
    if ((item.revision ?? 0) !== revision || !Number.isSafeInteger(revision + 1)) return locations;

    const filled = { ...item, servings: 1 as const, revision: revision + 1 };
    const items = playerInventory(locations, playerId);
    if (placeInventoryItem({ items, item: filled, cell }) === null) return locations;

    return locations.map(location =>
        location === bottle ? { ...bottle, item: filled } : location,
    );
};
