import { Client, Room } from '@colyseus/sdk';
import type {
    InventoryCell,
    MovementDirection,
    MovementModifiers,
    PistolItem,
    WorkshopAction,
    WorldPosition,
} from '@zombi-survive/domain';
import {
    type AppleCommand,
    type BaseSleepTarget,
    type BoilWaterCommand,
    type BuildBedCommand,
    type BuildChestCommand,
    type BuildRoofCommand,
    type BuildTowerCacheCommand,
    type BuildWallCommand,
    type ChopFirewoodCommand,
    type CookCommand,
    type DiscardPlankCommand,
    type DismantleBaseCommand,
    type DryTomatoCommand,
    type FillBottleCommand,
    type FirearmSnapshot,
    firearmVersion,
    type GateCommand,
    type HealthSnapshot,
    initialStateRequest,
    inventoryVersion,
    isFirearmSnapshot,
    isHealthSnapshot,
    isMeleeAction,
    isMeleeSnapshot,
    isPickupSnapshot,
    isProfileResult,
    isProfileSnapshot,
    isShotAction,
    isShotAim,
    isZombieSnapshot,
    type LayFoundationCommand,
    type LightHearthCommand,
    localWorldRoomId,
    type MeleeAction,
    type MeleeIntent,
    type MeleeSnapshot,
    meleeVersion,
    type MovementInputCommand,
    type MovementSnapshot,
    type MovementTargetCommand,
    type PickupSnapshot,
    type PotatoBedCommand,
    type PrepareWaterCommand,
    type ProfileResult,
    type ProfileSnapshot,
    profileVersion,
    protocolVersion,
    type RepairClubCommand,
    type RepairFenceCommand,
    type RestCommand,
    type RoofRainCommand,
    type ShotAction,
    type ShotAim,
    type StoreItemCommand,
    type TransferChestCommand,
    type TransferTowerCacheCommand,
    type TreatWoundCommand,
    type YardHearthCommand,
    type ZombieSnapshot,
} from '@zombi-survive/protocol';
import { placeInventoryItem } from '@zombi-survive/simulation';

import {
    createMovementInput,
    createMovementTarget,
    readMovementSnapshot,
} from './movement-contract.js';

type WaterGardenTarget = {
    readonly itemId: string;
    readonly revision: number;
    readonly cropId: string;
};

// The SDK exposes joined rooms only after the handshake. Retain the pending room
// so navigation or a handshake timeout can also close its socket.
class LocalWorldClient extends Client {
    private pendingRoom: Pick<Room<unknown>, 'connection'> | null = null;

    protected override createRoom<State>(name: string): Room<unknown, State> {
        const room = new Room<unknown, State>(name);
        room.reconnection.enabled = false;
        this.pendingRoom = room;

        return room;
    }

    cancelJoin(): void {
        this.pendingRoom?.connection.close();
        this.pendingRoom = null;
    }

    completeJoin(): void {
        this.pendingRoom = null;
    }
}

export type WorldConnectionState =
    | { readonly status: 'connecting' | 'disconnected' | 'error' }
    | { readonly status: 'connected'; readonly snapshot: MovementSnapshot };

