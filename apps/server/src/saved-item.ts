import {
    ammoSettings,
    baseBed,
    baseSites,
    clubMaxDurability,
    deadwood,
    farmstead,
    fenceSettings,
    fireTower,
    foundation,
    fridge,
    garden,
    groceryCrate,
    initialGroundItem,
    isGroceryStock,
    pistolSettings,
    potatoBedSources,
    rainBarrel,
    roofSettings,
    sawmill,
    supplyChest,
    towerCache,
    workshopCrate,
} from '@zombi-survive/content';
import {
    type ChestSlot,
    copyItem,
    type CropGrowth,
    type GroundItem,
    gutterGeneration,
    type InventoryItem,
    isChestSlot,
    isCropGrowth,
    isMeleeWeaponId,
    isPotatoProduct,
    isTomatoProduct,
    isWeaponId,
    type Item,
    type ItemLocation,
    rackGeneration,
    restockPointId,
} from '@zombi-survive/domain';
import {
    isTowerSupply,
    placeInventoryItem,
    plankBundleId,
    startTomatoRegrowth,
} from '@zombi-survive/simulation';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const invalidItem = (): never => {
    throw new Error('Solo save contains an invalid item location.');
};

/** Schema v3 has exactly the existing starter item; no loot is regenerated on load. */
export const readSavedItem = (value: unknown, playerId: string): ItemLocation => {
    if (typeof value !== 'string' || value.length > 2048) {
        return invalidItem();
    }

    const saved: unknown = JSON.parse(value);

    if (!isRecord(saved) || !isRecord(saved['item'])) {
        return invalidItem();
    }

    const item = saved['item'];
    const isKnownItem =
        item['itemId'] === initialGroundItem.itemId && item['kind'] === initialGroundItem.kind;

    if (!isKnownItem) {
        return invalidItem();
    }

    if (saved['type'] === 'ground') {
        const position = item['position'];
        const hasNoOwner = saved['playerId'] === undefined && saved['cell'] === undefined;

        if (!hasNoOwner || !isRecord(position)) {
            return invalidItem();
        }

        const isSpawn =
            position['xMeters'] === initialGroundItem.position.xMeters &&
            position['yMeters'] === initialGroundItem.position.yMeters;

        if (!isSpawn) {
            return invalidItem();
        }

        return {
            type: 'ground',
            item: { ...initialGroundItem, position: { ...initialGroundItem.position } },
        };
    }

    const cell = saved['cell'];
    const isOwner = saved['type'] === 'container' && saved['playerId'] === playerId;

    if (!isOwner || !isRecord(cell) || item['position'] !== undefined) {
        return invalidItem();
    }

    const column = cell['column'];
    const row = cell['row'];

    if (typeof column !== 'number' || typeof row !== 'number') {
        return invalidItem();
    }

    const placed = placeInventoryItem({
        items: [],
        item: initialGroundItem,
        cell: { column, row },
    });

    if (placed === null) {
        return invalidItem();
    }

    return {
        type: 'container',
        playerId,
        item: copyItem(initialGroundItem),
        cell: { column, row },
    };
};

export const copyItemLocation = (location: ItemLocation): ItemLocation => {
    if (location.type === 'ground') {
        return {
            type: 'ground',
            item: { ...location.item, position: { ...location.item.position } },
        };
    }

    if (location.type === 'roof-gutter')
        return { ...location, item: { ...location.item }, collector: { ...location.collector } };

    if (location.type === 'potato-bed') {
        const { potatoBed } = location;

        return {
            ...location,
            item: { ...location.item },
            potatoBed: potatoBed === 'empty' ? potatoBed : { ...potatoBed },
        };
    }
    if (location.type === 'yard-hearth') return { ...location, item: { ...location.item } };
    if (location.type === 'hearth-rack') return { ...location, item: { ...location.item } };
    if (
        location.type === 'foundation' ||
        location.type === 'bed' ||
        location.type === 'chest' ||
        location.type === 'tower-cache' ||
        location.type === 'roof' ||
        location.type === 'wall' ||
        location.type === 'gate'
    )
        return { ...location, item: { ...location.item } };
    if (location.type === 'planted') return { ...location, item: { ...location.item } };
    if (location.type === 'consumed') return { ...location, item: { ...location.item } };
    if (location.type === 'expired') return { ...location, item: { ...location.item } };

    if (location.type === 'corpse' || location.type === 'storage') {
        return { ...location, item: { ...location.item } };
    }

    if (location.type === 'hands') {
        return { type: 'hands', playerId: location.playerId, item: { ...location.item } };
    }

    return { ...location, item: { ...location.item }, cell: { ...location.cell } };
};

