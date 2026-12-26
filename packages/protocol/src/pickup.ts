import {
    type ChestSlot,
    type Corpse,
    type GroundItem,
    gutterGeneration,
    type InventoryCell,
    type InventoryItem,
    isChestSlot,
    isPotatoProduct,
    isTomatoProduct,
    isWeaponId,
    type Item,
    type PotatoBedAction,
    rackGeneration,
    type RoofRainAction,
    type WorldPosition,
} from '@zombi-survive/domain';

import { protocolVersion } from './movement.ts';

export const inventoryVersion = 2;
export type UseBandageCommand = {
    readonly type: 'use-bandage';
    readonly protocolVersion: typeof protocolVersion;
    readonly inventoryVersion: typeof inventoryVersion;
    readonly itemId: string;
};
export type CraftBandageCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'craft-bandage';
};
export type TakeDryingRackCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'take-drying-rack';
};
export type RemoveGutterCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'remove-gutter';
};
export type SawFirewoodCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'saw-firewood';
};
export type DiscardPlankCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'discard-plank';
    readonly baseRevision: number;
};
export type DismantleBaseCommand = Omit<DiscardPlankCommand, 'type' | 'itemId'> & {
    readonly type: 'dismantle-base';
    readonly confirmCropAtWorldMs?: number;
    readonly siteId: string;
    readonly sectionId: string;
};
export type BuildWallCommand = Omit<UseBandageCommand, 'type'> & {
    readonly baseRevision?: number;
    readonly type: 'build-wall';
    readonly siteId: string;
    readonly sectionId: string;
};
export type RepairFenceCommand = Omit<BuildWallCommand, 'type'> & {
    readonly type: 'repair-fence';
    readonly targetId: string;
    readonly durability: number;
    readonly gateRevision?: number;
};
export type GateCommand = Omit<UseBandageCommand, 'type'> & {
    readonly baseRevision?: number;
    readonly type: 'build-gate' | 'open-gate' | 'close-gate';
    readonly siteId: string;
    readonly revision: number;
};
export type LayFoundationCommand = {
    readonly type: 'lay-foundation';
    readonly baseRevision?: number;
    readonly protocolVersion: typeof protocolVersion;
    readonly inventoryVersion: typeof inventoryVersion;
    readonly siteId: string;
    readonly plankIds: readonly string[];
};
export type BuildRoofCommand = Omit<LayFoundationCommand, 'type' | 'baseRevision'> & {
    readonly type: 'build-roof';
    readonly baseRevision: number;
};
export type BuildBedCommand = Omit<BuildRoofCommand, 'type'> & {
    readonly type: 'build-bed';
};
export type BuildTowerCacheCommand = Omit<BuildRoofCommand, 'type'> & {
    readonly type: 'build-tower-cache';
};
export type TransferTowerCacheCommand = Omit<DiscardPlankCommand, 'type'> & {
    readonly type: 'store-in-cache' | 'take-from-cache';
    readonly siteId: string;
};
export type BuildChestCommand = Omit<BuildRoofCommand, 'type'> & {
    readonly type: 'build-chest';
    readonly slot: ChestSlot;
};
export type TransferChestCommand = Omit<DiscardPlankCommand, 'type'> & {
    readonly type: 'store-in-chest' | 'take-from-chest';
    readonly siteId: string;
    readonly slot: ChestSlot;
};
export type RoofRainCommand = Omit<DiscardPlankCommand, 'type' | 'itemId'> & {
    readonly type: 'roof-rain';
    readonly siteId: string;
    readonly action: RoofRainAction;
};
export type PotatoBedCommand = Omit<DiscardPlankCommand, 'type' | 'itemId'> & {
    readonly type: 'potato-bed';
    readonly siteId: string;
    readonly action: PotatoBedAction;
};
export type YardHearthCommand = Omit<DiscardPlankCommand, 'type'> & {
    readonly type:
        'gather-stones' | 'build-hearth' | 'light-yard-hearth' | 'install-rack' | 'detach-rack';
    readonly siteId: string;
};
export type LightHearthCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'light-hearth';
    readonly revision: number;
};
export type BoilWaterCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'boil-water';
    readonly revision: number;
    readonly hearthSiteId?: string;
    readonly hearthUntilWorldMs: number;
    readonly sequence: number;
};
export type DryTomatoCommand = Omit<DiscardPlankCommand, 'type'> & {
    readonly type: 'dry-tomato';
    readonly rackId: string;
    readonly hearthSiteId: string;
    readonly hearthUntilWorldMs: number;
    readonly sequence: number;
};
export type ChopFirewoodCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'chop-firewood';
    readonly readyAtWorldMs: number;
    readonly sequence: number;
};
export type CookCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'cook-stew';
    readonly bottleId: string;
    /** A potato requires this specific fire. The original apple recipe uses the burner. */
    readonly hearthSiteId?: string;
    readonly hearthUntilWorldMs?: number;
    readonly revision: number;
    readonly sequence: number;
};
export type RepairClubCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'repair-club';
    readonly kitId: string;
    readonly durability: number;
    readonly sequence: number;
};
export type TreatWoundCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'treat-wound';
    readonly woundId: number;
    readonly sequence: number;
};
export type DrinkWaterCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'drink-water';
    readonly revision?: number;
};
export type GardenCommand = Omit<UseBandageCommand, 'type'> &
    (
        | { readonly type: 'plant-seeds' | 'harvest-tomato' }
        | { readonly type: 'harvest-potato'; readonly revision: number }
        | { readonly type: 'water-garden'; readonly revision: number; readonly cropId?: string }
    );
