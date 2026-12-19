import { farmstead } from '@zombi-survive/content';
import { isPotatoProduct, type ItemLocation, restockPointId } from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';

/** Unharvested tubers stay in the soil. A late visit starts just one new cycle. */
export const harvestPotato = ({
    rowId,
    revision,
    readyAtWorldMs,
    worldTimeMs,
    locations,
    playerId,
}: {
    readonly rowId: (typeof farmstead.rows)[number]['id'];
    readonly revision: number;
    readonly readyAtWorldMs: number;
    readonly worldTimeMs: number;
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
}): { readonly locations: readonly ItemLocation[]; readonly readyAtWorldMs: number } | null => {
    const isCurrent = revision === readyAtWorldMs;
    const isRipe = worldTimeMs >= readyAtWorldMs;
    if (!isCurrent || !isRipe) return null;

    const nextReadyAtWorldMs = worldTimeMs + farmstead.maturityMs;
    if (!Number.isSafeInteger(nextReadyAtWorldMs)) return null;

    const item = {
        kind: 'potato',
        itemId: `${rowId}:restock:${String(nextReadyAtWorldMs)}`,
        harvestedAtWorldMs: worldTimeMs,
    } as const;
    const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
    if (cell === null) return null;

    // Keep the latest record per row for save validation, plus all surviving items.
    const retained = locations.filter(location => {
        const isSpent = location.type === 'expired' || location.type === 'consumed';
        if (!isSpent || !isPotatoProduct(location.item.kind)) return true;

        return restockPointId(location.item.itemId) !== rowId;
    });

    return {
        readyAtWorldMs: nextReadyAtWorldMs,
        locations: [...retained, { type: 'container', playerId, item, cell }],
    };
};