export const createWorldConnection = (
    origin: string,
    onStateChange: (state: WorldConnectionState) => void,
    onCommandSent?: (command: MovementInputCommand | MovementTargetCommand) => void,
    onPickupChange?: (snapshot: PickupSnapshot) => void,
    onZombieChange?: (snapshot: ZombieSnapshot) => void,
    onHealthChange?: (snapshot: HealthSnapshot) => void,
    onMeleeChange?: (snapshot: MeleeSnapshot) => void,
    onProfileChange?: (snapshot: ProfileSnapshot) => void,
    onMeleeAction?: (action: MeleeAction) => void,
    onShotAction?: (action: ShotAction) => void,
    onFirearmChange?: (snapshot: FirearmSnapshot) => void,
): {
    connect: () => Promise<void>;
    shoot: (aim: ShotAim) => void;
    reloadWeapon: () => void;
    sendMelee: (intent: MeleeIntent) => void;
    renamePlayer: (displayName: string) => Promise<ProfileResult>;
    sendMovement: (direction: MovementDirection, modifiers?: MovementModifiers) => void;
    sendTarget: (target: WorldPosition, modifiers?: MovementModifiers) => void;
    pickUp: (itemId: string) => void;
    moveItem: (itemId: string, cell: InventoryCell) => void;
    storeItem: (target: Pick<StoreItemCommand, 'itemId' | 'storageId'>) => void;
    drinkWater: (itemId: string, revision: number) => void;
    fillBottle: (target: Pick<FillBottleCommand, 'type' | 'itemId' | 'revision'>) => void;
    prepareWater: (target: Pick<PrepareWaterCommand, 'itemId' | 'tabletId' | 'revision'>) => void;
    boilWater: (
        target: Pick<
            BoilWaterCommand,
            'itemId' | 'revision' | 'hearthUntilWorldMs' | 'hearthSiteId'
        >,
    ) => void;
    useApple: (itemId: string, type: AppleCommand['type']) => void;
    eatRation: (itemId: string) => void;
    chopFirewood: (target: Pick<ChopFirewoodCommand, 'itemId' | 'readyAtWorldMs'>) => void;
    removeGutter: (itemId: string) => void;
    takeDryingRack: (itemId: string) => void;
    sawFirewood: (itemId: string) => void;
    layFoundation: (
        target: Pick<LayFoundationCommand, 'siteId' | 'plankIds' | 'baseRevision'>,
    ) => void;
    buildWall: (
        target: Pick<BuildWallCommand, 'siteId' | 'sectionId' | 'itemId' | 'baseRevision'>,
    ) => void;
    buildRoof: (target: Omit<BuildRoofCommand, 'protocolVersion' | 'inventoryVersion'>) => void;
    changeRoofRain: (target: Omit<RoofRainCommand, 'protocolVersion' | 'inventoryVersion'>) => void;
    changePotatoBed: (
        target: Omit<PotatoBedCommand, 'protocolVersion' | 'inventoryVersion'>,
    ) => void;
    changeYardHearth: (
        target: Omit<YardHearthCommand, 'protocolVersion' | 'inventoryVersion'>,
    ) => void;
    buildBed: (target: Omit<BuildBedCommand, 'protocolVersion' | 'inventoryVersion'>) => void;
    buildTowerCache: (
        target: Omit<BuildTowerCacheCommand, 'protocolVersion' | 'inventoryVersion'>,
    ) => void;
    transferTowerCacheItem: (
        target: Omit<TransferTowerCacheCommand, 'protocolVersion' | 'inventoryVersion'>,
    ) => void;
    buildChest: (target: Omit<BuildChestCommand, 'protocolVersion' | 'inventoryVersion'>) => void;
    transferChestItem: (
        target: Omit<TransferChestCommand, 'protocolVersion' | 'inventoryVersion'>,
    ) => void;
    dismantleBase: (
        target: Omit<DismantleBaseCommand, 'protocolVersion' | 'inventoryVersion'>,
    ) => void;
    discardPlank: (target: Pick<DiscardPlankCommand, 'itemId' | 'baseRevision'>) => void;
    repairFence: (target: Omit<RepairFenceCommand, 'protocolVersion' | 'inventoryVersion'>) => void;
    changeGate: (target: Omit<GateCommand, 'protocolVersion' | 'inventoryVersion'>) => void;
    lightHearth: (target: Pick<LightHearthCommand, 'itemId' | 'revision'>) => void;
    dryTomato: (
        target: Pick<
            DryTomatoCommand,
            'itemId' | 'rackId' | 'baseRevision' | 'hearthUntilWorldMs' | 'hearthSiteId'
        >,
    ) => void;
    cook: (
        target: Pick<
            CookCommand,
            'itemId' | 'bottleId' | 'revision' | 'hearthUntilWorldMs' | 'hearthSiteId'
        >,
    ) => void;
    repairClub: (target: Pick<RepairClubCommand, 'itemId' | 'kitId' | 'durability'>) => void;
    treatWound: (itemId: string, woundId: number) => void;
    harvest: (itemId: string) => void;
    harvestPotato: (target: { itemId: string; revision: number }) => void;
    plant: (itemId: string) => void;
    waterGarden: (target: WaterGardenTarget) => void;
    craftBandage: (itemId: string) => void;
    useBandage: (itemId: string) => void;
    sendWorkshop: (command: WorkshopAction) => void;
    sendRest: (type: RestCommand['type'], base?: BaseSleepTarget) => void;
    respawn: () => void;
    disconnect: () => void;
    dispose: () => void;
} => {
    let activeRoom: Room<unknown> | null = null;
    let attempt = 0;
    let isDisposed = false;
    let abortController: AbortController | null = null;
    let sequence = 0;
    let sleepSequence = 0;
    let treatmentSequence = 0;
    let cookingSequence = 0;
    let choppingSequence = 0;
    let repairSequence = 0;
    let lifeRevision = 0;
    let heldPistol: PistolItem | null = null;
    let isReloading = false;
    const lifeFields = (): { readonly lifeRevision?: number } =>
        lifeRevision === 0 ? {} : { lifeRevision };
    let isReady = false;
    let acceptProfile: ((value: unknown) => boolean) | null = null;

    const closeRoom = (): void => {
        const room = activeRoom;
        activeRoom = null;
        isReady = false;
        lifeRevision = 0;
        heldPistol = null;
        isReloading = false;
        acceptProfile = null;
        room?.connection.close();
    };

    const connect = async (): Promise<void> => {
        if (isDisposed) {
            return;
        }

        const currentAttempt = ++attempt;
        sequence = 0;
        abortController?.abort();
        closeRoom();
        const controller = new AbortController();
        abortController = controller;
        const client = new LocalWorldClient(origin, {
            fetchFn: (url, options) =>
                fetch(url, {
                    ...options,
                    credentials: 'same-origin',
                    signal: controller.signal,
                }),
        });
        const isCurrentAttempt = (): boolean => !isDisposed && attempt === currentAttempt;
        const timeout = window.setTimeout(() => {
            controller.abort();
        }, 10000);
        const interrupted = new Promise<never>((_, reject) => {
            controller.signal.addEventListener(
                'abort',
                () => {
                    client.cancelJoin();

                    if (isCurrentAttempt()) {
                        closeRoom();
                    }

                    reject(new Error('Connection cancelled or timed out.'));
                },
                { once: true },
            );
        });
        onStateChange({ status: 'connecting' });

        try {
            const room: Room<unknown> = await Promise.race([
                client.joinById<unknown>(localWorldRoomId, {
                    gutter: true,
                    dryingRack: true,
                    tomatoDrying: true,
                    firewood: true,
                    planks: true,
                    yardHearth: true,
                    potatoBed: true,
                    chest: true,
                    towerCache: true,
                    potato: true,
                    potatoStew: true,
                }),
                interrupted,
            ]);
            client.completeJoin();

            if (!isCurrentAttempt()) {
                room.connection.close();

                return;
            }

            activeRoom = room;
            const received: { snapshot: MovementSnapshot | null } = { snapshot: null };
            const isActiveRoom = (): boolean => isCurrentAttempt() && activeRoom === room;
            const acceptSnapshot = (value: unknown): void => {
                if (!isActiveRoom()) {
                    return;
                }

                const snapshot = readMovementSnapshot(value);

                if (snapshot === null) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                if (received.snapshot !== null) {
                    const isSameWorld = snapshot.worldId === received.snapshot.worldId;
                    const isSamePlayer =
                        snapshot.player.playerId === received.snapshot.player.playerId;

                    if (!isSameWorld || !isSamePlayer) {
                        closeRoom();
                        onStateChange({ status: 'error' });

                        return;
                    }

                    if (snapshot.tick <= received.snapshot.tick) {
                        return;
                    }
                }

                received.snapshot = snapshot;

                if (isReady) {
                    onStateChange({ status: 'connected', snapshot });
                }
            };
            room.onMessage<unknown>('movement-snapshot', acceptSnapshot);
            let pickupTick = -1;
            room.onMessage<unknown>('pickup-state', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) {
                    return;
                }

                if (!isPickupSnapshot(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                const isValidInventory = value.items.every(
                    item =>
                        placeInventoryItem({ items: value.items, item, cell: item.cell }) !== null,
                );

                if (!isValidInventory) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;

                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                if (value.tick <= pickupTick) {
                    return;
                }

                pickupTick = value.tick;
                heldPistol = value.hands?.kind === 'pistol' ? { ...value.hands } : null;
                onPickupChange?.(value);
            });
            let zombieTick = -1;
            room.onMessage<unknown>('zombie-state', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) {
                    return;
                }

                if (!isZombieSnapshot(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                if (value.worldId !== received.snapshot.worldId) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                if (value.tick <= zombieTick) {
                    return;
                }

                zombieTick = value.tick;
                onZombieChange?.(value);
            });
            let profileRevision = -1;
            acceptProfile = (value: unknown): boolean => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) {
                    return false;
                }

                if (!isProfileSnapshot(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return false;
                }

                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;

                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return false;
                }

                if (value.revision > profileRevision) {
                    profileRevision = value.revision;
                    onProfileChange?.(value);
                }

                return true;
            };
            const acceptRoomProfile = acceptProfile;
            room.onMessage<unknown>('profile-state', value => {
                acceptRoomProfile(value);
            });
            let meleeTick = -1;
            room.onMessage<unknown>('melee-state', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) return;

                if (!isMeleeSnapshot(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }
                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;
                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }
                if (value.tick <= meleeTick) return;

                meleeTick = value.tick;
                onMeleeChange?.(value);
            });
            let actionTick = -1;
            room.onMessage<unknown>('melee-action', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) {
                    return;
                }

                if (!isMeleeAction(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }

                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;

                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }

                if (value.tick <= actionTick) {
                    return;
                }

                actionTick = value.tick;
                onMeleeAction?.(value);
            });
            let firearmTick = -1;
            room.onMessage<unknown>('firearm-state', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) return;

                if (!isFirearmSnapshot(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }

                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;

                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }

                if (value.tick <= firearmTick) return;

                firearmTick = value.tick;
                isReloading = value.reload !== null;
                onFirearmChange?.(value);
            });
            let shotTick = -1;
            room.onMessage<unknown>('shot-action', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) return;
                if (!isShotAction(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }
                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;
                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                    return;
                }
                if (value.tick <= shotTick) return;
                shotTick = value.tick;
                onShotAction?.(value);
            });
            let healthTick = -1;
            room.onMessage<unknown>('health-state', value => {
                if (!isActiveRoom() || !isReady || received.snapshot === null) {
                    return;
                }

                if (!isHealthSnapshot(value)) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                const isSameWorld = value.worldId === received.snapshot.worldId;
                const isSamePlayer = value.playerId === received.snapshot.player.playerId;

                if (!isSameWorld || !isSamePlayer) {
                    closeRoom();
                    onStateChange({ status: 'error' });

                    return;
                }

                if (value.tick <= healthTick) {
                    return;
                }

                healthTick = value.tick;
                lifeRevision = value.lifeRevision ?? 0;
                onHealthChange?.(value);
            });
            room.onLeave(() => {
                if (isActiveRoom()) {
                    activeRoom = null;
                    isReady = false;
                    onStateChange({ status: 'disconnected' });
                }
            });
            room.onError(() => {
                if (isActiveRoom()) {
                    closeRoom();
                    onStateChange({ status: 'error' });
                }
            });

            const value = await room.request<undefined, unknown>(initialStateRequest, undefined, {
                timeout: 10000,
            });
            acceptSnapshot(value);

            if (isActiveRoom() && received.snapshot !== null) {
                isReady = true;
                onStateChange({ status: 'connected', snapshot: received.snapshot });
            }
        } catch {
            if (isCurrentAttempt()) {
                closeRoom();
                onStateChange({ status: 'error' });
            }
        } finally {
            window.clearTimeout(timeout);
        }
    };

    const sendMovement = (
        direction: MovementDirection,
        modifiers: MovementModifiers = {},
    ): void => {
        if (!isReady || activeRoom === null) {
            return;
        }

        try {
            const command = createMovementInput(++sequence, direction, modifiers);
            activeRoom.send('movement-input', { ...command, ...lifeFields() });
            onCommandSent?.(command);
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const disconnect = (): void => {
        attempt++;
        abortController?.abort();
        closeRoom();
        onStateChange({ status: 'disconnected' });
    };

    const sendTarget = (target: WorldPosition, modifiers: MovementModifiers = {}): void => {
        if (!isReady || activeRoom === null) {
            return;
        }

        try {
            const command = createMovementTarget(++sequence, target, modifiers);
            activeRoom.send('movement-target', { ...command, ...lifeFields() });
            onCommandSent?.(command);
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const pickUp = (itemId: string): void => {
        if (!isReady || activeRoom === null) {
            return;
        }

        try {
            activeRoom.send('pickup-item', {
                type: 'pickup-item',
                protocolVersion,
                itemId,
                ...lifeFields(),
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const moveItem = (itemId: string, cell: InventoryCell): void => {
        if (!isReady || activeRoom === null) {
            return;
        }

        try {
            activeRoom.send('inventory-move', {
                type: 'inventory-move',
                protocolVersion,
                inventoryVersion,
                ...lifeFields(),
                itemId,
                cell,
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const storeItem = ({
        itemId,
        storageId,
    }: Pick<StoreItemCommand, 'itemId' | 'storageId'>): void => {
        if (!isReady || activeRoom === null) return;

        try {
            activeRoom.send('store-item', {
                type: 'store-item',
                protocolVersion,
                inventoryVersion,
                ...lifeFields(),
                itemId,
                storageId,
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const sendMelee = (intent: MeleeIntent): void => {
        if (!isReady || activeRoom === null) return;

        try {
            activeRoom.send(intent.type, {
                ...intent,
                protocolVersion,
                meleeVersion,
                ...lifeFields(),
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const useInventoryItem = (
        command:
            | {
                  readonly type: 'drink-water' | 'harvest-potato' | FillBottleCommand['type'];
                  readonly itemId: string;
                  readonly revision: number;
              }
            | (WaterGardenTarget & { readonly type: 'water-garden' })
            | {
                  readonly type:
                      | AppleCommand['type']
                      | 'eat-ration'
                      | 'use-bandage'
                      | 'harvest-tomato'
                      | 'plant-seeds'
                      | 'remove-gutter'
                      | 'take-drying-rack'
                      | 'saw-firewood'
                      | 'craft-bandage';
                  readonly itemId: string;
              }
            | Omit<BoilWaterCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<ChopFirewoodCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<LayFoundationCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<BuildRoofCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<PotatoBedCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<RoofRainCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<YardHearthCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<BuildBedCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<BuildTowerCacheCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<TransferTowerCacheCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<BuildChestCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<TransferChestCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<BuildWallCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<RepairFenceCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<DismantleBaseCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<DiscardPlankCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<GateCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<LightHearthCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<DryTomatoCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<CookCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<RepairClubCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<TreatWoundCommand, 'protocolVersion' | 'inventoryVersion'>
            | Omit<PrepareWaterCommand, 'protocolVersion' | 'inventoryVersion'>,
    ): void => {
        if (!isReady || activeRoom === null) return;

        try {
            activeRoom.send(command.type, {
                ...command,
                protocolVersion,
                inventoryVersion,
                ...lifeFields(),
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const sendRest = (type: RestCommand['type'], base?: BaseSleepTarget): void => {
        if (!isReady || activeRoom === null) return;

        try {
            activeRoom.send(type, {
                type,
                protocolVersion,
                ...lifeFields(),
                ...(type === 'sleep' ? { sequence: ++sleepSequence } : {}),
                ...(base === undefined ? {} : { base }),
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const renamePlayer = async (displayName: string): Promise<ProfileResult> => {
        const room = activeRoom;
        const accept = acceptProfile;

        if (!isReady || room === null || accept === null) {
            throw new Error('Profile is not connected.');
        }

        const value = await room.request<unknown, unknown>(
            'rename-player',
            { type: 'rename-player', protocolVersion, profileVersion, displayName },
            { timeout: 10000 },
        );

        const isCurrentRoom = room === activeRoom;

        if (!isCurrentRoom || !isProfileResult(value)) {
            throw new Error('Profile request expired or returned invalid data.');
        }

        if (value.status === 'saved' && !accept(value.profile)) {
            throw new Error('Invalid profile confirmation.');
        }

        return value;
    };

    const shoot = (aim: ShotAim): void => {
        if (
            !isReady ||
            activeRoom === null ||
            heldPistol === null ||
            isReloading ||
            !isShotAim(aim)
        )
            return;
        try {
            activeRoom.send('shoot-pistol', {
                type: 'shoot-pistol',
                protocolVersion,
                firearmVersion,
                itemId: heldPistol.itemId,
                weaponRevision: heldPistol.revision ?? 0,
                aim: { ...aim },
                ...lifeFields(),
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const reloadWeapon = (): void => {
        if (!isReady || activeRoom === null || heldPistol === null || isReloading) return;

        try {
            activeRoom.send('reload-pistol', {
                type: 'reload-pistol',
                protocolVersion,
                firearmVersion,
                itemId: heldPistol.itemId,
                weaponRevision: heldPistol.revision ?? 0,
                ...lifeFields(),
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const respawn = (): void => {
        if (!isReady || activeRoom === null) return;
        try {
            activeRoom.send('respawn-player', {
                type: 'respawn-player',
                protocolVersion,
                lifeRevision,
            });
        } catch {
            closeRoom();
            onStateChange({ status: 'error' });
        }
    };

    const dispose = (): void => {
        isDisposed = true;
        disconnect();
    };

    return {
        connect,
        shoot,
        reloadWeapon,
        renamePlayer,
        sendMelee,
        sendMovement,
        sendTarget,
        pickUp,
        moveItem,
        storeItem,
        prepareWater: target => {
            useInventoryItem({ type: 'prepare-water', ...target });
        },
        boilWater: target => {
            useInventoryItem({ type: 'boil-water', ...target, sequence: ++cookingSequence });
        },
        fillBottle: useInventoryItem,
        drinkWater: (itemId, revision) => {
            useInventoryItem({ type: 'drink-water', itemId, revision });
        },
        useApple: (itemId, type) => {
            useInventoryItem({ type, itemId });
        },
        eatRation: itemId => {
            useInventoryItem({ type: 'eat-ration', itemId });
        },
        chopFirewood: target => {
            useInventoryItem({ type: 'chop-firewood', ...target, sequence: ++choppingSequence });
        },
        takeDryingRack: itemId => {
            useInventoryItem({ type: 'take-drying-rack', itemId });
        },
        removeGutter: itemId => {
            useInventoryItem({ type: 'remove-gutter', itemId });
        },
        sawFirewood: itemId => {
            useInventoryItem({ type: 'saw-firewood', itemId });
        },
        layFoundation: target => {
            useInventoryItem({ type: 'lay-foundation', ...target });
        },
        buildWall: target => {
            useInventoryItem({ type: 'build-wall', ...target });
        },
        changeGate: useInventoryItem,
        repairFence: useInventoryItem,
        buildRoof: useInventoryItem,
        buildBed: useInventoryItem,
        changePotatoBed: useInventoryItem,
        changeRoofRain: useInventoryItem,
        changeYardHearth: useInventoryItem,
        buildTowerCache: useInventoryItem,
        transferTowerCacheItem: useInventoryItem,
        buildChest: useInventoryItem,
        transferChestItem: useInventoryItem,
        dismantleBase: useInventoryItem,
        discardPlank: target => {
            useInventoryItem({ type: 'discard-plank', ...target });
        },
        lightHearth: target => {
            useInventoryItem({ type: 'light-hearth', ...target });
        },
        dryTomato: target => {
            useInventoryItem({ type: 'dry-tomato', ...target, sequence: ++cookingSequence });
        },
        cook: target => {
            useInventoryItem({ type: 'cook-stew', ...target, sequence: ++cookingSequence });
        },
        repairClub: target => {
            useInventoryItem({ type: 'repair-club', ...target, sequence: ++repairSequence });
        },
        treatWound: (itemId, woundId) => {
            useInventoryItem({
                type: 'treat-wound',
                itemId,
                woundId,
                sequence: ++treatmentSequence,
            });
        },
        harvest: itemId => {
            useInventoryItem({ type: 'harvest-tomato', itemId });
        },
        harvestPotato: target => {
            useInventoryItem({ type: 'harvest-potato', ...target });
        },
        plant: itemId => {
            useInventoryItem({ type: 'plant-seeds', itemId });
        },
        waterGarden: target => {
            useInventoryItem({ type: 'water-garden', ...target });
        },
        craftBandage: itemId => {
            useInventoryItem({ type: 'craft-bandage', itemId });
        },
        useBandage: itemId => {
            useInventoryItem({ type: 'use-bandage', itemId });
        },
        sendWorkshop: command => {
            if (!isReady || activeRoom === null) return;
            try {
                activeRoom.send('workshop-action', {
                    type: 'workshop-action',
                    protocolVersion,
                    ...command,
                    ...lifeFields(),
                });
            } catch {
                closeRoom();
                onStateChange({ status: 'error' });
            }
        },
        sendRest,
        respawn,
        disconnect,
        dispose,
    };
};
