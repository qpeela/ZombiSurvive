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
type CropStatus = 'dry' | 'wet' | 'ready';

const plantedTomato = (locations: readonly ItemLocation[]): Plot | undefined =>
    locations.find(location => location.type === 'planted');

// Each crop carries the ID of its future fruit. Keep the original seed ID for the first one.
export const startTomatoRegrowth = (plantedAtWorldMs: number): Plot => ({
    type: 'planted',
    item: { kind: 'seeds', itemId: `${garden.seeds.itemId}:restock:${String(plantedAtWorldMs)}` },
    plantedAtWorldMs,
});

// Only completed wet intervals are stored. No chunk ticks or wall clock are needed.
const growthMs = (plot: Plot, worldTimeMs: number): number => {
    if (plot.wateredAtWorldMs === undefined) return 0;
    const elapsed = Math.max(0, worldTimeMs - plot.wateredAtWorldMs);
    return (plot.grownMs ?? 0) + Math.min(garden.moistureMs, elapsed);
};

const cropStatus = (plot: Plot, worldTimeMs: number): CropStatus => {
    if (growthMs(plot, worldTimeMs) >= garden.maturityMs) return 'ready';

    const isWet =
        plot.wateredAtWorldMs !== undefined &&
        worldTimeMs - plot.wateredAtWorldMs < garden.moistureMs;

    return isWet ? 'wet' : 'dry';
};

export const gardenCrop = (
    locations: readonly ItemLocation[],
    worldTimeMs: number,
): { readonly itemId: string; readonly status: CropStatus } | undefined => {
    const plot = plantedTomato(locations);
    if (plot === undefined) return;

    return { itemId: plot.item.itemId, status: cropStatus(plot, worldTimeMs) };
};

export const gardenStatus = (
    locations: readonly ItemLocation[],
    worldTimeMs: number,
): 'empty' | CropStatus => gardenCrop(locations, worldTimeMs)?.status ?? 'empty';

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
    cropId = garden.seeds.itemId,
}: PlotInput & {
    readonly revision: number;
    readonly cropId?: string;
}): readonly ItemLocation[] => {
    const plot = plantedTomato(locations);
    if (plot?.item.itemId !== cropId) return locations;

    const isDry = cropStatus(plot, worldTimeMs) === 'dry';
    const isStarted = worldTimeMs >= plot.plantedAtWorldMs;
    if (!isDry || !isStarted) return locations;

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
    const plot = plantedTomato(locations);
    if (plot?.item.itemId !== itemId) return locations;

    if (cropStatus(plot, worldTimeMs) !== 'ready') return locations;

    const item = { kind: 'tomato', itemId, harvestedAtWorldMs: worldTimeMs } as const;
    const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
    if (cell === null) return locations;

    const next: ItemLocation[] = [];
    for (const location of locations) {
        // Only the original packet needs a permanent record in the chunk manifest.
        const isSpent = location.type === 'consumed' || location.type === 'expired';
        const isTomato = location.item.kind === 'tomato';
        const isOriginal = location.item.itemId === garden.seeds.itemId;
        if (isSpent && isTomato && !isOriginal) continue;

        next.push(location === plot ? { type: 'container', item, cell, playerId } : location);
    }

    next.push(startTomatoRegrowth(worldTimeMs));

    return next;
};
