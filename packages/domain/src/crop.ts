export type CropGrowth = {
    readonly plantedAtWorldMs: number;
    readonly wateredAtWorldMs?: number;
    readonly grownMs?: number;
};

export type PotatoBed = 'empty' | CropGrowth;

export type PotatoBedAction =
    | { readonly kind: 'prepare' }
    | { readonly kind: 'plant'; readonly itemId: string }
    | { readonly kind: 'water'; readonly itemId: string; readonly revision: number }
    | { readonly kind: 'harvest' };

const isTime = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export const isCropGrowth = (value: unknown): value is CropGrowth => {
    if (typeof value !== 'object' || value === null || !('plantedAtWorldMs' in value)) return false;

    const { plantedAtWorldMs } = value;
    if (!isTime(plantedAtWorldMs)) return false;

    const wateredAtWorldMs = 'wateredAtWorldMs' in value ? value.wateredAtWorldMs : undefined;
    const grownMs = 'grownMs' in value ? value.grownMs : undefined;
    if (wateredAtWorldMs === undefined) return grownMs === undefined;
    if (!isTime(wateredAtWorldMs) || wateredAtWorldMs < plantedAtWorldMs) return false;

    return (
        grownMs === undefined || (isTime(grownMs) && grownMs <= wateredAtWorldMs - plantedAtWorldMs)
    );
};
