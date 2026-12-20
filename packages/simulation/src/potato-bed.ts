import {
    baseSites,
    inventorySettings,
    itemDefinitions,
    pickupSettings,
    potatoBedSources,
} from '@zombi-survive/content';
import {
    type InventoryItem,
    type ItemLocation,
    type PlayerMovementState,
    type PotatoBed,
    type PotatoBedAction,
    restockPointId,
} from '@zombi-survive/domain';

import { installedWalls } from './base-walls.ts';
import { playerInventory } from './equipment.ts';
import { cropStatus, planWatering } from './garden.ts';
import { findInventorySpace, inventoryWeightGrams } from './inventory.ts';
import { isFoodSpoiled } from './needs.ts';
import { distanceBetween } from './zombie-navigation.ts';

type HarvestedPotato = Extract<InventoryItem, { kind: 'potato' }>;
type Harvest =
    | { readonly blocked: 'weight' | 'space' }
    | { readonly blocked: null; readonly potatoes: readonly HarvestedPotato[] };

/** Check the whole batch against the same pack before changing the bed or granting any items. */
export const planPotatoHarvest = ({
    items,
    worldTimeMs,
}: {
    readonly items: readonly InventoryItem[];
    readonly worldTimeMs: number;
}): Harvest => {
    const weight = potatoBedSources.length * itemDefinitions.potato.weightGrams;
    if (inventoryWeightGrams(items) + weight > inventorySettings.maxWeightGrams)
        return { blocked: 'weight' };

    const packed = [...items];
    const potatoes: HarvestedPotato[] = [];
    for (const source of potatoBedSources) {
        const item = {
            kind: 'potato',
            itemId: `${source}:restock:${String(worldTimeMs)}`,
            harvestedAtWorldMs: worldTimeMs,
        } as const;
        const cell = findInventorySpace({ items: packed, item });
        if (cell === null) return { blocked: 'space' };

        const potato = { ...item, cell };
        packed.push(potato);
        potatoes.push(potato);
    }

    return { blocked: null, potatoes };
};

export const changePotatoBed = ({
    siteId,
    action,
    locations,
    player,
    worldTimeMs,
}: {
    readonly siteId: string;
    readonly action: PotatoBedAction;
    readonly locations: readonly ItemLocation[];
    readonly player: PlayerMovementState;
    readonly worldTimeMs: number;
}): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId) return locations;

    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined) return locations;
    if (distanceBetween(player.position, site.potatoBed.position) > pickupSettings.rangeMeters)
        return locations;

    const part = action.kind === 'prepare' ? 'foundation' : 'potato-bed';
    const deck = locations.find(location => location.type === part);
    if (deck?.type !== part) return locations;

    const update = (potatoBed: PotatoBed, change?: { from: ItemLocation; to: ItemLocation }) =>
        locations.map((location): ItemLocation => {
            if (location === deck) return { ...deck, type: 'potato-bed', potatoBed };
            if (location === change?.from) return change.to;

            return location;
        });

    const { playerId } = player;
    const bed = walls.potatoBed;
    if (action.kind === 'prepare') return bed === null ? update('empty') : locations;
    if (action.kind === 'plant') {
        if (bed !== 'empty') return locations;

        const seed = locations.find(location => location.item.itemId === action.itemId);
        if (seed?.type !== 'container' || seed.playerId !== playerId) return locations;

        const { item } = seed;
        if (item.kind !== 'potato' || isFoodSpoiled(item, worldTimeMs)) return locations;

        // Keep the spent field ID for the row timer. Cooking requires the ID in the pack.
        return update(
            { plantedAtWorldMs: worldTimeMs },
            { from: seed, to: { type: 'consumed', item } },
        );
    }

    if (bed === null || bed === undefined || bed === 'empty') return locations;
    if (worldTimeMs < bed.plantedAtWorldMs) return locations;

    if (action.kind === 'water') {
        const plan = planWatering({ ...action, crop: bed, locations, playerId, worldTimeMs });
        if (plan === null) return locations;

        return update(plan.crop, { from: plan.bottle, to: plan.empty });
    }

    if (cropStatus(bed, worldTimeMs) !== 'ready') return locations;

    const harvest = planPotatoHarvest({ items: playerInventory(locations, playerId), worldTimeMs });
    if (harvest.blocked !== null) return locations;

    const retained = update('empty').filter(location => {
        if (location.type !== 'consumed' && location.type !== 'expired') return true;

        const source = restockPointId(location.item.itemId);

        return source === null || !potatoBedSources.includes(source);
    });

    const packed = harvest.potatoes.map(({ cell, ...item }): ItemLocation => ({
        type: 'container',
        playerId,
        cell,
        item,
    }));

    return [...retained, ...packed];
};