const isPotatoSource = (source: string | null): boolean =>
    source !== null &&
    (potatoBedSources.includes(source) || farmstead.rows.some(row => row.id === source));

const readGrowth = (value: unknown): CropGrowth => {
    if (!isCropGrowth(value)) return invalidItem();

    const { plantedAtWorldMs, wateredAtWorldMs, grownMs } = value;
    if (grownMs !== undefined && grownMs >= garden.maturityMs) return invalidItem();

    return {
        plantedAtWorldMs,
        ...(wateredAtWorldMs === undefined ? {} : { wateredAtWorldMs }),
        ...(grownMs === undefined ? {} : { grownMs }),
    };
};

const readKnownItem = (
    item: Record<string, unknown>,
    playerId: string,
    worldLoot: ReadonlyMap<string, GroundItem>,
): Item => {
    const kind = item['kind'];
    const itemId = item['itemId'];
    if (typeof itemId !== 'string') return invalidItem();
    // Board IDs and complete batches are checked against the entire manifest below.
    if (kind === 'plank') return { kind, itemId };

    if (kind === 'gutter' || kind === 'dryingRack') {
        const generation = kind === 'gutter' ? gutterGeneration : rackGeneration;
        if (generation(itemId) === null) return invalidItem();

        return { kind, itemId };
    }

    if (kind === 'hearthStones') {
        if (!baseSites.some(site => site.stonePile.item.itemId === itemId)) return invalidItem();

        return { kind, itemId };
    }

    if (kind === 'firewood') {
        if (restockPointId(itemId) !== deadwood.id) return invalidItem();

        return { kind, itemId };
    }

    if (kind === 'apple' || kind === 'stew' || isTomatoProduct(kind) || isPotatoProduct(kind)) {
        const harvestedAtWorldMs = item['harvestedAtWorldMs'];
        const source = worldLoot.get(itemId)?.kind;
        const expectedSource = isTomatoProduct(kind) ? 'seeds' : 'apple';
        const pointId = restockPointId(itemId);
        const isKnown = isPotatoProduct(kind) ? isPotatoSource(pointId) : source === expectedSource;
        const isTime =
            typeof harvestedAtWorldMs === 'number' &&
            Number.isSafeInteger(harvestedAtWorldMs) &&
            harvestedAtWorldMs >= 0;
        if (!isKnown || !isTime) return invalidItem();

        if (pointId !== null && potatoBedSources.includes(pointId)) {
            // Cooling or cooking can advance the effective harvest time, never move it back.
            const pickedAt = Number(itemId.split(':').at(-1));
            if (pickedAt === 0 || pickedAt > harvestedAtWorldMs) return invalidItem();
        }

        const chilledAtWorldMs = item['chilledAtWorldMs'];
        if (chilledAtWorldMs === undefined) return { itemId, kind, harvestedAtWorldMs };
        if (
            typeof chilledAtWorldMs !== 'number' ||
            !Number.isSafeInteger(chilledAtWorldMs) ||
            chilledAtWorldMs < harvestedAtWorldMs
        )
            return invalidItem();

        return { itemId, kind, harvestedAtWorldMs, chilledAtWorldMs };
    }

    if (
        kind === 'seeds' ||
        kind === 'cloth' ||
        kind === 'ration' ||
        kind === 'repairKit' ||
        kind === 'waterTablet'
    ) {
        if (worldLoot.get(itemId)?.kind !== kind) return invalidItem();
        return { itemId, kind };
    }
    if (kind === 'waterBottle') {
        const servings = item['servings'];
        if (worldLoot.get(itemId)?.kind !== kind || (servings !== 0 && servings !== 1))
            return invalidItem();
        const rain = item['isRainwater'];
        const revision = item['revision'];
        if (rain !== undefined && (rain !== true || servings !== 1 || revision === undefined))
            return invalidItem();
        if (revision === undefined) return { itemId, kind, servings };
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
            return invalidItem();

        return {
            itemId,
            kind,
            servings,
            revision,
            ...(rain === true ? { isRainwater: true } : {}),
        };
    }
    if (kind === 'bandage') {
        const isStarter = itemId === initialGroundItem.itemId;
        const source = worldLoot.get(itemId);
        const crafted = source?.kind === 'cloth' && itemId === workshopCrate.cloth.itemId;
        if (!isStarter && source?.kind !== kind && !crafted) return invalidItem();

        return { itemId, kind };
    }
    if (kind === 'ammo9mm') {
        const spawn = worldLoot.get(itemId);
        const quantity = item['quantity'];
        const isQuantity =
            typeof quantity === 'number' &&
            Number.isSafeInteger(quantity) &&
            quantity >= 0 &&
            quantity <= ammoSettings.stackQuantity;
        if (spawn?.kind !== kind || !isQuantity) return invalidItem();
        return { itemId, kind, quantity };
    }
    if (!isWeaponId(kind)) return invalidItem();
    const spawn = worldLoot.get(itemId);
    const isStarter = isMeleeWeaponId(kind) && itemId === `${playerId}:${kind}`;
    const isWorld = spawn !== undefined && spawn.kind === kind;
    if (!isStarter && !isWorld) return invalidItem();
    if (kind === 'club' && 'durability' in item) {
        const durability = item['durability'];
        if (
            typeof durability !== 'number' ||
            !Number.isSafeInteger(durability) ||
            durability < 0 ||
            durability > clubMaxDurability
        )
            return invalidItem();

        return { itemId, kind, durability };
    }

    if (kind === 'pistol') {
        const rounds = item['rounds'];
        const magazineCapacity = item['magazineCapacity'];
        const revision = item['revision'];
        const isRevision =
            revision === undefined ||
            (typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0);
        if (!isRevision) return invalidItem();
        const isCapacity = magazineCapacity === pistolSettings.magazineCapacity;
        const isRounds =
            typeof rounds === 'number' &&
            Number.isSafeInteger(rounds) &&
            rounds >= 0 &&
            rounds <= pistolSettings.magazineCapacity;
        if (!isCapacity || !isRounds) return invalidItem();
        return {
            itemId,
            kind,
            rounds,
            magazineCapacity: pistolSettings.magazineCapacity,
            ...(revision === undefined ? {} : { revision }),
        };
    }
    return { itemId, kind };
};