export type FillBottleCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'fill-bottle' | 'collect-rain' | 'collect-spring';
    readonly revision: number;
};
export type PrepareWaterCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'prepare-water';
    readonly tabletId: string;
    readonly revision: number;
};
export const perishableFoodActions = [
    'eat-apple',
    'discard-apple',
    'eat-tomato',
    'discard-tomato',
    'eat-dried-tomato',
    'discard-dried-tomato',
    'discard-potato',
    'eat-potato-stew',
    'discard-potato-stew',
    'eat-stew',
    'discard-stew',
] as const;
export type AppleCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: (typeof perishableFoodActions)[number];
};
export type EatRationCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'eat-ration';
};
export type StoreItemCommand = Omit<UseBandageCommand, 'type'> & {
    readonly type: 'store-item';
    readonly storageId: string;
};

export type InventoryMoveCommand = {
    readonly type: 'inventory-move';
    readonly protocolVersion: typeof protocolVersion;
    readonly inventoryVersion: typeof inventoryVersion;
    readonly itemId: string;
    readonly cell: InventoryCell;
};

export const pickupStateRequest = 'pickup-state-request';
export type PickupCommand = {
    readonly type: 'pickup-item';
    readonly protocolVersion: typeof protocolVersion;
    readonly itemId: string;
};
export type LootRestock = {
    readonly pointId: string;
    readonly kind: Item['kind'];
    readonly position: WorldPosition;
    readonly readyAtWorldMs: number;
};

export type StorageLoot = {
    readonly powerCutoffMs?: number;
    readonly storageId: string;
    readonly position: WorldPosition;
    readonly items: readonly Item[];
};

