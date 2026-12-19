import { sawmill } from '@zombi-survive/content';
import type { InventoryItem, ItemLocation } from '@zombi-survive/domain';

import { findInventorySpace } from './inventory.ts';

const plankSuffixes = Array.from(
    { length: sawmill.planksPerBundle },
    (_, index) => `:plank:${String(index + 1)}`,
);

/** Separate IDs keep a stale command for the bundle from targeting either board. */
export const plankBundleId = (itemId: string): string | null => {
    const suffix = plankSuffixes.find(ending => itemId.endsWith(ending));

    return suffix === undefined ? null : itemId.slice(0, -suffix.length);
};

/** A new harvest supersedes the last deadline. Keep split batches while any board survives. */
export const dropExpiredPlankBatches = (
    locations: readonly ItemLocation[],
): readonly ItemLocation[] => {
    const expired = new Set(
        locations
            .filter(location => {
                const lost = location.type === 'expired' || location.type === 'consumed';

                return lost && location.item.kind === 'plank';
            })
            .map(location => location.item.itemId),
    );
    if (expired.size < sawmill.planksPerBundle) return locations;

    return locations.filter(({ item }) => {
        if (!expired.has(item.itemId)) return true;

        const bundleId = plankBundleId(item.itemId);

        return bundleId === null || !plankSuffixes.every(suffix => expired.has(bundleId + suffix));
    });
};

/** Plan the entire output against the pack after releasing the bundle. */
export const sawFirewood = (
    items: readonly InventoryItem[],
    bundleId: string,
): readonly InventoryItem[] | null => {
    const bundle = items.find(item => item.itemId === bundleId);
    if (bundle?.kind !== 'firewood') return null;

    const remaining = items.filter(item => item !== bundle);
    const planks: InventoryItem[] = [];
    for (const suffix of plankSuffixes) {
        const item = { kind: 'plank', itemId: bundleId + suffix } as const;
        const cell = findInventorySpace({ items: [...remaining, ...planks], item });
        if (cell === null) return null;

        planks.push({ ...item, cell });
    }

    return planks;
};
