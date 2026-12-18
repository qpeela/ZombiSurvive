import { garden } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

type PlotInput = {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly itemId: string;
    readonly worldTimeMs: number;
};

export const gardenStatus = (locations: readonly ItemLocation[]): 'empty' | 'dry' | 'wet' => {
    const plot = locations.find(location => location.type === 'planted');
    if (plot === undefined) return 'empty';

    return plot.wateredAtWorldMs === undefined ? 'dry' : 'wet';
};

export const plantSeeds = ({
    locations,
    playerId,
    itemId,
    worldTimeMs,
}: PlotInput): readonly ItemLocation[] => {
    if (itemId !== garden.seeds.itemId || gardenStatus(locations) !== 'empty') return locations;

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
        plot.wateredAtWorldMs !== undefined ||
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
        if (location === plot) return { ...plot, wateredAtWorldMs: worldTimeMs };
        if (location === bottle)
            return {
                ...bottle,
                item: { kind: 'waterBottle', itemId, revision: revision + 1, servings: 0 },
            };

        return location;
    });
};
