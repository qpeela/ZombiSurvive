import { garden } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';

type PlotInput = {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly itemId: string;
    readonly worldTimeMs: number;
};

type Plot = Extract<ItemLocation, { type: 'planted' }>;

// Only completed wet intervals are stored. No chunk ticks or wall clock are needed.
const growthMs = (plot: Plot, worldTimeMs: number): number => {
    if (plot.wateredAtWorldMs === undefined) return 0;
    const elapsed = Math.max(0, worldTimeMs - plot.wateredAtWorldMs);
    return (plot.grownMs ?? 0) + Math.min(garden.moistureMs, elapsed);
};

export const gardenStatus = (
    locations: readonly ItemLocation[],
    worldTimeMs: number,
): 'empty' | 'dry' | 'wet' | 'ready' | 'harvested' => {
    const plot = locations.find(location => location.item.itemId === garden.seeds.itemId);
    if (plot?.item.kind === 'tomato') return 'harvested';
    if (plot?.type !== 'planted') return 'empty';
    if (growthMs(plot, worldTimeMs) >= garden.maturityMs) return 'ready';
    if (
        plot.wateredAtWorldMs === undefined ||
        worldTimeMs - plot.wateredAtWorldMs >= garden.moistureMs
    )
        return 'dry';

    return 'wet';
};

export const plantSeeds = ({
    locations,
    playerId,
    itemId,
    worldTimeMs,
}: PlotInput): readonly ItemLocation[] => {
    if (itemId !== garden.seeds.itemId || gardenStatus(locations, worldTimeMs) !== 'empty')
        return locations;

    const seeds = locations.find(location => location.item.itemId === itemId);
    if (seeds?.type !== 'container' || seeds.playerId !== playerId || seeds.item.kind !== 'seeds')
        return locations;

    const item = seeds.item;
    return locations.map(location =>
        location === seeds ? { type: 'planted', item, plantedAtWorldMs: worldTimeMs } : location,
    );
};

export const waterGarden = ({
    locations,
    playerId,
    itemId,
    worldTimeMs,
    revision,
}: PlotInput & { readonly revision: number }): readonly ItemLocation[] => {
    const plot = locations.find(location => location.type === 'planted');
    if (
        plot === undefined ||
        gardenStatus(locations, worldTimeMs) !== 'dry' ||
        worldTimeMs < plot.plantedAtWorldMs
    )
        return locations;

    const bottle = locations.find(location => location.item.itemId === itemId);
    if (bottle?.type !== 'container' || bottle.playerId !== playerId) return locations;

    const water = bottle.item;
    if (water.kind !== 'waterBottle' || water.servings !== 1 || water.isRainwater !== true)
        return locations;
    if (water.revision !== revision || !Number.isSafeInteger(revision + 1)) return locations;

    return locations.map((location): ItemLocation => {
        if (location === plot) {
            const grownMs = growthMs(plot, worldTimeMs);
            return {
                ...plot,
                wateredAtWorldMs: worldTimeMs,
                ...(grownMs === 0 ? {} : { grownMs }),
            };
        }
        if (location === bottle)
            return {
                ...bottle,
                item: { kind: 'waterBottle', itemId, revision: revision + 1, servings: 0 },
            };

        return location;
    });
};

export const harvestTomato = ({
    locations,
    playerId,
    itemId,
    worldTimeMs,
}: PlotInput): readonly ItemLocation[] => {
    if (itemId !== garden.seeds.itemId || gardenStatus(locations, worldTimeMs) !== 'ready')
        return locations;
    const item = { kind: 'tomato', itemId, harvestedAtWorldMs: worldTimeMs } as const;
    const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
    if (cell === null) return locations;

    return locations.map(location =>
        location.type === 'planted' && location.item.itemId === itemId
            ? { type: 'container', item, cell, playerId }
            : location,
    );
};
