import {
    forestSpring,
    isGroceryStock,
    rainBarrel,
    workshopTap,
    workshopWater,
} from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { placeInventoryItem } from './inventory.ts';
import { rainfallUntil } from './weather.ts';

export type RainCollector = { readonly stockMs: number; readonly worldTimeMs: number };

// Unvisited loot still exists. Only positive expiry records for both sources unlock
// the pickup. Reuse one manifest slot with a fresh revision, never its old contents.
export const springBottle = (
    locations: readonly ItemLocation[],
): Extract<ItemLocation, { type: 'ground' }> | null => {
    let revision: number | undefined;
    let isShopBottleLost = false;
    for (const { type, item } of locations) {
        if (item.kind !== 'waterBottle') continue;
        if (type !== 'expired') return null;

        if (item.itemId === workshopWater.item.itemId) revision = (item.revision ?? 0) + 1;
        if (isGroceryStock(item.itemId)) isShopBottleLost = true;
    }

    if (!isShopBottleLost || revision === undefined || !Number.isSafeInteger(revision)) return null;

    return {
        type: 'ground',
        item: {
            itemId: workshopWater.item.itemId,
            kind: 'waterBottle',
            servings: 0,
            revision,
            position: forestSpring.bottlePosition,
        },
    };
};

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

type PackedItem = Extract<ItemLocation, { type: 'container' }>;
type WaterTarget = {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly itemId: string;
    readonly revision: number;
};

export const findRainBottle = ({
    locations,
    playerId,
    itemId,
    revision,
}: WaterTarget): PackedItem | null => {
    const bottle = locations.find(location => location.item.itemId === itemId);
    if (bottle?.type !== 'container' || bottle.playerId !== playerId) return null;

    const { item } = bottle;
    if (item.kind !== 'waterBottle') return null;

    const isUntreated = item.servings === 1 && item.isRainwater === true;
    const isCurrent = item.revision === revision && Number.isSafeInteger(revision + 1);

    return isUntreated && isCurrent ? bottle : null;
};

export const drinkingBottle = (bottle: PackedItem, revision: number): PackedItem => ({
    ...bottle,
    item: { kind: 'waterBottle', itemId: bottle.item.itemId, servings: 1, revision: revision + 1 },
});

export const prepareWater = (
    input: WaterTarget & { readonly tabletId: string },
): readonly ItemLocation[] => {
    const { locations, playerId, tabletId, revision } = input;
    const bottle = findRainBottle(input);
    if (bottle === null) return locations;

    const tablet = locations.find(location => location.item.itemId === tabletId);
    if (
        tablet?.type !== 'container' ||
        tablet.playerId !== playerId ||
        tablet.item.kind !== 'waterTablet'
    )
        return locations;

    const consumed = tablet.item;

    return locations.map(location => {
        if (location === tablet) return { type: 'consumed', item: consumed };
        if (location === bottle) return drinkingBottle(bottle, revision);

        return location;
    });
};
