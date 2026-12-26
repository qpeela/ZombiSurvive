import {
    baseSites,
    daylightPhases,
    farmstead,
    foresterHouse,
    forestSpring,
    freightStation,
    fridge,
    garden,
    groceryCrate,
    initialGroundItem,
    pickupSettings,
    rainBarrel,
    sawmill,
    supplyChest,
    towerCache,
    workshopCrate,
    workshopHearth,
    workshopTap,
    worldLootSettings,
} from '@zombi-survive/content';
import {
    type BaseWalls,
    type Corpse,
    isWeaponId,
    type Item,
    type ItemLocation,
    type WeaponId,
    type WorkshopState,
    type WorldChunk,
    type WorldObstacle,
    type WorldPosition,
} from '@zombi-survive/domain';
import {
    type AppleCommand,
    type BuildBedCommand,
    type BuildChestCommand,
    type BuildRoofCommand,
    type BuildTowerCacheCommand,
    type BuildWallCommand,
    type CraftBandageCommand,
    type DiscardPlankCommand,
    type DismantleBaseCommand,
    type DrinkWaterCommand,
    type EatRationCommand,
    type FillBottleCommand,
    type GardenCommand,
    type GateCommand,
    type InventoryMoveCommand,
    inventoryVersion,
    isAppleCommand,
    isBuildBedCommand,
    isBuildChestCommand,
    isBuildRoofCommand,
    isBuildTowerCacheCommand,
    isBuildWallCommand,
    isCraftBandageCommand,
    isDiscardPlankCommand,
    isDismantleBaseCommand,
    isDrinkWaterCommand,
    isEatRationCommand,
    isFillBottleCommand,
    isGardenCommand,
    isGateCommand,
    isInventoryMoveCommand,
    isLayFoundationCommand,
    isLightHearthCommand,
    isMeleeCommand,
    isPickupCommand,
    isPotatoBedCommand,
    isPrepareWaterCommand,
    isRemoveGutterCommand,
    isRepairFenceCommand,
    isRoofRainCommand,
    isSawFirewoodCommand,
    isStoreItemCommand,
    isTakeDryingRackCommand,
    isTransferChestCommand,
    isTransferTowerCacheCommand,
    isUseBandageCommand,
    isYardHearthCommand,
    type LayFoundationCommand,
    type LightHearthCommand,
    type MeleeCommand,
    type MovementSnapshot,
    type PickupCommand,
    type PickupSnapshot,
    type PotatoBedCommand,
    type PrepareWaterCommand,
    protocolVersion,
    type RemoveGutterCommand,
    type RepairFenceCommand,
    type RoofRainCommand,
    type SawFirewoodCommand,
    type StorageLoot,
    type StoreItemCommand,
    type TakeDryingRackCommand,
    type TransferChestCommand,
    type TransferTowerCacheCommand,
    type UseBandageCommand,
    type YardHearthCommand,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    buildWall,
    canReachPickupPosition,
    changeGate,
    chestPosition,
    craftBandage,
    discardPlank,
    equipmentWeightGrams,
    expireCorpses,
    fillBottle,
    foresterRackId,
    gardenCrop,
    harvestPotato,
    harvestTomato,
    installedWalls,
    isFootprintOccupied,
    isPositionVisible,
    layFoundation,
    lightHearth,
    nearbyWallSections,
    pickUpItem,
    placeInventoryItem,
    plantSeeds,
    playerHands,
    playerInventory,
    prepareWater,
    removeGutter,
    sawFirewood,
    springBottle,
    stationGutterId,
    takeDryingRack,
    transferWeapon,
    waterGarden,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';

import type { LocalWorldLootTimers } from './local-world-loot-timers.ts';
import { copyItemLocation } from './saved-item.ts';

export const canReachSource = (
    snapshot: MovementSnapshot,
    to: WorldPosition,
    previousChunks: readonly WorldChunk[] = [],
): boolean => {
    const from = snapshot.player.position;
    if (
        Math.hypot(from.xMeters - to.xMeters, from.yMeters - to.yMeters) >
        pickupSettings.rangeMeters
    )
        return false;

    const chunks = loadWorldChunks({ positions: [from, to], previousChunks });

    return canReachPickupPosition({
        from,
        to,
        obstacles: worldObstacles(chunks, snapshot.workshop, snapshot.baseWalls),
    });
};

const waterSources = {
    'fill-bottle': workshopTap,
    'collect-rain': rainBarrel,
    'collect-spring': forestSpring,
} satisfies Record<FillBottleCommand['type'], { readonly position: WorldPosition }>;

const crates = [
    { storageId: fridge.id, position: fridge.position, stockId: fridge.stock.itemId },
    {
        storageId: workshopCrate.id,
        position: workshopCrate.position,
        stockId: workshopCrate.stock.itemId,
    },
    {
        storageId: groceryCrate.id,
        position: groceryCrate.position,
        stockId: groceryCrate.stock[0].itemId,
    },
];

const isRegistered = (locations: readonly ItemLocation[], stockId: string): boolean =>
    locations.some(location => location.item.itemId === stockId);

const inStorage =
    (storageId: string) =>
    (location: ItemLocation): boolean =>
        location.type === 'storage' && location.storageId === storageId;

type ItemCommand =
    | PickupCommand
    | StoreItemCommand
    | InventoryMoveCommand
    | CraftBandageCommand
    | UseBandageCommand
    | GardenCommand
    | LightHearthCommand
    | RemoveGutterCommand
    | TakeDryingRackCommand
    | SawFirewoodCommand
    | LayFoundationCommand
    | BaseWork['command']
    | BuildWallCommand
    | DiscardPlankCommand
    | GateCommand
    | FillBottleCommand
    | PrepareWaterCommand
    | DrinkWaterCommand
    | AppleCommand
    | EatRationCommand
    | Exclude<MeleeCommand, { type: 'melee-attack' }>;

type BaseWork = {
    readonly player: MovementSnapshot['player'];
    readonly command:
        | RepairFenceCommand
        | DismantleBaseCommand
        | BuildRoofCommand
        | BuildBedCommand
        | PotatoBedCommand
        | RoofRainCommand
        | YardHearthCommand
        | BuildChestCommand
        | TransferChestCommand
        | BuildTowerCacheCommand
        | TransferTowerCacheCommand;
};

type UseItem = (input: {
    readonly snapshot: MovementSnapshot;
    readonly locations: readonly ItemLocation[];
    readonly itemId: string;
}) => readonly ItemLocation[];

export class LocalWorldPickup {
    private locations: readonly ItemLocation[];
    private committedWalls: BaseWalls | undefined;
    private readonly requiresCommit: boolean;
    private pendingSave: readonly ItemLocation[] | null = null;
    private isSaveTaken = false;
    private readonly initializedPlayers = new Set<string>();
    private readonly pending = new Map<string, ItemCommand>();

    private corpses: readonly Corpse[] = [];
    private readonly powerCutoffMs: number;
    private readonly now: () => number;
    private readonly getZombies: () => readonly WorldPosition[];

    constructor(
        initialLocations?: readonly ItemLocation[],
        corpses: readonly Corpse[] = [],
        now: () => number = Date.now,
        powerCutoffMs: number = Infinity,
        getZombies: () => readonly WorldPosition[] = () => [],
    ) {
        this.getZombies = getZombies;
        this.powerCutoffMs = powerCutoffMs;
        this.now = now;
        this.setCorpses(corpses);
        this.requiresCommit = initialLocations !== undefined;
        this.locations = (initialLocations ?? [{ type: 'ground', item: initialGroundItem }]).map(
            copyItemLocation,
        );
        this.committedWalls = installedWalls(this.locations);
    }

    get baseWalls(): BaseWalls | undefined {
        return this.committedWalls;
    }

    stagedWalls(): BaseWalls | undefined {
        return this.pendingSave === null ? this.committedWalls : installedWalls(this.pendingSave);
    }

    setCorpses(corpses: readonly Corpse[]): void {
        this.corpses = corpses.map(corpse => ({ ...corpse, position: { ...corpse.position } }));
    }

    stageExpiry(nowMs: number): readonly Corpse[] | null {
        if (this.pendingSave !== null) return null;
        const result = expireCorpses({ corpses: this.corpses, locations: this.locations, nowMs });
        if (result === null) return null;
        if (this.requiresCommit) this.pendingSave = result.locations;
        else {
            this.locations = result.locations;
            this.setCorpses(result.corpses);
        }
        return result.corpses;
    }

    stageDeath(corpse: Corpse): void {
        const source = this.pendingSave ?? this.locations;
        const next = source.map(location => {
            const isOwned =
                (location.type === 'container' || location.type === 'hands') &&
                location.playerId === corpse.playerId;
            return isOwned
                ? { type: 'corpse' as const, corpseId: corpse.corpseId, item: { ...location.item } }
                : location;
        });
        if (this.requiresCommit) this.pendingSave = next;
        else this.locations = next;
    }

    initializePlayer(playerId: string): void {
        if (this.requiresCommit || this.initializedPlayers.has(playerId)) return;

        this.locations = addStarterWeapons(this.locations, playerId);
        this.initializedPlayers.add(playerId);
    }

    takePendingSave(): readonly ItemLocation[] | null {
        if (this.pendingSave === null || this.isSaveTaken) return null;

        this.isSaveTaken = true;

        return this.pendingSave.map(copyItemLocation);
    }

    confirmSave(): void {
        if (this.pendingSave === null || !this.isSaveTaken) return;

        this.locations = this.pendingSave;
        this.committedWalls = installedWalls(this.locations);
        this.pendingSave = null;
        this.isSaveTaken = false;
    }

    receiveUseBandage(sessionId: string, value: unknown): void {
        if (isUseBandageCommand(value)) {
            this.pending.set(sessionId, {
                type: value.type,
                protocolVersion,
                inventoryVersion,
                itemId: value.itemId,
            });
        }
    }

    receiveSupplyUse(sessionId: string, value: unknown): void {
        if (
            isLayFoundationCommand(value) ||
            isBuildRoofCommand(value) ||
            isBuildBedCommand(value) ||
            isPotatoBedCommand(value) ||
            isRoofRainCommand(value) ||
            isYardHearthCommand(value) ||
            isBuildTowerCacheCommand(value) ||
            isTransferTowerCacheCommand(value) ||
            isBuildChestCommand(value) ||
            isTransferChestCommand(value) ||
            isBuildWallCommand(value) ||
            isRepairFenceCommand(value) ||
            isDiscardPlankCommand(value) ||
            isDismantleBaseCommand(value) ||
            isGateCommand(value) ||
            isLightHearthCommand(value) ||
            isRemoveGutterCommand(value) ||
            isTakeDryingRackCommand(value) ||
            isSawFirewoodCommand(value) ||
            isGardenCommand(value) ||
            isCraftBandageCommand(value) ||
            isDrinkWaterCommand(value) ||
            isAppleCommand(value) ||
            isEatRationCommand(value) ||
            isFillBottleCommand(value) ||
            isPrepareWaterCommand(value)
        )
            this.pending.set(sessionId, value);
    }

    receive(sessionId: string, value: unknown): void {
        if (isPickupCommand(value)) {
            this.pending.set(sessionId, {
                type: value.type,
                protocolVersion,
                itemId: value.itemId,
            });
        }
    }

    receiveStoreItem(sessionId: string, value: unknown): void {
        if (isStoreItemCommand(value)) this.pending.set(sessionId, value);
    }

    receiveMove(sessionId: string, value: unknown): void {
        if (isInventoryMoveCommand(value)) {
            this.pending.set(sessionId, {
                type: value.type,
                protocolVersion,
                inventoryVersion,
                itemId: value.itemId,
                cell: { ...value.cell },
            });
        }
    }

    receiveEquipment(sessionId: string, value: unknown): void {
        if (isMeleeCommand(value) && value.type !== 'melee-attack') {
            this.pending.set(sessionId, { ...value });
        }
    }

    leave(sessionId: string): void {
        this.pending.delete(sessionId);
    }

    step(
        sessions: ReadonlyMap<string, MovementSnapshot>,
        health: (snapshot: MovementSnapshot) => number = () => 100,
        useBandage: UseItem = input => input.locations,
        consume: (
            input: Parameters<UseItem>[0] & {
                readonly revision?: number;
                readonly kind:
                    DrinkWaterCommand['type'] | EatRationCommand['type'] | AppleCommand['type'];
            },
        ) => readonly ItemLocation[] = input => input.locations,
        sources: {
            readonly isTapRunning: boolean;
            readonly baseRevision?: number;
            readonly lootTimers?: LocalWorldLootTimers;
            readonly cookingId?: string;
            readonly chunks?: readonly WorldChunk[];
            rainStockMs?: number;
            workshop?: WorkshopState | undefined;
        } = { isTapRunning: false },
    ): readonly BaseWork[] {
        if (this.pendingSave !== null) return [];

        const baseWork: BaseWork[] = [];
        let next = this.locations;

        for (const [sessionId, command] of this.pending) {
            const snapshot = sessions.get(sessionId);

            if (snapshot === undefined) continue;

            if (health(snapshot) <= 0) continue;

            // A salvaged board may be installed again with the same item ID.
            if ('baseRevision' in command && command.baseRevision !== sources.baseRevision)
                continue;

            if (
                command.type === 'repair-fence' ||
                command.type === 'dismantle-base' ||
                command.type === 'build-bed' ||
                command.type === 'potato-bed' ||
                command.type === 'roof-rain' ||
                command.type === 'gather-stones' ||
                command.type === 'build-hearth' ||
                command.type === 'light-yard-hearth' ||
                command.type === 'install-rack' ||
                command.type === 'detach-rack' ||
                command.type === 'build-tower-cache' ||
                command.type === 'store-in-cache' ||
                command.type === 'take-from-cache' ||
                command.type === 'build-chest' ||
                command.type === 'store-in-chest' ||
                command.type === 'take-from-chest' ||
                command.type === 'build-roof'
            ) {
                if (this.requiresCommit) baseWork.push({ command, player: snapshot.player });
                continue;
            }

            const playerId = snapshot.player.playerId;
            if (command.type === 'remove-gutter' || command.type === 'take-drying-rack') {
                const isRack = command.type === 'take-drying-rack';
                const source = isRack ? foresterHouse.rack : freightStation.gutter;
                const take = isRack ? takeDryingRack : removeGutter;

                if (this.requiresCommit && canReachSource(snapshot, source, sources.chunks))
                    next = take({ locations: next, playerId, itemId: command.itemId });

                continue;
            }

            if (command.type === 'discard-plank') {
                if (this.requiresCommit)
                    next = discardPlank({ playerId, locations: next, itemId: command.itemId });
                continue;
            }

            const items = playerInventory(next, playerId);

            if (command.type === 'use-bandage') {
                next = useBandage({ snapshot, locations: next, itemId: command.itemId });

                continue;
            }

            if (command.type === 'craft-bandage') {
                const result = craftBandage(items, command.itemId);
                if (result === null) continue;

                const { cell, ...item } = result;
                next = next.map(location =>
                    location.type === 'container' &&
                    location.playerId === playerId &&
                    location.item.itemId === item.itemId
                        ? { ...location, item, cell }
                        : location,
                );
                continue;
            }

            if (command.type === 'harvest-potato') {
                const { lootTimers } = sources;
                if (
                    !this.requiresCommit ||
                    lootTimers === undefined ||
                    snapshot.worldTimeMs === undefined
                )
                    continue;

                const row = farmstead.rows.find(candidate => candidate.id === command.itemId);
                if (row === undefined || !canReachSource(snapshot, row.position, sources.chunks))
                    continue;

                const harvest = harvestPotato({
                    locations: next,
                    playerId,
                    rowId: row.id,
                    revision: command.revision,
                    readyAtWorldMs: lootTimers.potatoReadyAt(row.id),
                    worldTimeMs: snapshot.worldTimeMs,
                });
                if (harvest === null) continue;

                lootTimers.stagePotato(row.id, harvest.readyAtWorldMs);
                next = harvest.locations;
                continue;
            }

            if (
                command.type === 'harvest-tomato' ||
                command.type === 'plant-seeds' ||
                command.type === 'water-garden'
            ) {
                if (!this.requiresCommit) continue;
                if (!canReachSource(snapshot, garden.position, sources.chunks)) continue;

                const input = {
                    locations: next,
                    playerId,
                    itemId: command.itemId,
                    worldTimeMs: snapshot.worldTimeMs ?? 0,
                };
                if (command.type === 'water-garden') next = waterGarden({ ...command, ...input });
                else if (command.type === 'plant-seeds') next = plantSeeds(input);
                else next = harvestTomato(input);
                continue;
            }

            const isGate =
                command.type === 'build-gate' ||
                command.type === 'open-gate' ||
                command.type === 'close-gate';
            if (command.type === 'build-wall' || isGate) {
                if (!this.requiresCommit) continue;

                const construction = {
                    player: snapshot.player,
                    siteId: command.siteId,
                    itemId: command.itemId,
                    locations: next,
                    chunks: sources.chunks ?? [],
                    zombies: this.getZombies(),
                    corpses: this.corpses,
                };
                next =
                    command.type === 'build-wall'
                        ? buildWall({ ...construction, sectionId: command.sectionId })
                        : changeGate({
                              ...construction,
                              type: command.type,
                              revision: command.revision,
                          });
                continue;
            }

            if (command.type === 'lay-foundation') {
                if (!this.requiresCommit) continue;

                const site = baseSites.find(candidate => candidate.id === command.siteId);
                if (site === undefined || !canReachSource(snapshot, site.position, sources.chunks))
                    continue;

                const player = snapshot.player.position;
                if (
                    this.siteOccupied({
                        footprint: site.footprint,
                        player,
                        locations: next,
                        chunks: sources.chunks ?? [],
                    })
                )
                    continue;

                next = layFoundation({
                    site,
                    locations: next,
                    playerId,
                    plankIds: command.plankIds,
                });
                continue;
            }

            if (command.type === 'saw-firewood') {
                if (
                    !this.requiresCommit ||
                    !canReachSource(snapshot, sawmill.position, sources.chunks)
                )
                    continue;

                const planks = sawFirewood(items, command.itemId);
                if (planks === null) continue;

                next = [
                    ...next.filter(location => location.item.itemId !== command.itemId),
                    ...planks.map(({ cell, ...item }) => ({
                        type: 'container' as const,
                        playerId,
                        cell,
                        item,
                    })),
                ];
                continue;
            }

            if (command.type === 'light-hearth') {
                if (sources.workshop === undefined || snapshot.worldTimeMs === undefined) continue;
                if (!canReachSource(snapshot, workshopHearth.position, sources.chunks)) continue;

                const result = lightHearth({
                    workshop: sources.workshop,
                    worldTimeMs: snapshot.worldTimeMs,
                    playerId,
                    locations: next,
                    itemId: command.itemId,
                    revision: command.revision,
                });
                if (result === null) continue;

                sources.workshop = result.workshop;
                next = result.locations;
                continue;
            }

            if (command.type === 'prepare-water') {
                // Another tab may still show the tablet action while this serving is boiling.
                if (command.itemId === sources.cookingId) continue;

                next = prepareWater({ ...command, locations: next, playerId });

                continue;
            }

            if (
                command.type === 'fill-bottle' ||
                command.type === 'collect-rain' ||
                command.type === 'collect-spring'
            ) {
                const isBarrel = command.type === 'collect-rain';
                const isTap = command.type === 'fill-bottle';
                const stockMs = sources.rainStockMs ?? 0;
                if (isTap && !sources.isTapRunning) continue;
                if (isBarrel && stockMs < rainBarrel.rainMsPerServing) continue;

                const source = waterSources[command.type];
                if (!canReachSource(snapshot, source.position, sources.chunks)) continue;

                const filled = fillBottle({
                    locations: next,
                    playerId,
                    itemId: command.itemId,
                    revision: command.revision,
                    isRainwater: !isTap,
                });
                if (isBarrel && filled !== next)
                    sources.rainStockMs = stockMs - rainBarrel.rainMsPerServing;
                next = filled;

                continue;
            }

            if (
                command.type === 'drink-water' ||
                command.type === 'eat-ration' ||
                isAppleCommand(command)
            ) {
                next = consume({
                    snapshot,
                    locations: next,
                    itemId: command.itemId,
                    kind: command.type,
                    ...(command.type === 'drink-water' ? { revision: command.revision ?? 0 } : {}),
                });
                continue;
            }

            if (command.type === 'equip-weapon' || command.type === 'unequip-weapon') {
                if (health(snapshot) > 0)
                    next = transferWeapon({
                        locations: next,
                        playerId,
                        itemId: command.itemId,
                        type: command.type,
                    });

                continue;
            }

            const location = next.find(candidate => candidate.item.itemId === command.itemId);

            if (location === undefined) continue;

            if (command.type === 'store-item') {
                next = this.storeItem({ command, location, locations: next, snapshot });
                continue;
            }

            if (command.type === 'inventory-move') {
                const isOwner = location.type === 'container' && location.playerId === playerId;

                if (location.type !== 'container' || !isOwner) continue;

                const placed = placeInventoryItem({
                    items,
                    item: location.item,
                    cell: command.cell,
                });
                const isMoved =
                    location.cell.column !== command.cell.column ||
                    location.cell.row !== command.cell.row;

                if (placed !== null && isMoved) {
                    next = next.map(candidate =>
                        candidate === location
                            ? { ...location, cell: { ...command.cell } }
                            : candidate,
                    );
                }

                continue;
            }

            // The empty bottle is a projection of the two expired records until pickup commits.
            const pickupLocation = location.type === 'expired' ? springBottle(next) : location;
            if (pickupLocation === null || pickupLocation.item.itemId !== command.itemId) continue;

            const corpse =
                location.type === 'corpse'
                    ? this.corpses.find(candidate => {
                          const isTarget = candidate.corpseId === location.corpseId;
                          const isAvailable = candidate.expiresAtMs > this.now();
                          return isTarget && isAvailable;
                      })
                    : undefined;
            const storage =
                location.type === 'storage'
                    ? crates.find(candidate => candidate.storageId === location.storageId)
                    : undefined;
            const sourcePosition =
                pickupLocation.type === 'ground'
                    ? pickupLocation.item.position
                    : (corpse?.position ?? storage?.position ?? snapshot.player.position);
            const picked = pickUpItem({
                powerCutoffMs: this.powerCutoffMs,
                worldTimeMs: snapshot.worldTimeMs ?? 0,
                ...(corpse === undefined ? {} : { corpse }),
                ...(storage === undefined ? {} : { storage }),
                location: pickupLocation,
                player: snapshot.player,
                itemId: command.itemId,
                obstacles: worldObstacles(
                    loadWorldChunks({
                        positions: [snapshot.player.position, sourcePosition],
                        previousChunks: sources.chunks ?? [],
                    }),
                    snapshot.workshop,
                    next === this.locations ? this.committedWalls : installedWalls(next),
                ),
                items,
            });

            if (picked !== pickupLocation)
                next = next.map(candidate => (candidate === location ? picked : candidate));
        }

        this.pending.clear();

        if (this.requiresCommit) {
            if (next !== this.locations) this.pendingSave = next;
        } else {
            this.locations = next;
        }

        return baseWork;
    }

    private storeItem({
        command,
        location,
        locations,
        snapshot,
    }: {
        readonly command: StoreItemCommand;
        readonly location: ItemLocation;
        readonly locations: readonly ItemLocation[];
        readonly snapshot: MovementSnapshot;
    }): readonly ItemLocation[] {
        const isOwned =
            location.type === 'container' && location.playerId === snapshot.player.playerId;
        const isFridge = command.storageId === fridge.id;
        const crate = isFridge ? fridge : workshopCrate;
        if (!this.requiresCommit || !isOwned || command.storageId !== crate.id) return locations;

        if (!isRegistered(locations, crate.stock.itemId)) return locations;
        if (locations.filter(inStorage(crate.id)).length >= crate.capacity) return locations;
        if (!canReachSource(snapshot, crate.position)) return locations;

        const { item } = location;
        if (isFridge && !('harvestedAtWorldMs' in item) && item.kind !== 'ration') return locations;

        const stored =
            isFridge && 'harvestedAtWorldMs' in item
                ? { ...item, chilledAtWorldMs: snapshot.worldTimeMs ?? 0 }
                : item;

        return locations.map(candidate =>
            candidate === location
                ? { type: 'storage', storageId: crate.id, item: stored }
                : candidate,
        );
    }

    hands(playerId: string): Item | null {
        return playerHands(this.locations, playerId);
    }

    stagedLocations(): readonly ItemLocation[] {
        return (this.pendingSave ?? this.locations).map(copyItemLocation);
    }

    stageLocations(locations: readonly ItemLocation[]): void {
        const next = locations.map(copyItemLocation);
        if (this.requiresCommit) this.pendingSave = next;
        else this.locations = next;
    }

    stageItem(item: Item): void {
        const source = this.pendingSave ?? this.locations;
        const next = source.map(location => {
            if (
                location.item.itemId !== item.itemId ||
                location.type === 'foundation' ||
                location.type === 'potato-bed' ||
                location.type === 'roof-gutter' ||
                location.type === 'yard-hearth' ||
                location.type === 'hearth-rack' ||
                location.type === 'bed' ||
                location.type === 'chest' ||
                location.type === 'tower-cache' ||
                location.type === 'roof' ||
                location.type === 'wall' ||
                location.type === 'gate' ||
                location.type === 'consumed' ||
                location.type === 'planted'
            )
                return location;
            if (location.type === 'ground')
                return { ...location, item: { ...item, position: { ...location.item.position } } };
            return { ...location, item: { ...item } };
        });
        if (this.requiresCommit) this.pendingSave = next;
        else this.locations = next;
    }

    weightGrams(playerId: string): number {
        return equipmentWeightGrams({
            items: playerInventory(this.locations, playerId),
            hands: playerHands(this.locations, playerId),
        });
    }

    weapon(movement: MovementSnapshot): WeaponId | null {
        const hands = playerHands(this.locations, movement.player.playerId);

        return hands !== null && isWeaponId(hands.kind) ? hands.kind : null;
    }

    private siteOccupied(input: {
        footprint: WorldObstacle;
        player: WorldPosition;
        locations: readonly ItemLocation[];
        chunks: readonly WorldChunk[];
    }): boolean {
        return isFootprintOccupied({ ...input, zombies: this.getZombies(), corpses: this.corpses });
    }

    private foundationStatus(
        player: WorldPosition,
        chunks: readonly WorldChunk[],
    ): Pick<PickupSnapshot, 'foundationSiteId' | 'blockedSiteId' | 'blockedSectionIds'> {
        const installed = this.committedWalls;
        if (installed !== undefined) {
            const nearby = nearbyWallSections(installed, player);
            if (nearby.length === 0) return { foundationSiteId: installed.siteId };

            const zombies = this.getZombies();
            const blockedSectionIds = nearby
                .filter(footprint =>
                    isFootprintOccupied({
                        footprint,
                        player,
                        zombies,
                        chunks,
                        locations: this.locations,
                        corpses: this.corpses,
                    }),
                )
                .map(section => section.id);

            return { foundationSiteId: installed.siteId, blockedSectionIds };
        }

        const site = baseSites.find(
            ({ position }) =>
                Math.hypot(position.xMeters - player.xMeters, position.yMeters - player.yMeters) <=
                pickupSettings.rangeMeters,
        );
        if (
            site !== undefined &&
            this.siteOccupied({
                footprint: site.footprint,
                player,
                chunks,
                locations: this.locations,
            })
        )
            return { foundationSiteId: null, blockedSiteId: site.id };

        return { foundationSiteId: null };
    }

    private visibleStorage({
        snapshot,
        locations,
        previousChunks,
        supportsChest,
        hasTowerCache,
    }: {
        readonly snapshot: MovementSnapshot;
        readonly locations: readonly ItemLocation[];
        readonly previousChunks: readonly WorldChunk[];
        readonly supportsChest: boolean;
        readonly hasTowerCache: boolean;
    }): StorageLoot | undefined {
        const position = snapshot.player.position;
        const walls = this.committedWalls;
        const chest =
            supportsChest && walls?.chest
                ? chestPosition(walls.siteId, walls.chest.slot)
                : undefined;
        const inView = (target: WorldPosition): boolean =>
            Math.hypot(position.xMeters - target.xMeters, position.yMeters - target.yMeters) <=
            worldLootSettings.visibilityMeters;

        // The visibility radii of these landmarks cannot overlap.
        let crate: { storageId: string; position: WorldPosition; stockId?: string } | undefined;
        if (hasTowerCache) crate = { storageId: towerCache.id, position: towerCache.position };
        else if (chest !== undefined && inView(chest))
            crate = { storageId: supplyChest.id, position: chest };
        else crate = crates.find(candidate => inView(candidate.position));
        if (crate === undefined) return;
        if ('stockId' in crate && !isRegistered(locations, crate.stockId)) return;

        const chunks = loadWorldChunks({
            positions: [position, crate.position],
            previousChunks,
        });
        const isVisible = isPositionVisible({
            observer: position,
            target: crate.position,
            phase: null,
            obstacles: worldObstacles(chunks, snapshot.workshop, snapshot.baseWalls),
        });
        if (!isVisible) return;

        return {
            ...(crate.storageId === fridge.id && Number.isFinite(this.powerCutoffMs)
                ? { powerCutoffMs: this.powerCutoffMs }
                : {}),
            storageId: crate.storageId,
            position: crate.position,
            items: locations
                .filter(inStorage(crate.storageId))
                .map(location => ({ ...location.item })),
        };
    }

    snapshot(
        movement: MovementSnapshot,
        {
            supportsDriedTomato = true,
            supportsDryingRack = true,
            supportsGutter = true,
            supportsFirewood = true,
            supportsYardHearth = true,
            supportsPlanks = true,
            supportsChest = true,
            supportsTowerCache = true,
            supportsPotato = true,
            supportsPotatoStew = true,
            chunks = [],
        }: {
            supportsDriedTomato?: boolean;
            supportsDryingRack?: boolean;
            supportsGutter?: boolean;
            supportsFirewood?: boolean;
            supportsYardHearth?: boolean;
            supportsPlanks?: boolean;
            supportsChest?: boolean;
            supportsTowerCache?: boolean;
            supportsPotato?: boolean;
            supportsPotatoStew?: boolean;
            chunks?: readonly WorldChunk[];
        } = {},
    ): PickupSnapshot {
        // Older clients reject the entire inventory on an unknown item kind.
        const locations =
            supportsDriedTomato &&
            supportsDryingRack &&
            supportsGutter &&
            supportsYardHearth &&
            supportsFirewood &&
            supportsPlanks &&
            supportsPotato &&
            supportsPotatoStew
                ? this.locations
                : this.locations.filter(({ item }) => {
                      if (item.kind === 'dried-tomato') return supportsDriedTomato;
                      if (item.kind === 'dryingRack') return supportsDryingRack;
                      if (item.kind === 'gutter') return supportsGutter;
                      if (item.kind === 'firewood') return supportsFirewood;
                      if (item.kind === 'hearthStones') return supportsYardHearth;
                      if (item.kind === 'plank') return supportsPlanks;
                      if (item.kind === 'potato') return supportsPotato;
                      if (item.kind === 'potato-stew') return supportsPotatoStew;

                      return true;
                  });
        const position = movement.player.position;
        const nowMs = this.now();
        const distance = (item: {
            readonly position: { readonly xMeters: number; readonly yMeters: number };
        }): number =>
            Math.hypot(
                item.position.xMeters - position.xMeters,
                item.position.yMeters - position.yMeters,
            );
        const isNearHouse =
            distance({ position: foresterHouse.rack }) <= daylightPhases.day.visibilityMeters;
        const isNearStation =
            distance({ position: freightStation.gutter }) <= worldLootSettings.visibilityMeters;
        const groundItems = this.locations.filter(location => location.type === 'ground');
        if (
            distance({ position: forestSpring.bottlePosition }) <=
            worldLootSettings.visibilityMeters
        ) {
            const bottle = springBottle(this.locations);
            if (bottle !== null) groundItems.push(bottle);
        }

        const ground = groundItems
            .filter(location => distance(location.item) <= worldLootSettings.visibilityMeters)
            .sort((first, second) => distance(first.item) - distance(second.item))[0];
        const playerId = movement.player.playerId;
        const isNearCache =
            supportsPlanks &&
            supportsTowerCache &&
            this.requiresCommit &&
            distance(towerCache) <= worldLootSettings.visibilityMeters;
        const hasTowerCache =
            isNearCache && this.locations.some(location => location.type === 'tower-cache');
        const storage = this.visibleStorage({
            snapshot: movement,
            locations,
            previousChunks: chunks,
            supportsChest,
            hasTowerCache,
        });
        const crop =
            distance(garden) <= worldLootSettings.visibilityMeters
                ? gardenCrop(this.locations, movement.worldTimeMs ?? 0)
                : undefined;
        // Legacy clients can only target the seed packet. Keep their first harvest terminal.
        const isRegrowth = crop !== undefined && crop.itemId !== garden.seeds.itemId;
        const gardenStatus = isRegrowth ? 'harvested' : (crop?.status ?? 'empty');

        return {
            ...(isNearCache && !hasTowerCache ? { canBuildTowerCache: true } : {}),
            ...(supportsDryingRack && this.requiresCommit && isNearHouse
                ? { foresterRackId: foresterRackId(this.locations) }
                : {}),
            ...(supportsGutter && this.requiresCommit && isNearStation
                ? { stationGutterId: stationGutterId(this.locations) }
                : {}),
            ...(supportsPlanks && this.requiresCommit
                ? this.foundationStatus(position, chunks)
                : {}),
            ...(crop === undefined ? {} : { gardenCrop: crop }),
            ...(canReachSource(movement, garden.position, chunks) ? { gardenStatus } : {}),
            ...(storage === undefined ? {} : { storage }),
            type: 'pickup-state',
            inventoryVersion,
            protocolVersion,
            worldId: movement.worldId,
            playerId,
            tick: movement.tick,
            groundItem:
                ground?.type === 'ground'
                    ? { ...ground.item, position: { ...ground.item.position } }
                    : null,
            items: playerInventory(locations, playerId),
            hands: playerHands(this.locations, playerId),
            corpses: this.corpses
                .filter(
                    corpse =>
                        corpse.expiresAtMs > nowMs &&
                        distance(corpse) <= worldLootSettings.visibilityMeters,
                )
                .sort((first, second) => distance(first) - distance(second))
                .slice(0, 128)
                .map(corpse => ({
                    ...corpse,
                    position: { ...corpse.position },
                    items: locations.flatMap(location =>
                        location.type === 'corpse' && location.corpseId === corpse.corpseId
                            ? [{ ...location.item }]
                            : [],
                    ),
                })),
        };
    }
}
