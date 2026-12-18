import { rainBarrel, workshopTap } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { placeInventoryItem } from './inventory.ts';
import { rainfallUntil } from './weather.ts';

export type RainCollector = { readonly stockMs: number; readonly worldTimeMs: number };

// Only a withdrawal changes the checkpoint. Saturation discards any overflow.
export const rainStockAt = (collector: RainCollector, worldTimeMs: number): number => {
    const elapsedRainMs = rainfallUntil(worldTimeMs) - rainfallUntil(collector.worldTimeMs);
    const capacityMs = rainBarrel.capacity * rainBarrel.rainMsPerServing;

    return Math.min(capacityMs, collector.stockMs + elapsedRainMs);
};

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
    isRainwater = false,
}: {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly itemId: string;
    readonly revision: number;
    readonly isRainwater?: boolean;
}): readonly ItemLocation[] => {
    const bottle = locations.find(location => location.item.itemId === itemId);
    if (bottle?.type !== 'container' || bottle.playerId !== playerId) return locations;

    const { item, cell } = bottle;
    if (item.kind !== 'waterBottle' || item.servings !== 0) return locations;
    if ((item.revision ?? 0) !== revision || !Number.isSafeInteger(revision + 1)) return locations;

    const filled = {
        ...item,
        servings: 1 as const,
        revision: revision + 1,
        ...(isRainwater ? { isRainwater: true as const } : {}),
    };
    const items = playerInventory(locations, playerId);
    if (placeInventoryItem({ items, item: filled, cell }) === null) return locations;

    return locations.map(location =>
        location === bottle ? { ...bottle, item: filled } : location,
    );
};