// A harvested packet always has exactly one successor growing in the plot.
const validateGarden = (locations: readonly ItemLocation[]): void => {
    let hasFirstFruit = false;
    let activeStartMs: number | undefined;
    let latestFruitStartMs = -1;
    for (const location of locations) {
        const { item } = location;
        if (item.itemId === garden.seeds.itemId) {
            hasFirstFruit = isTomatoProduct(item.kind);
            continue;
        }

        if (item.kind === 'seeds') {
            if (location.type !== 'planted') return invalidItem();
            if (activeStartMs !== undefined) return invalidItem();

            activeStartMs = location.plantedAtWorldMs;
            if (item.itemId !== startTomatoRegrowth(activeStartMs).item.itemId)
                return invalidItem();
        }

        if (item.kind === 'tomato' || item.kind === 'dried-tomato') {
            // Refrigeration can move the effective harvest time forward, never backwards.
            const startMs = Number(item.itemId.split(':').at(-1));
            if (startMs >= item.harvestedAtWorldMs) return invalidItem();

            latestFruitStartMs = Math.max(latestFruitStartMs, startMs);
        }
    }

    if (hasFirstFruit !== (activeStartMs !== undefined)) return invalidItem();
    if (latestFruitStartMs >= (activeStartMs ?? 0)) return invalidItem();
};

