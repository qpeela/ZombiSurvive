import {
    gutterGeneration,
    gutterItemId,
    type ItemLocation,
    type PlayerId,
    rackGeneration,
    rackItemId,
} from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';

type SalvageTarget = {
    readonly locations: readonly ItemLocation[];
    readonly playerId: PlayerId;
    readonly itemId: string;
};

// One record per kind follows the part through storage, installation and death.
// An old save has no record. Only expiry with the body unlocks the next generation.
const salvageSource = (kind: 'gutter' | 'dryingRack') => {
    const identify = kind === 'gutter' ? gutterItemId : rackItemId;
    const generation = kind === 'gutter' ? gutterGeneration : rackGeneration;
    const availableId = (locations: readonly ItemLocation[]): string | null => {
        const current = locations.find(location => location.item.kind === kind);
        if (current === undefined) return identify(1);
        if (current.type !== 'expired') return null;

        const last = generation(current.item.itemId);
        if (last === null || last === Number.MAX_SAFE_INTEGER) return null;

        return identify(last + 1);
    };

    const take = ({ locations, playerId, itemId }: SalvageTarget): readonly ItemLocation[] => {
        if (availableId(locations) !== itemId) return locations;

        const item = { kind, itemId };
        const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
        if (cell === null) return locations;

        return [
            ...locations.filter(location => location.item.kind !== kind),
            { type: 'container', playerId, item, cell },
        ];
    };

    return { availableId, take };
};

export const { availableId: stationGutterId, take: removeGutter } = salvageSource('gutter');
export const { availableId: foresterRackId, take: takeDryingRack } = salvageSource('dryingRack');
