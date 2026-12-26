import { inventorySettings, itemDefinitions } from '@zombi-survive/content';
import type { InventoryItem } from '@zombi-survive/domain';
import { findInventorySpace, inventoryWeightGrams } from '@zombi-survive/simulation';

const partInfo = (kind: 'gutter' | 'dryingRack') => {
    const { name, columns, rows, weightGrams } = itemDefinitions[kind];
    const size = `${String(columns)} × ${String(rows)}`;
    const label = `${name} · ${String(weightGrams)} г · ${size}`;
    const reason = (items: readonly InventoryItem[], itemId: string): string | null => {
        const freeGrams = inventorySettings.maxWeightGrams - inventoryWeightGrams(items);
        if (freeGrams < weightGrams)
            return `Перегруз. Освободите ещё ${String(weightGrams - freeGrams)} г в рюкзаке.`;

        const cell = findInventorySpace({ items, item: { kind, itemId } });
        if (cell !== null) return null;

        return rows === 1
            ? `Освободите место ${size} в одном ряду.`
            : `Освободите квадрат ${size} в рюкзаке.`;
    };

    return { label, reason };
};

export const gutterInfo = partInfo('gutter');
export const rackInfo = partInfo('dryingRack');