/** Validates the complete finite manifest, instance state and inventory together. */
export const readSavedItems = (
    value: unknown,
    playerId: string,
    worldLoot: readonly GroundItem[] = [],
    {
        isConsumableBandage = false,
        isLegacyGarden = false,
    }: { isConsumableBandage?: boolean; isLegacyGarden?: boolean } = {},
): readonly ItemLocation[] => {
    const maximumBytes = 64 * 1024 * 1024;
    if (typeof value !== 'string' || value.length > maximumBytes) return invalidItem();
    const saved: unknown = JSON.parse(value);
    if (!Array.isArray(saved)) return invalidItem();
    const restocked: GroundItem[] = [];
    const sawnBundles = new Map<string, number>();
    let gathered = 0;
    const uniqueParts = new Set<string>();
    const originalItems = new Map(worldLoot.map(item => [item.itemId, item]));
    for (const entry of saved as unknown[]) {
        if (!isRecord(entry) || !isRecord(entry['item'])) return invalidItem();
        const itemId = entry['item']['itemId'];
        if (typeof itemId !== 'string') return invalidItem();
        const itemKind = entry['item']['kind'];
        if (itemKind === 'gutter' || itemKind === 'dryingRack') {
            if (uniqueParts.has(itemKind)) return invalidItem();
            if ('storageId' in entry && entry['type'] !== 'storage') return invalidItem();
            if ('corpseId' in entry && entry['type'] !== 'corpse') return invalidItem();

            uniqueParts.add(itemKind);
            gathered++;
            continue;
        }

        if (entry['item']['kind'] === 'hearthStones') {
            gathered++;
            continue;
        }

        if (entry['item']['kind'] === 'plank') {
            const bundleId = plankBundleId(itemId);
            if (bundleId === null || restockPointId(bundleId) !== deadwood.id) return invalidItem();

            sawnBundles.set(bundleId, (sawnBundles.get(bundleId) ?? 0) + 1);
            gathered++;
            continue;
        }

        const pointId = restockPointId(itemId);
        if (pointId === null) continue;

        const isPotatoRow = isPotatoSource(pointId);
        if (pointId === deadwood.id || isPotatoRow) {
            const kind = entry['item']['kind'];
            const isExpected = isPotatoRow ? isPotatoProduct(kind) : kind === 'firewood';
            if (!isExpected) return invalidItem();

            gathered++;
            continue;
        }

        const point = originalItems.get(pointId);
        const isGarden = pointId === garden.seeds.itemId && point?.kind === 'seeds';
        const isRestockable =
            point?.kind === 'ammo9mm' || point?.kind === 'bandage' || (isGarden && !isLegacyGarden);
        if (!isRestockable || pointId === workshopCrate.stock.itemId) return invalidItem();

        restocked.push({ ...point, itemId });
    }
    const finiteItemCount = 4 + worldLoot.length + restocked.length + gathered;
    const hasCompleteManifest = saved.length === finiteItemCount + 1;
    const hasConsumedBandage = isConsumableBandage && saved.length === finiteItemCount;
    if (!hasCompleteManifest && !hasConsumedBandage) return invalidItem();
    const worldItems = new Map([...worldLoot, ...restocked].map(item => [item.itemId, item]));
    if (worldItems.size !== worldLoot.length + restocked.length) return invalidItem();
    const locations: ItemLocation[] = [];
    const ids = new Set<string>();
    let items: readonly InventoryItem[] = [];
    let hasHands = false;
    let itemsInFridge = 0;
    let itemsInCrate = 0;
    let foundationSiteId: string | undefined;
    let installedPlanks = 0;
    let roofPlanks = 0;
    let bedPlanks = 0;
    let chestPlanks = 0;
    let chestSlot: ChestSlot | undefined;
    let itemsInChest = 0;
    let cachePlanks = 0;
    let itemsInCache = 0;
    const wallIds = new Set<string>();
    let hasGate = false;
    let hasHearth = false;
    let hasPotatoBed = false;
    for (const entry of saved as unknown[]) {
        if (!isRecord(entry) || !isRecord(entry['item'])) return invalidItem();
        const rawItem = entry['item'];
        const item = readKnownItem(rawItem, playerId, worldItems);
        const isFence = entry['type'] === 'wall' || entry['type'] === 'gate';
        if ('durability' in rawItem && item.kind !== 'club' && !isFence) return invalidItem();
        const inFridge = entry['type'] === 'storage' && entry['storageId'] === fridge.id;
        const isChilled = rawItem['chilledAtWorldMs'] !== undefined;
        if (isChilled !== (inFridge && 'harvestedAtWorldMs' in item)) return invalidItem();
        if (item.kind === 'ammo9mm') {
            const isConsumed = entry['type'] === 'consumed';
            if (isConsumed !== (item.quantity === 0)) return invalidItem();
        }
        if (ids.has(item.itemId)) return invalidItem();
        ids.add(item.itemId);
        let location: ItemLocation;
        const isCollector = entry['type'] === 'roof-gutter';
        if (isCollector !== 'collector' in entry) return invalidItem();

        const isPotatoBed = entry['type'] === 'potato-bed';
        if (isPotatoBed !== 'potatoBed' in entry) return invalidItem();

        const isChest = entry['type'] === 'chest';
        const isBed = entry['type'] === 'bed';
        if (entry['type'] === 'tower-cache') {
            if (entry['siteId'] !== fireTower.id || item.kind !== 'plank') return invalidItem();

            const hasOwner = 'playerId' in entry || 'storageId' in entry || 'corpseId' in entry;
            if (hasOwner || 'cell' in entry || 'position' in rawItem) return invalidItem();

            cachePlanks++;
            location = { type: 'tower-cache', siteId: fireTower.id, item };
        } else if (isCollector) {
            const site = baseSites.find(candidate => candidate.id === entry['siteId']);
            if (site === undefined || item.kind !== 'gutter') return invalidItem();
            if (foundationSiteId !== undefined && foundationSiteId !== site.id)
                return invalidItem();
            if ('playerId' in entry || 'cell' in entry || 'position' in rawItem)
                return invalidItem();

            const collector = entry['collector'];
            if (!isRecord(collector)) return invalidItem();

            const stockMs = collector['stockMs'];
            const worldTimeMs = collector['worldTimeMs'];
            if (typeof stockMs !== 'number' || !Number.isSafeInteger(stockMs) || stockMs < 0)
                return invalidItem();
            if (stockMs > rainBarrel.capacity * rainBarrel.rainMsPerServing) return invalidItem();
            if (
                typeof worldTimeMs !== 'number' ||
                !Number.isSafeInteger(worldTimeMs) ||
                worldTimeMs < 0
            )
                return invalidItem();

            foundationSiteId = site.id;
            location = {
                type: 'roof-gutter',
                siteId: site.id,
                item,
                collector: { stockMs, worldTimeMs },
            };
        } else if (entry['type'] === 'hearth-rack') {
            const site = baseSites.find(candidate => candidate.id === entry['siteId']);
            if (site === undefined || item.kind !== 'dryingRack') return invalidItem();
            if (foundationSiteId !== undefined && foundationSiteId !== site.id)
                return invalidItem();
            if ('playerId' in entry || 'cell' in entry || 'position' in rawItem)
                return invalidItem();

            foundationSiteId = site.id;
            location = { type: 'hearth-rack', siteId: site.id, item };
        } else if (entry['type'] === 'yard-hearth') {
            const site = baseSites.find(candidate => candidate.id === entry['siteId']);
            if (hasHearth || site === undefined || item.kind !== 'hearthStones')
                return invalidItem();
            if (foundationSiteId !== undefined && foundationSiteId !== site.id)
                return invalidItem();

            const deadline = entry['hearthUntilWorldMs'];
            const hasOwner = 'playerId' in entry || 'storageId' in entry || 'corpseId' in entry;
            if (hasOwner || 'cell' in entry || 'position' in rawItem) return invalidItem();
            if (typeof deadline !== 'number' || !Number.isSafeInteger(deadline) || deadline < 0)
                return invalidItem();

            hasHearth = true;
            foundationSiteId = site.id;
            location = { type: 'yard-hearth', siteId: site.id, item, hearthUntilWorldMs: deadline };
        } else if (
            entry['type'] === 'foundation' ||
            isPotatoBed ||
            entry['type'] === 'roof' ||
            isBed ||
            isChest ||
            isFence
        ) {
            const site = baseSites.find(candidate => candidate.id === entry['siteId']);
            if (site === undefined || item.kind !== 'plank') return invalidItem();
            if (foundationSiteId !== undefined && foundationSiteId !== site.id)
                return invalidItem();

            const hasOwner = 'playerId' in entry || 'storageId' in entry || 'corpseId' in entry;
            if (hasOwner || 'cell' in entry || 'position' in rawItem) return invalidItem();

            const durability = rawItem['durability'];
            if (durability !== undefined) {
                if (typeof durability !== 'number' || !Number.isSafeInteger(durability))
                    return invalidItem();
                if (durability <= 0 || durability > fenceSettings.maxHealth) return invalidItem();
            }

            const plank = durability === undefined ? item : { ...item, durability };
            foundationSiteId = site.id;
            if (entry['type'] === 'gate') {
                const isOpen = entry['isOpen'];
                const revision = entry['revision'];
                if (hasGate || 'sectionId' in entry || typeof isOpen !== 'boolean')
                    return invalidItem();
                if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
                    return invalidItem();

                hasGate = true;
                location = { type: 'gate', siteId: site.id, item: plank, isOpen, revision };
            } else if (entry['type'] === 'wall') {
                const section = site.sections.find(
                    candidate => candidate.id === entry['sectionId'],
                );
                if (section === undefined || section.isEntrance || wallIds.has(section.id))
                    return invalidItem();

                wallIds.add(section.id);
                location = { type: 'wall', siteId: site.id, sectionId: section.id, item: plank };
            } else if (isBed) {
                if (
                    'sectionId' in entry ||
                    'isOpen' in entry ||
                    'revision' in entry ||
                    'slot' in entry
                )
                    return invalidItem();

                bedPlanks++;
                location = { type: 'bed', siteId: site.id, item };
            } else if (isChest) {
                if ('sectionId' in entry || 'isOpen' in entry || 'revision' in entry)
                    return invalidItem();

                const slot = entry['slot'];
                if (!isChestSlot(slot)) return invalidItem();
                if (chestSlot !== undefined && chestSlot !== slot) return invalidItem();

                chestSlot = slot;
                chestPlanks++;
                location = { type: 'chest', siteId: site.id, slot, item };
            } else if (entry['type'] === 'roof') {
                if ('sectionId' in entry || 'isOpen' in entry || 'revision' in entry)
                    return invalidItem();
                roofPlanks++;
                location = { type: 'roof', siteId: site.id, item };
            } else {
                if ('sectionId' in entry) return invalidItem();
                installedPlanks++;
                if (isPotatoBed) {
                    if (hasPotatoBed) return invalidItem();

                    const bed = entry['potatoBed'];
                    const potatoBed = bed === 'empty' ? bed : readGrowth(bed);
                    if (potatoBed !== 'empty' && (potatoBed.grownMs ?? 0) % garden.moistureMs !== 0)
                        return invalidItem();

                    hasPotatoBed = true;
                    location = { type: 'potato-bed', siteId: site.id, item, potatoBed };
                } else location = { type: 'foundation', siteId: site.id, item };
            }
        } else if (entry['type'] === 'planted') {
            if (
                item.kind !== 'seeds' ||
                rawItem['position'] !== undefined ||
                'playerId' in entry ||
                'cell' in entry ||
                'corpseId' in entry ||
                'storageId' in entry
            )
                return invalidItem();
            location = { type: 'planted', item, ...readGrowth(entry) };
        } else if (entry['type'] === 'consumed') {
            if (
                !(
                    ((item.kind === 'plank' ||
                        item.kind === 'firewood' ||
                        item.kind === 'potato' ||
                        item.kind === 'potato-stew') &&
                        entry['storageId'] === undefined) ||
                    (item.kind === 'ammo9mm' && item.quantity === 0) ||
                    ((item.kind === 'bandage' ||
                        item.kind === 'tomato' ||
                        item.kind === 'dried-tomato' ||
                        item.kind === 'stew' ||
                        item.kind === 'apple' ||
                        item.kind === 'ration' ||
                        item.kind === 'repairKit' ||
                        item.kind === 'waterTablet') &&
                        worldItems.has(item.itemId))
                ) ||
                entry['playerId'] !== undefined ||
                entry['cell'] !== undefined ||
                entry['corpseId'] !== undefined ||
                rawItem['position'] !== undefined
            )
                return invalidItem();
            location = { type: 'consumed', item };
        } else if (entry['type'] === 'corpse' || entry['type'] === 'expired') {
            const corpseId = entry['corpseId'];
            const isUnowned =
                entry['playerId'] === undefined &&
                entry['cell'] === undefined &&
                rawItem['position'] === undefined;
            if (!isUnowned) return invalidItem();
            if (entry['type'] === 'corpse') {
                if (typeof corpseId !== 'string' || corpseId.length === 0 || corpseId.length > 128)
                    return invalidItem();
                location = { type: 'corpse', corpseId, item };
            } else {
                if (corpseId !== undefined) return invalidItem();
                location = { type: 'expired', item };
            }
        } else if (entry['type'] === 'storage') {
            const storageId = entry['storageId'];
            const isWorkshop =
                storageId === workshopCrate.id && worldItems.has(workshopCrate.stock.itemId);
            const isFridge = storageId === fridge.id && worldItems.has(fridge.stock.itemId);
            if (isFridge) {
                if (!('harvestedAtWorldMs' in item) && item.kind !== 'ration') return invalidItem();
                itemsInFridge++;
                if (itemsInFridge > fridge.capacity) return invalidItem();
            }

            const isGrocery = storageId === groceryCrate.id && isGroceryStock(item.itemId);
            const inChest = storageId === supplyChest.id;
            const inCache = storageId === towerCache.id;
            if (inCache) {
                itemsInCache++;
                if (itemsInCache > towerCache.capacity || !isTowerSupply(item))
                    return invalidItem();
            }

            const isUnowned =
                entry['playerId'] === undefined &&
                entry['cell'] === undefined &&
                entry['corpseId'] === undefined &&
                rawItem['position'] === undefined;
            const isKnownStorage = isWorkshop || isGrocery || isFridge || inChest || inCache;
            if (!isUnowned || !isKnownStorage) return invalidItem();

            if (inChest) {
                itemsInChest++;
                if (itemsInChest > supplyChest.capacity) return invalidItem();
            }

            if (isWorkshop) {
                itemsInCrate += 1;
                if (itemsInCrate > workshopCrate.capacity) return invalidItem();
            }

            if (
                isGrocery &&
                item.kind === 'waterBottle' &&
                (item.servings !== 1 || item.revision !== undefined)
            )
                return invalidItem();

            location = { type: 'storage', item, storageId };
        } else if (item.itemId === initialGroundItem.itemId) {
            location = readSavedItem(JSON.stringify(entry), playerId);
        } else if (entry['type'] === 'ground') {
            const spawn = worldItems.get(item.itemId);
            const position = rawItem['position'];
            const isUnowned = entry['playerId'] === undefined && entry['cell'] === undefined;
            const isCrateStock =
                item.itemId === fridge.stock.itemId ||
                item.itemId === workshopCrate.stock.itemId ||
                isGroceryStock(item.itemId);
            if (
                spawn === undefined ||
                spawn.kind !== item.kind ||
                !isUnowned ||
                !isRecord(position) ||
                isCrateStock
            )
                return invalidItem();
            const isSpawn =
                position['xMeters'] === spawn.position.xMeters &&
                position['yMeters'] === spawn.position.yMeters;
            if (
                !isSpawn ||
                (item.kind === 'waterBottle' && (item.servings !== 1 || item.isRainwater === true))
            )
                return invalidItem();
            location = { type: 'ground', item: { ...item, position: { ...spawn.position } } };
        } else {
            const isOwner = entry['playerId'] === playerId;
            if (!isOwner || rawItem['position'] !== undefined) return invalidItem();
            if (entry['type'] === 'hands') {
                if (hasHands || entry['cell'] !== undefined || !isWeaponId(item.kind))
                    return invalidItem();
                hasHands = true;
                location = { type: 'hands', playerId, item };
            } else {
                const cell = entry['cell'];
                if (entry['type'] !== 'container' || !isRecord(cell)) return invalidItem();
                const column = cell['column'];
                const row = cell['row'];
                if (typeof column !== 'number' || typeof row !== 'number') return invalidItem();
                location = { type: 'container', playerId, item, cell: { column, row } };
            }
        }
        locations.push(location);
        if (location.type === 'container') {
            const placed = placeInventoryItem({ items, item: location.item, cell: location.cell });
            if (placed === null) return invalidItem();
            items = placed;
        }
    }
    if (
        locations.filter(location => location.item.itemId !== initialGroundItem.itemId).length !==
        finiteItemCount
    )
        return invalidItem();
    if (foundationSiteId !== undefined && installedPlanks !== foundation.planks)
        return invalidItem();
    // Any number of supports may have been lost to zombies while this roof stayed installed.
    if (roofPlanks !== 0 && roofPlanks !== roofSettings.planks) return invalidItem();
    if (roofPlanks === 0 && locations.some(location => location.type === 'roof-gutter'))
        return invalidItem();
    if (!hasHearth && locations.some(location => location.type === 'hearth-rack'))
        return invalidItem();
    if (bedPlanks !== 0 && bedPlanks !== baseBed.planks) return invalidItem();
    const needsChest = chestPlanks > 0 || itemsInChest > 0;
    if (needsChest && chestPlanks !== supplyChest.planks) return invalidItem();
    const needsCache = cachePlanks > 0 || itemsInCache > 0;
    if (needsCache && cachePlanks !== towerCache.planks) return invalidItem();

    for (const [bundleId, count] of sawnBundles) {
        if (count !== sawmill.planksPerBundle || ids.has(bundleId)) return invalidItem();
    }

    if (worldLoot.some(item => !ids.has(item.itemId))) return invalidItem();
    if (!isLegacyGarden && originalItems.has(garden.seeds.itemId)) validateGarden(locations);

    const groundPoints = locations
        .filter(location => location.type === 'ground')
        .map(location => restockPointId(location.item.itemId) ?? location.item.itemId);
    if (new Set(groundPoints).size !== groundPoints.length) return invalidItem();

    return locations;
};

export const writeSavedItems = (
    locations: readonly ItemLocation[],
    playerId: string,
    worldLoot: readonly GroundItem[] = [],
): string =>
    JSON.stringify(
        readSavedItems(JSON.stringify(locations), playerId, worldLoot, {
            isConsumableBandage: true,
        }),
    );
