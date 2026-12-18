import {
    fridge,
    garden,
    groceryApple,
    groceryCrate,
    isGroceryStock,
    rationLoot,
    workbench,
    workshopCrate,
    workshopRation,
    workshopWater,
    worldGenerationSettings,
} from '@zombi-survive/content';
import { copyItem, type GroundItem, type ItemLocation } from '@zombi-survive/domain';
import { generateChunkLoot, warehouseLoot } from '@zombi-survive/worldgen';

const isWorkshopStock = (itemId: string): boolean =>
    itemId === workshopCrate.cloth.itemId ||
    itemId === workshopCrate.tablet.itemId ||
    itemId === workshopCrate.stock.itemId;

const legacyLootKinds = new Set(['weapon', 'ammo', 'bandage']);
const warehouseLootIds = new Set(warehouseLoot.map(item => item.itemId));

export const isWarehouseLootId = (itemId: string): boolean => warehouseLootIds.has(itemId);

const invalid = (): never => {
    throw new Error('Solo save contains an invalid chunk loot registry.');
};

export const chunkLootForKey = (key: string): readonly GroundItem[] => {
    const coordinates = key.split(',');
    const chunkX = Number(coordinates[0]);
    const chunkY = Number(coordinates[1]);
    const isCanonical = key === `${String(chunkX)},${String(chunkY)}`;
    if (!isCanonical || coordinates.length !== 2) return invalid();

    const loot = generateChunkLoot({
        seed: worldGenerationSettings.initialSeed,
        generatorVersion: worldGenerationSettings.generatorVersion,
        chunkX,
        chunkY,
    });
    if (loot.length === 0) return invalid();

    return loot;
};

export const initialChunkLootLocation = (item: GroundItem): ItemLocation => initialLootAt(item, 0);

export const initialLootAt = (item: GroundItem, worldTimeMs: number): ItemLocation => {
    if (item.itemId === fridge.stock.itemId && item.kind === 'apple')
        return {
            type: 'storage',
            storageId: fridge.id,
            item: {
                itemId: item.itemId,
                kind: item.kind,
                harvestedAtWorldMs: worldTimeMs,
                chilledAtWorldMs: worldTimeMs,
            },
        };

    if (item.kind === 'apple')
        return { type: 'ground', item: { ...item, harvestedAtWorldMs: worldTimeMs } };

    if (isGroceryStock(item.itemId))
        return { type: 'storage', item: copyItem(item), storageId: groceryCrate.id };

    return isWorkshopStock(item.itemId)
        ? { type: 'storage', item: copyItem(item), storageId: workshopCrate.id }
        : { type: 'ground', item };
};

export const chunkLootKeyFromItemId = (itemId: string): string | null => {
    if (!itemId.startsWith('chunk-loot-v1:')) return null;
    const match = /^chunk-loot-v1:(-?\d+):(-?\d+):(.+)$/.exec(itemId);
    if (match === null) return invalid();
    const isLegacyKind = legacyLootKinds.has(match[3] ?? '');
    const isSurvivalSupply =
        itemId === workbench.kit.itemId ||
        itemId === workbench.spare.itemId ||
        itemId === garden.seeds.itemId ||
        itemId === fridge.stock.itemId ||
        itemId === groceryApple.itemId ||
        isGroceryStock(itemId) ||
        itemId === workshopRation.itemId ||
        itemId === workshopWater.item.itemId ||
        itemId === rationLoot.item.itemId ||
        isWorkshopStock(itemId);
    if (!isLegacyKind && !isWarehouseLootId(itemId) && !isSurvivalSupply) return invalid();
    const key = `${match[1] ?? ''},${match[2] ?? ''}`;
    if (key !== `${String(Number(match[1]))},${String(Number(match[2]))}`) return invalid();

    return key;
};

/** Independent expected keys detect lost item records instead of regenerating them. */
export const readSavedLootChunks = (value: unknown): readonly string[] => {
    if (typeof value !== 'string') return invalid();
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return invalid();
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const key of parsed as unknown[]) {
        if (typeof key !== 'string' || key.length > 32 || seen.has(key)) return invalid();
        chunkLootForKey(key);
        seen.add(key);
        keys.push(key);
    }

    return keys;
};