export type PickupSnapshot = {
    readonly type: 'pickup-state';
    readonly restocks?: readonly LootRestock[];
    readonly inventoryVersion: typeof inventoryVersion;
    readonly protocolVersion: typeof protocolVersion;
    readonly worldId: string;
    readonly playerId: string;
    readonly tick: number;
    readonly groundItem: GroundItem | null;
    readonly items: readonly InventoryItem[];
    readonly hands: Item | null;
    /** Absent away from the station or on legacy hosts, null for the empty brackets. */
    readonly stationGutterId?: string | null;
    /** Absent away from the house or on legacy hosts, null for the empty hooks. */
    readonly foresterRackId?: string | null;
    /** Only the live, committed crossing emits ringing. Restored worlds report tripped. */
    readonly stationAlarm?: 'armed' | 'ringing' | 'tripped';
    /** Only sent at the vacant spot by a host that supports trail supplies. */
    readonly canBuildTowerCache?: true;
    readonly hasSawmill?: true;
    /** Absent on legacy hosts, null while both sites are available. */
    readonly foundationSiteId?: string | null;
    /** Last committed base change in world time. Absent before dismantling was supported. */
    readonly baseRevision?: number;
    readonly blockedSiteId?: string;
    readonly blockedSectionIds?: readonly string[];
    readonly potatoRows?: readonly {
        readonly rowId: string;
        readonly readyAtWorldMs: number;
    }[];
    readonly deadwood?: {
        readonly readyAtWorldMs: number;
        readonly isChopping: boolean;
    };
    readonly gardenStatus?: 'empty' | 'dry' | 'wet' | 'ready' | 'harvested';
    readonly gardenCrop?: {
        readonly itemId: string;
        readonly status: 'dry' | 'wet' | 'ready';
    };
    readonly cookingId?: string;
    readonly repairingClubId?: string;
    readonly isTapRunning?: boolean;
    readonly rainServings?: number;
    readonly storage?: StorageLoot;
    readonly corpses?: readonly (Corpse & { readonly items: readonly Item[] })[];
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => {
    if (typeof value !== 'string') {
        return false;
    }

    return value.length > 0 && value.length <= 128 && value.trim() === value;
};
const isNonNegativeInteger = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isItem = (value: unknown): value is Item => {
    if (!isRecord(value)) {
        return false;
    }

    if (!isId(value['itemId'])) return false;
    if ('durability' in value) {
        const durability = value['durability'];
        if (value['kind'] !== 'club' || !isNonNegativeInteger(durability)) return false;
    }

    if (
        value['kind'] === 'apple' ||
        value['kind'] === 'stew' ||
        isTomatoProduct(value['kind']) ||
        isPotatoProduct(value['kind'])
    ) {
        const harvested = value['harvestedAtWorldMs'];
        const chilled = value['chilledAtWorldMs'];
        if (!isNonNegativeInteger(harvested)) return false;

        return chilled === undefined || (isNonNegativeInteger(chilled) && chilled >= harvested);
    }
    if (value['kind'] === 'dryingRack') return rackGeneration(value['itemId']) !== null;
    if (value['kind'] === 'gutter') return gutterGeneration(value['itemId']) !== null;
    if (value['kind'] === 'waterBottle') {
        const rain = value['isRainwater'];
        if (
            rain !== undefined &&
            (rain !== true || value['servings'] !== 1 || !isNonNegativeInteger(value['revision']))
        )
            return false;
        const validServings = value['servings'] === 0 || value['servings'] === 1;
        return (
            validServings &&
            (value['revision'] === undefined || isNonNegativeInteger(value['revision']))
        );
    }
    if (value['kind'] === 'ammo9mm') {
        const quantity = value['quantity'];
        return (
            typeof quantity === 'number' &&
            Number.isSafeInteger(quantity) &&
            quantity > 0 &&
            quantity <= 1024
        );
    }

    if (value['kind'] === 'pistol') {
        const rounds = value['rounds'];
        const capacity = value['magazineCapacity'];
        const revision = value['revision'];
        const isRevision =
            revision === undefined ||
            (typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0);
        const isCapacity =
            typeof capacity === 'number' &&
            Number.isSafeInteger(capacity) &&
            capacity > 0 &&
            capacity <= 128;
        const isRounds = typeof rounds === 'number' && Number.isSafeInteger(rounds) && rounds >= 0;
        return isRevision && isCapacity && isRounds && rounds <= capacity;
    }
    return (
        value['kind'] === 'firewood' ||
        value['kind'] === 'hearthStones' ||
        value['kind'] === 'plank' ||
        value['kind'] === 'seeds' ||
        value['kind'] === 'cloth' ||
        value['kind'] === 'repairKit' ||
        value['kind'] === 'waterTablet' ||
        value['kind'] === 'bandage' ||
        value['kind'] === 'ration' ||
        isWeaponId(value['kind'])
    );
};

export const isUseBandageCommand = (value: unknown): value is UseBandageCommand => {
    if (!isRecord(value)) return false;

    const isType = value['type'] === 'use-bandage';
    const isVersion =
        value['protocolVersion'] === protocolVersion &&
        value['inventoryVersion'] === inventoryVersion;

    return isType && isVersion && isId(value['itemId']);
};

export const isCraftBandageCommand = (value: unknown): value is CraftBandageCommand =>
    isRecord(value) &&
    value['type'] === 'craft-bandage' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']);

export const isTakeDryingRackCommand = (value: unknown): value is TakeDryingRackCommand =>
    isRecord(value) &&
    value['type'] === 'take-drying-rack' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    rackGeneration(value['itemId']) !== null;

export const isRemoveGutterCommand = (value: unknown): value is RemoveGutterCommand =>
    isRecord(value) &&
    value['type'] === 'remove-gutter' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    gutterGeneration(value['itemId']) !== null;

export const isSawFirewoodCommand = (value: unknown): value is SawFirewoodCommand =>
    isRecord(value) &&
    value['type'] === 'saw-firewood' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']);

const hasBaseCommandVersion = (value: Record<string, unknown>): boolean =>
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    (value['baseRevision'] === undefined || isNonNegativeInteger(value['baseRevision']));

export const isDiscardPlankCommand = (value: unknown): value is DiscardPlankCommand =>
    isRecord(value) &&
    value['type'] === 'discard-plank' &&
    hasBaseCommandVersion(value) &&
    value['baseRevision'] !== undefined &&
    isId(value['itemId']);

export const isDismantleBaseCommand = (value: unknown): value is DismantleBaseCommand =>
    isRecord(value) &&
    value['type'] === 'dismantle-base' &&
    (value['confirmCropAtWorldMs'] === undefined ||
        isNonNegativeInteger(value['confirmCropAtWorldMs'])) &&
    hasBaseCommandVersion(value) &&
    value['baseRevision'] !== undefined &&
    isId(value['siteId']) &&
    isId(value['sectionId']);

const hasFenceTarget = (value: Record<string, unknown>): boolean =>
    hasBaseCommandVersion(value) &&
    isId(value['siteId']) &&
    isId(value['sectionId']) &&
    isId(value['itemId']);

export const isBuildWallCommand = (value: unknown): value is BuildWallCommand =>
    isRecord(value) && value['type'] === 'build-wall' && hasFenceTarget(value);

export const isRepairFenceCommand = (value: unknown): value is RepairFenceCommand => {
    if (!isRecord(value) || value['type'] !== 'repair-fence' || !hasFenceTarget(value))
        return false;

    const target = value['targetId'];
    const durability = value['durability'];
    const isInstalled = isId(target) && target !== value['itemId'];
    const hasHealth = isNonNegativeInteger(durability) && durability > 0;
    const isValidRevision =
        value['sectionId'] === 'gate'
            ? isNonNegativeInteger(value['gateRevision'])
            : value['gateRevision'] === undefined;

    return isInstalled && hasHealth && isValidRevision;
};

export const isGateCommand = (value: unknown): value is GateCommand => {
    if (!isRecord(value)) return false;

    const type = value['type'];
    if (!hasBaseCommandVersion(value) || !isId(value['siteId']) || !isId(value['itemId']))
        return false;

    if (type === 'build-gate') return value['revision'] === 0;
    const isChange = type === 'open-gate' || type === 'close-gate';

    return isChange && isNonNegativeInteger(value['revision']);
};

const hasBoardPair = (value: Record<string, unknown>): boolean => {
    if (!hasBaseCommandVersion(value) || !isId(value['siteId'])) return false;

    const ids = value['plankIds'];
    if (!Array.isArray(ids) || ids.length !== 2) return false;

    return isId(ids[0]) && isId(ids[1]) && ids[0] !== ids[1];
};

export const isLayFoundationCommand = (value: unknown): value is LayFoundationCommand =>
    isRecord(value) && value['type'] === 'lay-foundation' && hasBoardPair(value);

export const isBuildRoofCommand = (value: unknown): value is BuildRoofCommand =>
    isRecord(value) &&
    value['type'] === 'build-roof' &&
    value['baseRevision'] !== undefined &&
    hasBoardPair(value);

export const isBuildBedCommand = (value: unknown): value is BuildBedCommand =>
    isRecord(value) &&
    value['type'] === 'build-bed' &&
    value['baseRevision'] !== undefined &&
    hasBoardPair(value);

export const isBuildTowerCacheCommand = (value: unknown): value is BuildTowerCacheCommand =>
    isRecord(value) &&
    value['type'] === 'build-tower-cache' &&
    value['baseRevision'] !== undefined &&
    hasBoardPair(value);

export const isTransferTowerCacheCommand = (value: unknown): value is TransferTowerCacheCommand =>
    isRecord(value) &&
    (value['type'] === 'store-in-cache' || value['type'] === 'take-from-cache') &&
    hasBaseCommandVersion(value) &&
    value['baseRevision'] !== undefined &&
    isId(value['siteId']) &&
    isId(value['itemId']);

export const isBuildChestCommand = (value: unknown): value is BuildChestCommand =>
    isRecord(value) &&
    value['type'] === 'build-chest' &&
    value['baseRevision'] !== undefined &&
    isChestSlot(value['slot']) &&
    hasBoardPair(value);

export const isTransferChestCommand = (value: unknown): value is TransferChestCommand =>
    isRecord(value) &&
    (value['type'] === 'store-in-chest' || value['type'] === 'take-from-chest') &&
    hasBaseCommandVersion(value) &&
    value['baseRevision'] !== undefined &&
    isChestSlot(value['slot']) &&
    isId(value['siteId']) &&
    isId(value['itemId']);

export const isRoofRainCommand = (value: unknown): value is RoofRainCommand => {
    if (!isRecord(value) || value['type'] !== 'roof-rain') return false;
    if (!hasBaseCommandVersion(value) || value['baseRevision'] === undefined) return false;

    const action = value['action'];
    if (!isId(value['siteId']) || !isRecord(action)) return false;

    const kind = action['kind'];
    if (kind === 'install') return gutterGeneration(action['itemId']) !== null;
    if (kind === 'detach') return typeof action['drainRemainder'] === 'boolean';

    return kind === 'draw' && isId(action['itemId']) && isNonNegativeInteger(action['revision']);
};

export const isPotatoBedCommand = (value: unknown): value is PotatoBedCommand => {
    if (!isRecord(value) || value['type'] !== 'potato-bed') return false;
    if (!hasBaseCommandVersion(value) || value['baseRevision'] === undefined) return false;

    const action = value['action'];
    if (!isId(value['siteId']) || !isRecord(action)) return false;

    const kind = action['kind'];
    if (kind === 'prepare' || kind === 'harvest') return true;
    if (!isId(action['itemId'])) return false;

    return kind === 'plant' || (kind === 'water' && isNonNegativeInteger(action['revision']));
};

export const isYardHearthCommand = (value: unknown): value is YardHearthCommand =>
    isRecord(value) &&
    (value['type'] === 'gather-stones' ||
        value['type'] === 'build-hearth' ||
        value['type'] === 'light-yard-hearth' ||
        ((value['type'] === 'install-rack' || value['type'] === 'detach-rack') &&
            rackGeneration(value['itemId']) !== null)) &&
    hasBaseCommandVersion(value) &&
    value['baseRevision'] !== undefined &&
    isId(value['siteId']) &&
    isId(value['itemId']);

export const isLightHearthCommand = (value: unknown): value is LightHearthCommand =>
    isRecord(value) &&
    value['type'] === 'light-hearth' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isNonNegativeInteger(value['revision']);

export const isBoilWaterCommand = (value: unknown): value is BoilWaterCommand =>
    isRecord(value) &&
    value['type'] === 'boil-water' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isNonNegativeInteger(value['revision']) &&
    (value['hearthSiteId'] === undefined || isId(value['hearthSiteId'])) &&
    isNonNegativeInteger(value['hearthUntilWorldMs']) &&
    value['hearthUntilWorldMs'] > 0 &&
    isNonNegativeInteger(value['sequence']) &&
    value['sequence'] > 0;

export const isDryTomatoCommand = (value: unknown): value is DryTomatoCommand =>
    isRecord(value) &&
    value['type'] === 'dry-tomato' &&
    hasBaseCommandVersion(value) &&
    value['baseRevision'] !== undefined &&
    isId(value['itemId']) &&
    rackGeneration(value['rackId']) !== null &&
    isId(value['hearthSiteId']) &&
    isNonNegativeInteger(value['hearthUntilWorldMs']) &&
    value['hearthUntilWorldMs'] > 0 &&
    isNonNegativeInteger(value['sequence']) &&
    value['sequence'] > 0;

export const isChopFirewoodCommand = (value: unknown): value is ChopFirewoodCommand =>
    isRecord(value) &&
    value['type'] === 'chop-firewood' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isNonNegativeInteger(value['readyAtWorldMs']) &&
    isNonNegativeInteger(value['sequence']) &&
    value['sequence'] > 0;

export const isCookCommand = (value: unknown): value is CookCommand =>
    isRecord(value) &&
    value['type'] === 'cook-stew' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isId(value['bottleId']) &&
    (value['hearthSiteId'] === undefined ||
        (isId(value['hearthSiteId']) && value['hearthUntilWorldMs'] !== undefined)) &&
    (value['hearthUntilWorldMs'] === undefined ||
        (isNonNegativeInteger(value['hearthUntilWorldMs']) && value['hearthUntilWorldMs'] > 0)) &&
    isNonNegativeInteger(value['revision']) &&
    isNonNegativeInteger(value['sequence']) &&
    value['sequence'] > 0;

export const isRepairClubCommand = (value: unknown): value is RepairClubCommand =>
    isRecord(value) &&
    value['type'] === 'repair-club' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isId(value['kitId']) &&
    isNonNegativeInteger(value['durability']) &&
    isNonNegativeInteger(value['sequence']) &&
    value['sequence'] > 0;

export const isTreatWoundCommand = (value: unknown): value is TreatWoundCommand =>
    isRecord(value) &&
    value['type'] === 'treat-wound' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isNonNegativeInteger(value['woundId']) &&
    isNonNegativeInteger(value['sequence']) &&
    value['sequence'] > 0;

export const isDrinkWaterCommand = (value: unknown): value is DrinkWaterCommand =>
    isRecord(value) &&
    value['type'] === 'drink-water' &&
    (value['revision'] === undefined || isNonNegativeInteger(value['revision'])) &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']);

export const isGardenCommand = (value: unknown): value is GardenCommand =>
    isRecord(value) &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    (value['type'] === 'plant-seeds' ||
        value['type'] === 'harvest-tomato' ||
        (value['type'] === 'harvest-potato' && isNonNegativeInteger(value['revision'])) ||
        (value['type'] === 'water-garden' &&
            isNonNegativeInteger(value['revision']) &&
            (value['cropId'] === undefined || isId(value['cropId']))));

export const isFillBottleCommand = (value: unknown): value is FillBottleCommand =>
    isRecord(value) &&
    (value['type'] === 'fill-bottle' ||
        value['type'] === 'collect-rain' ||
        value['type'] === 'collect-spring') &&
    isNonNegativeInteger(value['revision']) &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']);

export const isPrepareWaterCommand = (value: unknown): value is PrepareWaterCommand =>
    isRecord(value) &&
    value['type'] === 'prepare-water' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isId(value['tabletId']) &&
    isNonNegativeInteger(value['revision']);

export const isAppleCommand = (value: unknown): value is AppleCommand =>
    isRecord(value) &&
    perishableFoodActions.some(action => action === value['type']) &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']);

export const isEatRationCommand = (value: unknown): value is EatRationCommand =>
    isRecord(value) &&
    value['type'] === 'eat-ration' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']);

export const isStoreItemCommand = (value: unknown): value is StoreItemCommand =>
    isRecord(value) &&
    value['type'] === 'store-item' &&
    value['protocolVersion'] === protocolVersion &&
    value['inventoryVersion'] === inventoryVersion &&
    isId(value['itemId']) &&
    isId(value['storageId']);

const isCell = (value: unknown): value is InventoryCell => {
    if (!isRecord(value)) {
        return false;
    }

    const isIndex = (index: unknown): boolean =>
        typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 && index < 32;

    return isIndex(value['column']) && isIndex(value['row']);
};

export const isInventoryMoveCommand = (value: unknown): value is InventoryMoveCommand => {
    if (!isRecord(value)) {
        return false;
    }

    const isType = value['type'] === 'inventory-move';
    const isVersion =
        value['protocolVersion'] === protocolVersion &&
        value['inventoryVersion'] === inventoryVersion;

    return isType && isVersion && isId(value['itemId']) && isCell(value['cell']);
};

export const isPickupCommand = (value: unknown): value is PickupCommand => {
    if (!isRecord(value)) {
        return false;
    }

    const isType = value['type'] === 'pickup-item';
    const isVersion = value['protocolVersion'] === protocolVersion;

    return isType && isVersion && isId(value['itemId']);
};
const isLootRestock = (value: unknown): value is LootRestock => {
    if (!isRecord(value) || !isId(value['pointId'])) return false;
    const kind = value['kind'];
    const isKnownKind = kind === 'bandage' || kind === 'ammo9mm' || isWeaponId(kind);
    const position = value['position'];
    if (!isRecord(position)) return false;
    const isValidPosition =
        typeof position['xMeters'] === 'number' &&
        Number.isFinite(position['xMeters']) &&
        typeof position['yMeters'] === 'number' &&
        Number.isFinite(position['yMeters']);
    const deadline = value['readyAtWorldMs'];
    const isValidDeadline =
        typeof deadline === 'number' && Number.isSafeInteger(deadline) && deadline >= 0;
    return isKnownKind && isValidPosition && isValidDeadline;
};

export const isPickupSnapshot = (value: unknown): value is PickupSnapshot => {
    if (!isRecord(value)) {
        return false;
    }

    const isType = value['type'] === 'pickup-state';
    const isVersion =
        value['protocolVersion'] === protocolVersion &&
        value['inventoryVersion'] === inventoryVersion;
    const isWorld = isId(value['worldId']);
    const isPlayer = isId(value['playerId']);
    const tick = value['tick'];
    const isTick = typeof tick === 'number' && Number.isSafeInteger(tick) && tick >= 0;
    const items: unknown = value['items'];
    const ground: unknown = value['groundItem'];

    if (!isType || !isVersion || !isWorld || !isPlayer || !isTick || !Array.isArray(items)) {
        return false;
    }

    if (
        items.length > 128 ||
        !items.every((item: unknown) => isRecord(item) && isCell(item['cell']) && isItem(item))
    ) {
        return false;
    }

    const restocks: unknown = value['restocks'];
    if (restocks !== undefined) {
        if (!Array.isArray(restocks) || restocks.length > 128 || !restocks.every(isLootRestock))
            return false;
        if (new Set(restocks.map((point: LootRestock) => point.pointId)).size !== restocks.length)
            return false;
    }

    const hands: unknown = value['hands'];

    if (hands !== null && (!isItem(hands) || !isWeaponId(hands.kind))) {
        return false;
    }

    const ids = items.map((item: InventoryItem) => item.itemId);

    const alarm = value['stationAlarm'];
    if (alarm !== undefined && alarm !== 'armed' && alarm !== 'ringing' && alarm !== 'tripped')
        return false;

    const rackId = value['foresterRackId'];
    if (rackId !== undefined && rackId !== null) {
        if (!isId(rackId) || rackGeneration(rackId) === null) return false;

        ids.push(rackId);
    }

    const stationId = value['stationGutterId'];
    if (stationId !== undefined && stationId !== null) {
        if (!isId(stationId) || gutterGeneration(stationId) === null) return false;

        ids.push(stationId);
    }

    if (hands !== null) ids.push(hands.itemId);

    if (ground !== null && isItem(ground)) ids.push(ground.itemId);

    const corpses: unknown = value['corpses'];
    if (corpses !== undefined) {
        if (!Array.isArray(corpses) || corpses.length > 128) return false;
        const corpseIds = new Set<string>();
        for (const corpse of corpses as unknown[]) {
            if (!isRecord(corpse) || !isId(corpse['corpseId']) || !isId(corpse['playerId']))
                return false;
            const position = corpse['position'];
            const diedAtMs = corpse['diedAtMs'];
            const loot = corpse['items'];
            const expiresAtMs = corpse['expiresAtMs'];
            if (typeof expiresAtMs !== 'number' || !Number.isSafeInteger(expiresAtMs)) return false;
            if (
                !isRecord(position) ||
                !Number.isFinite(position['xMeters']) ||
                !Number.isFinite(position['yMeters'])
            )
                return false;
            if (typeof diedAtMs !== 'number' || !Number.isSafeInteger(diedAtMs) || diedAtMs < 0)
                return false;
            if (expiresAtMs < diedAtMs) return false;
            if (!Array.isArray(loot) || loot.length > 128 || !loot.every(isItem)) return false;
            if (corpseIds.has(corpse['corpseId'])) return false;
            corpseIds.add(corpse['corpseId']);
            ids.push(...loot.map((item: Item) => item.itemId));
        }
    }

    if ('hasSawmill' in value && value['hasSawmill'] !== true) return false;
    const siteId = value['foundationSiteId'];
    if (
        'baseRevision' in value &&
        (siteId === undefined || !isNonNegativeInteger(value['baseRevision']))
    )
        return false;
    if (siteId !== undefined && siteId !== null && !isId(siteId)) return false;
    if ('blockedSiteId' in value && (siteId !== null || !isId(value['blockedSiteId'])))
        return false;

    const blocked = value['blockedSectionIds'];
    if (blocked !== undefined) {
        if (!isId(siteId) || !Array.isArray(blocked) || blocked.length > 9) return false;
        if (!blocked.every(isId) || new Set(blocked).size !== blocked.length) return false;
    }

    const rows = value['potatoRows'];
    if (rows !== undefined) {
        if (!Array.isArray(rows) || rows.length > 128) return false;
        const rowIds = new Set<string>();
        for (const row of rows as unknown[]) {
            if (!isRecord(row) || !isId(row['rowId'])) return false;
            if (!isNonNegativeInteger(row['readyAtWorldMs']) || rowIds.has(row['rowId']))
                return false;

            rowIds.add(row['rowId']);
        }
    }

    const pile = value['deadwood'];
    if (pile !== undefined) {
        if (!isRecord(pile) || !isNonNegativeInteger(pile['readyAtWorldMs'])) return false;
        if (typeof pile['isChopping'] !== 'boolean') return false;
    }

    const crop = value['gardenCrop'];
    if (crop !== undefined) {
        if (!isRecord(crop) || !isId(crop['itemId'])) return false;

        const status = crop['status'];
        if (status !== 'dry' && status !== 'wet' && status !== 'ready') return false;
        ids.push(crop['itemId']);
    }

    const plot = value['gardenStatus'];
    if (
        plot !== undefined &&
        plot !== 'empty' &&
        plot !== 'dry' &&
        plot !== 'wet' &&
        plot !== 'ready' &&
        plot !== 'harvested'
    )
        return false;

    if ('cookingId' in value && !isId(value['cookingId'])) return false;
    if ('repairingClubId' in value && !isId(value['repairingClubId'])) return false;
    const rainServings = value['rainServings'];
    if (rainServings !== undefined && !isNonNegativeInteger(rainServings)) return false;
    const isTapRunning = value['isTapRunning'];
    if (isTapRunning !== undefined && typeof isTapRunning !== 'boolean') return false;

    const storage = value['storage'];
    if (
        'canBuildTowerCache' in value &&
        (value['canBuildTowerCache'] !== true || storage !== undefined)
    )
        return false;

    if (storage !== undefined) {
        if (!isRecord(storage) || !isId(storage['storageId'])) return false;
        const cutoff = storage['powerCutoffMs'];
        if (cutoff !== undefined && !isNonNegativeInteger(cutoff)) return false;

        const position = storage['position'];
        const loot: unknown = storage['items'];
        if (
            !isRecord(position) ||
            !Number.isFinite(position['xMeters']) ||
            !Number.isFinite(position['yMeters'])
        )
            return false;
        if (!Array.isArray(loot) || loot.length > 128 || !loot.every(isItem)) return false;
        ids.push(...loot.map((item: Item) => item.itemId));
    }

    if (new Set(ids).size !== ids.length) {
        return false;
    }

    // One world cannot expose an intact part and its replacement at the same time.
    if (ids.filter(id => rackGeneration(id) !== null).length > 1) return false;
    if (ids.filter(id => gutterGeneration(id) !== null).length > 1) return false;

    if (ground === null) {
        return true;
    }

    if (!isRecord(ground)) {
        return false;
    }

    const position = ground['position'];

    if (!isItem(ground) || ground.kind === 'gutter' || ground.kind === 'dryingRack') {
        return false;
    }

    if (!isRecord(position)) {
        return false;
    }

    const isCoordinate = (coordinate: unknown): boolean =>
        typeof coordinate === 'number' && Number.isFinite(coordinate);

    return isCoordinate(position['xMeters']) && isCoordinate(position['yMeters']);
};
