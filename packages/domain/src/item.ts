import type { WorldPosition } from './movement.ts';
import type { MeleeWeaponId } from './weapon.ts';

export type PistolItem = {
    readonly itemId: string;
    readonly kind: 'pistol';
    readonly rounds: number;
    readonly magazineCapacity: number;
    /** Persisted compare-and-set token; old instances begin at zero. */
    readonly revision?: number;
};
export type AmmoStack = {
    readonly itemId: string;
    readonly kind: 'ammo9mm';
    readonly quantity: number;
};

export type BandageItem = { readonly itemId: string; readonly kind: 'bandage' };
export type WaterBottle = {
    readonly itemId: string;
    readonly kind: 'waterBottle';
    readonly servings: 0 | 1;
    /** Legacy save and wire flag for untreated water, from either the barrel or the spring. */
    readonly isRainwater?: true;
    /** Content revision for refills and treatment. Original bottles predate this field. */
    readonly revision?: number;
};
export type RepairKit = { readonly itemId: string; readonly kind: 'repairKit' };
export type WaterTablet = { readonly itemId: string; readonly kind: 'waterTablet' };
export type RationItem = { readonly itemId: string; readonly kind: 'ration' };
export type AppleItem = {
    readonly itemId: string;
    readonly kind: 'apple';
    readonly harvestedAtWorldMs: number;
    readonly chilledAtWorldMs?: number;
};
export type TomatoItem = Omit<AppleItem, 'kind'> & { readonly kind: 'tomato' };
export type DriedTomatoItem = Omit<AppleItem, 'kind'> & { readonly kind: 'dried-tomato' };
export type PotatoItem = Omit<AppleItem, 'kind'> & { readonly kind: 'potato' };
export type PotatoStewItem = Omit<AppleItem, 'kind'> & { readonly kind: 'potato-stew' };
export type StewItem = Omit<AppleItem, 'kind'> & { readonly kind: 'stew' };
export type ClubItem = {
    readonly itemId: string;
    readonly kind: 'club';
    readonly durability?: number;
};
export type SeedsItem = { readonly kind: 'seeds'; readonly itemId: string };
export type FirewoodItem = { readonly kind: 'firewood'; readonly itemId: string };
export type Item =
    | { readonly kind: 'dryingRack'; readonly itemId: string }
    | { readonly kind: 'gutter'; readonly itemId: string }
    | { readonly kind: 'hearthStones'; readonly itemId: string }
    | { readonly kind: 'plank'; readonly itemId: string }
    | FirewoodItem
    | SeedsItem
    | ClubItem
    | TomatoItem
    | DriedTomatoItem
    | PotatoItem
    | PotatoStewItem
    | StewItem
    | AppleItem
    | BandageItem
    | RationItem
    | { readonly kind: 'cloth'; readonly itemId: string }
    | RepairKit
    | WaterTablet
    | WaterBottle
    | { readonly itemId: string; readonly kind: Exclude<MeleeWeaponId, 'club'> }
    | PistolItem
    | AmmoStack;
export type GroundItem = Item & { readonly position: WorldPosition };

const partIdentity = (prefix: string) => {
    const itemId = (generation: number): string => prefix + String(generation);
    const generation = (value: unknown): number | null => {
        if (typeof value !== 'string' || !value.startsWith(prefix)) return null;

        const number = Number(value.slice(prefix.length));
        const isPositive = Number.isSafeInteger(number) && number > 0;

        return isPositive && value === itemId(number) ? number : null;
    };

    return { itemId, generation };
};

export const { itemId: gutterItemId, generation: gutterGeneration } =
    partIdentity('station-gutter:');
export const { itemId: rackItemId, generation: rackGeneration } = partIdentity('forester-rack:');

export const isTomatoProduct = (
    kind: unknown,
): kind is TomatoItem['kind'] | DriedTomatoItem['kind'] =>
    kind === 'tomato' || kind === 'dried-tomato';

/** Both forms retain the harvested tuber's identity and row timer. */
export const isPotatoProduct = (
    kind: unknown,
): kind is PotatoItem['kind'] | PotatoStewItem['kind'] =>
    kind === 'potato' || kind === 'potato-stew';

/** Copy item state without retaining a ground position or inventory cell. */
export const copyItem = (item: Item): Item => {
    const base = { itemId: item.itemId, kind: item.kind };

    if (item.kind === 'club' && item.durability !== undefined)
        return { itemId: item.itemId, kind: item.kind, durability: item.durability };
    if ('harvestedAtWorldMs' in item)
        return {
            ...base,
            kind: item.kind,
            harvestedAtWorldMs: item.harvestedAtWorldMs,
            ...(item.chilledAtWorldMs === undefined
                ? {}
                : { chilledAtWorldMs: item.chilledAtWorldMs }),
        };

    if (item.kind === 'waterBottle')
        return {
            ...base,
            kind: item.kind,
            servings: item.servings,
            ...(item.isRainwater === true ? { isRainwater: true } : {}),
            ...(item.revision === undefined ? {} : { revision: item.revision }),
        };
    if (item.kind === 'ammo9mm')
        return { itemId: item.itemId, kind: item.kind, quantity: item.quantity };
    if (item.kind === 'pistol')
        return {
            itemId: item.itemId,
            kind: 'pistol',
            ...(item.revision === undefined ? {} : { revision: item.revision }),
            rounds: item.rounds,
            magazineCapacity: item.magazineCapacity,
        };
    return { ...base, kind: item.kind };
};
