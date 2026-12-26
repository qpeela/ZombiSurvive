import { randomUUID } from 'node:crypto';

import { type AuthContext, type Client, Room } from '@colyseus/core';
import {
    combatSettings,
    corpseSettings,
    daylightPhases,
    deadwood,
    freightStation,
    movementSettings,
    pickupSettings,
    rainBarrel,
    workshopDoor,
    workshopWindow,
    worldGenerationSettings,
} from '@zombi-survive/content';
import type { Corpse, WorkshopAction, WorkshopState, WorldPosition } from '@zombi-survive/domain';
import {
    initialStateRequest,
    isBoilWaterCommand,
    isChopFirewoodCommand,
    isCookCommand,
    isCurrentLifeCommand,
    isDryTomatoCommand,
    isRepairClubCommand,
    isRespawnCommand,
    isRestCommand,
    isTreatWoundCommand,
    isWorkshopCommand,
    localWorldRoomId,
    type MovementSnapshot,
    perishableFoodActions,
    type PickupSnapshot,
    pickupStateRequest,
} from '@zombi-survive/protocol';
import {
    advanceCold,
    advanceNeeds,
    advanceWetness,
    buildBed,
    buildChest,
    buildRoof,
    buildTowerCache,
    builtOrRepairedSections,
    changeDoor,
    changePotatoBed,
    changeRoofRain,
    changeYardHearth,
    checkpointRoofRain,
    crossesStationAlarm,
    dismantleBase,
    drinkWater,
    eatRation,
    type FenceWindups,
    findRespawnPosition,
    getDaylightPhase,
    getWorldWeather,
    initialPlayerNeeds,
    isDoorOccupied,
    isTapRunning,
    isWarmedByHearth,
    movementStepSeconds,
    rainStockAt,
    repairFence,
    stepDoorAttacks,
    stepFenceAttacks,
    stepWorldClock,
    transferChestItem,
    transferTowerCacheItem,
    useApple,
    useWindow,
    windowLanding,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';

import { LocalWorldChopping } from './local-world-chopping.ts';
import { LocalWorldCombat } from './local-world-combat.ts';
import { LocalWorldCooking } from './local-world-cooking.ts';
import { LocalWorldFirearm } from './local-world-firearm.ts';
import { LocalWorldLootTimers } from './local-world-loot-timers.ts';
import { LocalWorldMelee } from './local-world-melee.ts';
import { LocalWorldMovement } from './local-world-movement.ts';
import { LocalWorldPickup } from './local-world-pickup.ts';
import { createLocalWorldProfile } from './local-world-profile.ts';
import { LocalWorldReload } from './local-world-reload.ts';
import { LocalWorldRepair } from './local-world-repair.ts';
import { LocalWorldRest } from './local-world-rest.ts';
import { LocalWorldTreatment } from './local-world-treatment.ts';
import { LocalWorldZombie } from './local-world-zombie.ts';
import { initialLootAt } from './saved-chunk-loot.ts';
import type { SavedCombat } from './saved-combat.ts';
import type { SoloWorldStore } from './solo-world-store.ts';
import type { WorldAccess } from './world-access.ts';

export class LocalWorldRoom extends Room {
    private readonly reload = new LocalWorldReload();
    private readonly cooking = new LocalWorldCooking();
    private readonly chopping = new LocalWorldChopping();
    private readonly dryingClients = new WeakSet<Client>();
    private readonly rackClients = new WeakSet<Client>();
    private readonly gutterClients = new WeakSet<Client>();
    private readonly firewoodClients = new WeakSet<Client>();
    private readonly potatoBedClients = new WeakSet<Client>();
    private readonly yardClients = new WeakSet<Client>();
    private readonly plankClients = new WeakSet<Client>();
    private readonly towerCacheClients = new WeakSet<Client>();
    private readonly chestClients = new WeakSet<Client>();
    private readonly potatoClients = new WeakSet<Client>();
    private readonly potatoStewClients = new WeakSet<Client>();
    private readonly repair = new LocalWorldRepair();
    private readonly treatment = new LocalWorldTreatment();
    private readonly rest = new LocalWorldRest();
    private readonly visitedLootChunks = new Set<string>();
    private readonly firearm = new LocalWorldFirearm();
    private pickup = new LocalWorldPickup();
    private lootTimers = new LocalWorldLootTimers();
    private zombie = new LocalWorldZombie();
    private combat = new LocalWorldCombat();
    private melee = new LocalWorldMelee(this.pickup);
    private movement: LocalWorldMovement | null = null;
    private access: WorldAccess | null = null;
    private saveTimer: ReturnType<typeof setInterval> | undefined;
    private isStopping = false;
    private workshopInput: { readonly sessionId: string; readonly command: WorkshopAction } | null =
        null;
    private worldTimeMs = 0;
    private needs = initialPlayerNeeds;
    private offlineVulnerabilityTicks = 0;
    private pendingStep: (() => void) | null = null;
    private save: ((logoutVulnerabilityTicks?: number) => boolean) | undefined;

    override onCreate(options: {
        access: WorldAccess;
        soloStore?: SoloWorldStore;
        onSaveError: (error: unknown) => void;
        now?: () => number;
    }): void {
        this.roomId = localWorldRoomId;
        this.autoDispose = false;
        this.maxMessagesPerSecond = 20;
        this.maxClients = 16;
        this.access = options.access;

        const now = options.now ?? Date.now;
        this.worldTimeMs = options.soloStore?.initialWorldTimeMs ?? 0;
        let baseRevision = this.worldTimeMs;
        const powerCutoffMs = options.soloStore?.powerCutoffMs ?? Infinity;
        const connectedAtMs = options.soloStore?.waterConnectedAtMs;
        const tapAt = (worldTimeMs: number): boolean =>
            connectedAtMs !== undefined && isTapRunning({ worldTimeMs, connectedAtMs });
        let isPublishedTapRunning = tapAt(this.worldTimeMs);
        let collector = options.soloStore?.initialRainCollector;
        const stockAt = (worldTimeMs: number): number =>
            collector === undefined ? 0 : rainStockAt(collector, worldTimeMs);
        let publishedStockMs = stockAt(this.worldTimeMs);
        this.lootTimers = new LocalWorldLootTimers(
            options.soloStore?.lootPoints(),
            options.soloStore?.initialLootRestocks,
        );
        const saved = options.soloStore?.initialWorld;
        this.zombie = new LocalWorldZombie(
            options.soloStore?.initialZombieHealth,
            options.soloStore?.initialZombiePositions,
        );
        const soloPlayerId = options.access.soloPlayerId;
        let savedCombat: SavedCombat = options.soloStore?.initialCombat ?? {
            health: combatSettings.maxHealth,
            cooldownTicks: 0,
            bleedingTicks: 0,
        };
        this.needs = options.soloStore?.initialNeeds ?? initialPlayerNeeds;
        let lifeRevision = savedCombat.lifeRevision ?? 0;
        let pendingRespawn: number | null = null;
        this.combat = new LocalWorldCombat({
            playerId: soloPlayerId,
            health: savedCombat.health,
            bleedingTicks: savedCombat.bleedingTicks,
            ...(savedCombat.maintenanceXp === undefined
                ? {}
                : { maintenanceXp: savedCombat.maintenanceXp }),
            ...(savedCombat.firstAidXp === undefined ? {} : { firstAidXp: savedCombat.firstAidXp }),
            ...(savedCombat.infectionMs === undefined
                ? {}
                : { infectionMs: savedCombat.infectionMs }),
            ...(savedCombat.wounds === undefined ? {} : { wounds: savedCombat.wounds }),
        });
        let corpses: readonly Corpse[] = options.soloStore?.initialCorpses ?? [];
        this.pickup = new LocalWorldPickup(
            options.soloStore?.initialItemLocations,
            corpses,
            now,
            powerCutoffMs,
            () => this.zombie.spawnBlockers(),
        );
        this.melee = new LocalWorldMelee(this.pickup, {
            playerId: soloPlayerId,
            cooldownTicks: savedCombat.cooldownTicks,
        });
        const movement = new LocalWorldMovement(
            saved?.worldId ?? randomUUID(),
            options.access.soloPlayerId,
            saved?.position,
        );
        this.movement = movement;
        this.offlineVulnerabilityTicks = savedCombat.logoutVulnerabilityTicks ?? 0;
        if (this.offlineVulnerabilityTicks > 0) {
            movement.join('restored:offline', soloPlayerId);
            movement.leave('restored:offline');
        }
        const profile = createLocalWorldProfile(options.soloStore);
        this.onMessage<unknown>('rename-player', (client, command) =>
            profile.rename(movement.snapshot(client.sessionId), command),
        );

        if (options.soloStore !== undefined) {
            const store = options.soloStore;
            this.save = logoutVulnerabilityTicks => {
                try {
                    if (logoutVulnerabilityTicks === undefined) {
                        store.savePosition(movement.soloPosition(), this.worldTimeMs, this.needs);
                    } else {
                        const nextCombat: SavedCombat = {
                            health: savedCombat.health,
                            cooldownTicks: savedCombat.cooldownTicks,
                            bleedingTicks: savedCombat.bleedingTicks,
                            ...(savedCombat.maintenanceXp === undefined
                                ? {}
                                : { maintenanceXp: savedCombat.maintenanceXp }),
                            ...(savedCombat.firstAidXp === undefined
                                ? {}
                                : { firstAidXp: savedCombat.firstAidXp }),
                            ...(savedCombat.infectionMs === undefined
                                ? {}
                                : { infectionMs: savedCombat.infectionMs }),
                            ...(savedCombat.wounds === undefined
                                ? {}
                                : { wounds: savedCombat.wounds }),
                            ...(savedCombat.lifeRevision === undefined
                                ? {}
                                : { lifeRevision: savedCombat.lifeRevision }),
                            ...(logoutVulnerabilityTicks > 0 ? { logoutVulnerabilityTicks } : {}),
                        };
                        store.saveCombat(
                            nextCombat,
                            undefined,
                            movement.soloPosition(),
                            undefined,
                            undefined,
                            undefined,
                            { worldTimeMs: this.worldTimeMs, needs: this.needs },
                        );
                        savedCombat = nextCombat;
                    }
                    return true;
                } catch (error) {
                    this.isStopping = true;
                    clearInterval(this.saveTimer);
                    options.onSaveError(error);
                    return false;
                }
            };
            this.saveTimer = setInterval(() => {
                // Never checkpoint a crossing position ahead of its deferred world commit.
                this.pendingStep?.();
                if (!this.isStopping) this.save?.();
            }, 1000);
        }

        let doorWindups: ReadonlyMap<string, number> = new Map();
        let fenceWindups: FenceWindups = new Map();
        let workshop = options.soloStore?.initialWorkshop;
        let isAlarmTripped = options.soloStore?.initialStationAlarmTripped;
        const approach = (state: WorkshopState, player: WorldPosition) => {
            return {
                workshop: state,
                player,
                zombies: this.zombie.spawnBlockers(),
                obstacles: movement.obstaclesFor(state, this.pickup.baseWalls),
            };
        };
        const worldSnapshot = (snapshot: MovementSnapshot): MovementSnapshot => {
            const { baseWalls } = this.pickup;
            // The input snapshot can still contain the deck removed on this step.
            const base = { ...snapshot, worldTimeMs: this.worldTimeMs };
            if (baseWalls === undefined) delete base.baseWalls;
            else base.baseWalls = baseWalls;
            if (workshop === undefined) return base;

            const { position } = snapshot.player;
            const inRange = (point: WorldPosition) =>
                Math.hypot(position.xMeters - point.xMeters, position.yMeters - point.yMeters) <=
                pickupSettings.rangeMeters;
            const doorOccupied =
                workshop.doorOpen &&
                inRange(workshopDoor.position) &&
                isDoorOccupied(position, this.zombie.spawnBlockers());
            const landing =
                workshop.windowOpen && inRange(workshopWindow.position)
                    ? windowLanding(approach(workshop, position))
                    : null;

            return {
                ...base,
                workshop,
                doorOccupied,
                ...(landing === null ? {} : { climb: landing.action }),
            };
        };
        this.onMessage(initialStateRequest, client => {
            this.pendingStep?.();
            return worldSnapshot(movement.snapshot(client.sessionId));
        });
        this.onMessage<unknown>('workshop-action', (client, value) => {
            if (
                workshop === undefined ||
                client.auth !== soloPlayerId ||
                this.combat.health(soloPlayerId) <= 0
            )
                return;
            if (isCurrentLifeCommand(value, lifeRevision) && isWorkshopCommand(value))
                this.workshopInput = { sessionId: client.sessionId, command: value };
        });
        const pickupSnapshot = (
            client: Client,
            snapshot: MovementSnapshot,
            didRing = false,
        ): PickupSnapshot => {
            const supportsFirewood = this.firewoodClients.has(client);
            const supportsPlanks = this.plankClients.has(client);
            const supportsPotato = this.potatoClients.has(client);
            const { xMeters, yMeters } = snapshot.player.position;
            const isNear = (point: WorldPosition) =>
                Math.hypot(xMeters - point.xMeters, yMeters - point.yMeters) <=
                daylightPhases.day.visibilityMeters;
            const hasAlarm = isAlarmTripped !== undefined && isNear(freightStation.alarm.position);
            const alarmState = isAlarmTripped === true ? 'tripped' : 'armed';
            const stationAlarm = didRing ? 'ringing' : alarmState;

            return {
                ...this.pickup.snapshot(snapshot, {
                    supportsDriedTomato: this.dryingClients.has(client),
                    supportsDryingRack: this.rackClients.has(client),
                    supportsGutter: this.gutterClients.has(client),
                    supportsFirewood,
                    supportsYardHearth: this.yardClients.has(client),
                    supportsPlanks,
                    supportsChest: this.chestClients.has(client),
                    supportsTowerCache: this.towerCacheClients.has(client),
                    supportsPotato,
                    supportsPotatoStew: this.potatoStewClients.has(client),
                    chunks: movement.loadedChunks(),
                }),
                ...(supportsPlanks && options.soloStore !== undefined
                    ? { hasSawmill: true, baseRevision }
                    : {}),
                ...(supportsPotato && options.soloStore !== undefined
                    ? this.lootTimers.potatoRowsNear(snapshot.player.position)
                    : {}),
                ...(hasAlarm ? { stationAlarm } : {}),
                ...(supportsFirewood && isNear(deadwood.position) && options.soloStore !== undefined
                    ? {
                          deadwood: {
                              readyAtWorldMs: this.lootTimers.deadwoodReadyAt(),
                              isChopping: this.chopping.isChopping(),
                          },
                      }
                    : {}),
                ...this.cooking.snapshot(),
                ...this.repair.snapshot(),
                ...(connectedAtMs === undefined
                    ? {}
                    : {
                          isTapRunning: isPublishedTapRunning,
                          rainServings: Math.floor(publishedStockMs / rainBarrel.rainMsPerServing),
                      }),
                restocks: this.lootTimers.snapshot(snapshot.player.position),
            };
        };
        this.onMessage(pickupStateRequest, client =>
            pickupSnapshot(client, worldSnapshot(movement.snapshot(client.sessionId))),
        );
        for (const type of ['equip-weapon', 'unequip-weapon']) {
            this.onMessage<unknown>(type, (client, value) => {
                if (isCurrentLifeCommand(value, lifeRevision))
                    this.pickup.receiveEquipment(client.sessionId, value);
            });
        }
        this.onMessage<unknown>('reload-pistol', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                this.reload.receive(client.sessionId, value);
        });
        this.onMessage<unknown>('shoot-pistol', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                this.firearm.receive(client.sessionId, value);
        });
        this.onMessage<unknown>('melee-attack', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                this.melee.receive(client.sessionId, value);
        });
        this.onMessage<unknown>('pickup-item', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                this.pickup.receive(client.sessionId, value);
        });
        this.onMessage<unknown>('store-item', (client, value) => {
            if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
            if (isCurrentLifeCommand(value, lifeRevision))
                this.pickup.receiveStoreItem(client.sessionId, value);
        });
        this.onMessage<unknown>('inventory-move', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                this.pickup.receiveMove(client.sessionId, value);
        });
        this.onMessage<unknown>('chop-firewood', (client, value) => {
            if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
            if (!isCurrentLifeCommand(value, lifeRevision) || !isChopFirewoodCommand(value)) return;

            this.chopping.request({
                sessionId: client.sessionId,
                command: value,
                origin: { ...movement.soloPosition() },
            });
        });
        for (const type of ['cook-stew', 'boil-water', 'dry-tomato']) {
            this.onMessage<unknown>(type, (client, value) => {
                if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
                if (!isCurrentLifeCommand(value, lifeRevision)) return;
                if (
                    !isCookCommand(value) &&
                    !isBoilWaterCommand(value) &&
                    !isDryTomatoCommand(value)
                )
                    return;
                if (value.type === 'dry-tomato') {
                    if (!this.dryingClients.has(client) || value.baseRevision !== baseRevision)
                        return;
                }
                if (value.type !== type) return;
                if (value.hearthSiteId !== undefined && !this.yardClients.has(client)) return;

                this.cooking.request(client.sessionId, value, movement.soloPosition());
            });
        }
        this.onMessage<unknown>('repair-club', (client, value) => {
            if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
            if (isCurrentLifeCommand(value, lifeRevision) && isRepairClubCommand(value))
                this.repair.request(client.sessionId, value);
        });
        this.onMessage<unknown>('treat-wound', (client, value) => {
            if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
            if (isCurrentLifeCommand(value, lifeRevision) && isTreatWoundCommand(value))
                this.treatment.request(client.sessionId, value, movement.soloPosition());
        });
        this.onMessage<unknown>('use-bandage', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                this.pickup.receiveUseBandage(client.sessionId, value);
        });
        for (const command of [
            'drink-water',
            'eat-ration',
            ...perishableFoodActions,
            'fill-bottle',
            'collect-rain',
            'collect-spring',
            'prepare-water',
            'plant-seeds',
            'harvest-tomato',
            'harvest-potato',
            'water-garden',
            'light-hearth',
            'gather-stones',
            'build-hearth',
            'light-yard-hearth',
            'install-rack',
            'detach-rack',
            'potato-bed',
            'roof-rain',
            'lay-foundation',
            'build-roof',
            'build-bed',
            'build-tower-cache',
            'store-in-cache',
            'take-from-cache',
            'build-chest',
            'store-in-chest',
            'take-from-chest',
            'build-wall',
            'repair-fence',
            'dismantle-base',
            'discard-plank',
            'build-gate',
            'open-gate',
            'close-gate',
            'remove-gutter',
            'take-drying-rack',
            'saw-firewood',
            'craft-bandage',
        ]) {
            this.onMessage<unknown>(command, (client, value) => {
                if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
                if (!isCurrentLifeCommand(value, lifeRevision)) return;
                if (
                    typeof value !== 'object' ||
                    value === null ||
                    !('type' in value) ||
                    value.type !== command
                )
                    return;

                if (command === 'take-drying-rack' && !this.rackClients.has(client)) return;

                const usesGutter = command === 'remove-gutter' || command === 'roof-rain';
                if (usesGutter && !this.gutterClients.has(client)) return;

                const usesPotatoBed =
                    command === 'potato-bed' ||
                    (command === 'dismantle-base' &&
                        'sectionId' in value &&
                        value.sectionId === 'potato-bed');
                if (usesPotatoBed && !this.potatoBedClients.has(client)) return;

                const changesRack = command === 'install-rack' || command === 'detach-rack';
                const usesDriedTomato =
                    command === 'eat-dried-tomato' || command === 'discard-dried-tomato';
                if ((changesRack || usesDriedTomato) && !this.dryingClients.has(client)) return;

                const usesYard =
                    changesRack ||
                    command === 'gather-stones' ||
                    command === 'build-hearth' ||
                    command === 'light-yard-hearth' ||
                    (command === 'dismantle-base' &&
                        'sectionId' in value &&
                        value.sectionId === 'hearth');
                if (usesYard && !this.yardClients.has(client)) return;

                const usesCache =
                    command === 'build-tower-cache' ||
                    command === 'store-in-cache' ||
                    command === 'take-from-cache';
                if (usesCache && !this.towerCacheClients.has(client)) return;

                const usesChest =
                    command === 'build-chest' ||
                    command === 'store-in-chest' ||
                    command === 'take-from-chest' ||
                    (command === 'dismantle-base' &&
                        'sectionId' in value &&
                        value.sectionId === 'chest');
                if (usesChest && !this.chestClients.has(client)) return;

                const needsPlanks =
                    usesCache ||
                    usesChest ||
                    usesYard ||
                    usesPotatoBed ||
                    command === 'roof-rain' ||
                    command === 'saw-firewood' ||
                    command === 'lay-foundation' ||
                    command === 'build-roof' ||
                    command === 'build-bed' ||
                    command === 'build-wall' ||
                    command === 'repair-fence' ||
                    command === 'dismantle-base' ||
                    command === 'discard-plank' ||
                    command === 'build-gate' ||
                    command === 'open-gate' ||
                    command === 'close-gate';
                if (needsPlanks && !this.plankClients.has(client)) return;

                this.pickup.receiveSupplyUse(client.sessionId, value);
            });
        }
        for (const type of [
            'rest-at-bench',
            'cancel-rest',
            'sleep',
            'cancel-treatment',
            'cancel-cooking',
            'cancel-chopping',
            'cancel-repair',
        ]) {
            this.onMessage<unknown>(type, (client, value) => {
                if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
                if (
                    !isRestCommand(value) ||
                    value.type !== type ||
                    !isCurrentLifeCommand(value, lifeRevision)
                )
                    return;

                if (value.type === 'rest-at-bench') this.rest.request(client.sessionId);
                else if (value.type === 'sleep')
                    this.rest.request(client.sessionId, value.sequence, value.base);
                else if (value.type === 'cancel-cooking') this.cooking.cancel();
                else if (value.type === 'cancel-chopping') this.chopping.cancel();
                else if (value.type === 'cancel-repair') this.repair.cancel(client.sessionId);
                else if (value.type === 'cancel-treatment') this.treatment.cancel(client.sessionId);
                else {
                    this.rest.loseControl(client.sessionId, this.worldTimeMs);
                    this.chopping.cancel(client.sessionId);
                    this.cooking.cancel(client.sessionId);
                    this.treatment.cancel(client.sessionId);
                    this.repair.cancel(client.sessionId);
                }
            });
        }
        this.onMessage<unknown>('movement-input', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                movement.receive(client.sessionId, value);
        });
        this.onMessage<unknown>('movement-target', (client, value) => {
            if (isCurrentLifeCommand(value, lifeRevision))
                movement.receive(client.sessionId, value);
        });
        this.onMessage<unknown>('respawn-player', (client, value) => {
            if (options.soloStore === undefined || client.auth !== soloPlayerId) return;
            if (isRespawnCommand(value) && value.lifeRevision === lifeRevision)
                pendingRespawn = value.lifeRevision;
        });
        this.setTimestep(() => {
            if (this.isStopping || this.pendingStep !== null) {
                return;
            }

            const previousWorldTimeMs = this.worldTimeMs;
            this.worldTimeMs = stepWorldClock(this.worldTimeMs, movementStepSeconds);
            const nowMs = now();
            const workshopInput = this.workshopInput;
            this.workshopInput = null;
            const expectedLife = pendingRespawn;
            pendingRespawn = null;
            const storeForRespawn = options.soloStore;
            if (
                expectedLife !== null &&
                expectedLife === lifeRevision &&
                this.combat.health(soloPlayerId) === 0 &&
                storeForRespawn !== undefined
            ) {
                const position = findRespawnPosition({
                    obstacles: loadWorldChunks({
                        positions: [{ xMeters: 0, yMeters: 0 }],
                        previousChunks: [],
                    }).flatMap(chunk => chunk.obstacles),
                    occupied: this.clients.flatMap(client =>
                        movement
                            .snapshot(client.sessionId)
                            .otherPlayers.map(player => player.position),
                    ),
                    zombies: this.zombie.spawnBlockers(),
                });
                if (position !== null) {
                    const finishRespawn = (): void => {
                        this.pendingStep = null;
                        try {
                            savedCombat = storeForRespawn.saveRespawn(
                                expectedLife,
                                position,
                                this.worldTimeMs,
                            );
                            this.needs = initialPlayerNeeds;
                            this.rest.reset();
                            for (const client of this.clients) {
                                this.chopping.cancel(client.sessionId);
                                this.cooking.cancel(client.sessionId);
                                this.treatment.cancel(client.sessionId);
                                this.repair.cancel(client.sessionId);
                            }
                            lifeRevision = savedCombat.lifeRevision ?? 0;
                            movement.respawnPlayer(soloPlayerId, position);
                            this.combat.respawnPlayer(soloPlayerId);
                            this.melee.respawnPlayer(soloPlayerId);
                            this.firearm.clearPlayer(soloPlayerId);
                            this.reload.clearPlayer(soloPlayerId);
                            for (const client of this.clients) {
                                this.pickup.leave(client.sessionId);
                                this.melee.leave(client.sessionId);
                                this.firearm.leave(client.sessionId);
                                this.reload.leave(client.sessionId);
                            }
                        } catch (error) {
                            this.isStopping = true;
                            clearInterval(this.saveTimer);
                            options.onSaveError(error);
                        }
                    };
                    this.deferStep(finishRespawn);
                    return;
                }
            }

            const isSoloPresent =
                movement.isPlayerConnected(soloPlayerId) ||
                (this.offlineVulnerabilityTicks > 0 &&
                    movement.disconnectedSoloSnapshot() !== null);
            const isLivingSolo =
                options.soloStore !== undefined &&
                isSoloPresent &&
                this.combat.health(soloPlayerId) > 0;
            const beforeStep = isLivingSolo ? movement.soloPosition() : undefined;
            if (beforeStep !== undefined) {
                const elapsedWorldMs = this.worldTimeMs - previousWorldTimeMs;
                this.combat.advanceInfection(soloPlayerId, elapsedWorldMs);
                const wetnessMs = advanceWetness({
                    wetnessMs: this.needs.wetnessMs,
                    baseWalls: this.pickup.baseWalls,
                    elapsedWorldMs,
                    position: beforeStep,
                    weather: getWorldWeather(this.worldTimeMs),
                });
                const coldMs = advanceCold({
                    coldMs: this.needs.coldMs,
                    wetnessMs,
                    elapsedWorldMs,
                    phase: getDaylightPhase(this.worldTimeMs),
                    // This interval elapsed at the pre-movement position, before new commands.
                    isByFire: isWarmedByHearth({
                        workshop,
                        walls: this.pickup.baseWalls,
                        position: beforeStep,
                        worldTimeMs: previousWorldTimeMs,
                    }),
                });
                this.needs = { ...advanceNeeds(this.needs, elapsedWorldMs), wetnessMs, coldMs };
                movement.setNeedsEffects(soloPlayerId, this.needs);
            }

            let nextWorkshop = workshop;
            const command =
                this.combat.health(soloPlayerId) > 0 ? workshopInput?.command : undefined;
            const isDoor =
                command?.action === 'install-barricade' ||
                command?.action === 'remove-barricade' ||
                command?.action === 'open-door' ||
                command?.action === 'close-door';
            if (workshop !== undefined && isDoor) {
                nextWorkshop = changeDoor({
                    workshop,
                    command,
                    player: movement.soloPosition(),
                    zombies: this.zombie.spawnBlockers(),
                });
            }
            const expiredCorpses = this.pickup.stageExpiry(nowMs);
            movement.step(
                playerId => this.combat.health(playerId),
                playerId => this.pickup.weightGrams(playerId),
                nextWorkshop,
                this.pickup.baseWalls,
            );
            const didTripAlarm =
                isAlarmTripped === false &&
                beforeStep !== undefined &&
                crossesStationAlarm({ from: beforeStep, to: movement.soloPosition() });

            if (workshop !== undefined && command !== undefined && !isDoor) {
                const result = useWindow({
                    ...approach(workshop, movement.soloPosition()),
                    command,
                });
                nextWorkshop = result.workshop;
                if (result.destination !== undefined) movement.climbWindow(result.destination);
            }

            const snapshots = new Map<string, MovementSnapshot>(
                this.clients.map(client => [
                    client.sessionId,
                    {
                        ...movement.snapshot(client.sessionId),
                        worldTimeMs: this.worldTimeMs,
                        ...(nextWorkshop === undefined ? {} : { workshop: nextWorkshop }),
                        ...(this.pickup.baseWalls === undefined
                            ? {}
                            : { baseWalls: this.pickup.baseWalls }),
                    },
                ]),
            );
            if (this.offlineVulnerabilityTicks > 0) {
                const offline = movement.disconnectedSoloSnapshot();
                if (offline !== null) snapshots.set('offline:solo', offline);
            }
            const isWaterAvailable = tapAt(this.worldTimeMs);
            const lostPower =
                previousWorldTimeMs < powerCutoffMs && this.worldTimeMs >= powerCutoffMs;
            const lostWater = isPublishedTapRunning && !isWaterAvailable;
            const didShutOff = lostWater || lostPower;
            const stockMs = stockAt(this.worldTimeMs);
            const sources = {
                ...this.cooking.snapshot(),
                lootTimers: this.lootTimers,
                baseRevision,
                isTapRunning: isWaterAvailable,
                rainStockMs: stockMs,
                workshop: nextWorkshop,
                chunks: movement.loadedChunks(),
            };
            const baseWork = this.pickup.step(
                snapshots,
                snapshot => this.combat.snapshot(snapshot).health,
                input => this.combat.useBandage(input),
                ({ snapshot, locations, itemId, kind, revision = 0 }) => {
                    if (snapshot.player.playerId !== soloPlayerId) return locations;
                    const input = {
                        needs: this.needs,
                        revision,
                        locations,
                        itemId,
                        playerId: soloPlayerId,
                    };
                    const result =
                        kind !== 'drink-water' && kind !== 'eat-ration'
                            ? useApple({ ...input, kind, worldTimeMs: this.worldTimeMs })
                            : (kind === 'drink-water' ? drinkWater : eatRation)(input);
                    this.needs = result.needs;
                    return result.locations;
                },
                sources,
            );
            nextWorkshop = sources.workshop;
            const didDrawRain = sources.rainStockMs !== stockMs;
            if (options.soloStore !== undefined) {
                for (const { player } of snapshots.values()) {
                    if (this.combat.health(player.playerId) <= 0) continue;
                    const size = worldGenerationSettings.chunkSizeMeters;
                    const chunkX = Math.floor((player.position.xMeters + size / 2) / size);
                    const chunkY = Math.floor((player.position.yMeters + size / 2) / size);
                    const id = `${String(chunkX)},${String(chunkY)}`;
                    if (this.visitedLootChunks.has(id)) continue;
                    const locations = this.pickup.stagedLocations();
                    const known = new Set(locations.map(location => location.item.itemId));
                    const loot = generateChunkLoot({
                        seed: worldGenerationSettings.initialSeed,
                        generatorVersion: worldGenerationSettings.generatorVersion,
                        chunkX,
                        chunkY,
                    }).filter(item => !known.has(item.itemId));
                    this.lootTimers.register(loot);
                    if (loot.length > 0)
                        this.pickup.stageLocations([
                            ...locations,
                            ...loot.map(item => initialLootAt(item, this.worldTimeMs)),
                        ]);
                    this.visitedLootChunks.add(id);
                }
            }
            // Pursuit and shots use the new barriers in this tick. Save the safe position with them.
            const nextWalls = this.pickup.stagedWalls();
            const previousWalls = this.pickup.baseWalls;
            let didChangeBarrier =
                (nextWalls?.sectionIds.length ?? 0) !== (previousWalls?.sectionIds.length ?? 0) ||
                nextWalls?.gate?.revision !== previousWalls?.gate?.revision;
            const zombie = this.zombie.step(
                snapshots,
                playerId => this.combat.health(playerId) > 0,
                nextWorkshop,
                nextWalls,
            );
            this.melee.step({
                ...zombie,
                snapshots,
                health: snapshot => this.combat.snapshot(snapshot).health,
                damage: (id, amount) => this.zombie.damage(id, amount),
            });
            const reloadInput = {
                snapshots,
                health: (snapshot: MovementSnapshot) => this.combat.snapshot(snapshot).health,
                locations: () => this.pickup.stagedLocations(),
            };
            this.reload.prepare(reloadInput);
            this.firearm.step({
                isReloading: playerId => this.reload.isReloading(playerId),
                snapshots,
                zombies: this.zombie.shotTargets(),
                obstacles: zombie.obstacles,
                health: snapshot => this.combat.snapshot(snapshot).health,
                hands: playerId => this.pickup.hands(playerId),
                stageItem: item => {
                    this.pickup.stageItem(item);
                },
                reserveAttack: input => this.melee.reserveAttack(input),
                damage: (id, amount) => this.zombie.damage(id, amount),
            });
            const living = zombie.zombies.filter(state => this.zombie.isAlive(state.zombieId));
            const previousHealth = this.combat.health(soloPlayerId);
            this.combat.step({ ...zombie, zombies: living, snapshots });
            this.treatment.step({
                snapshots,
                combat: this.combat,
                pickup: this.pickup,
                wasHit:
                    previousHealth - this.combat.health(soloPlayerId) >=
                    combatSettings.zombieDamage,
            });
            const pursuers = this.combat.health(soloPlayerId) > 0 ? living : [];
            if (
                fenceWindups.size > 0 ||
                pursuers.some(zombie => zombie.fenceContact !== undefined)
            ) {
                const locations = this.pickup.stagedLocations();
                const attacks = stepFenceAttacks({
                    locations,
                    zombies: pursuers,
                    windups: fenceWindups,
                });
                fenceWindups = attacks.windups;
                if (locations !== attacks.locations) {
                    this.pickup.stageLocations(attacks.locations);
                    didChangeBarrier = true;
                }
            }

            // A hit, build or repair can change the roof supports or refund on this tick.
            const didLayFoundation = nextWalls?.siteId !== previousWalls?.siteId;
            if (baseWork.length > 0 && this.combat.health(soloPlayerId) > 0) {
                const before = this.pickup.stagedLocations();
                let locations = before;
                for (const { command, player } of baseWork) {
                    if (command.type === 'repair-fence') {
                        locations = repairFence({ ...command, player, locations });
                        continue;
                    }

                    const isUnchanged =
                        !didLayFoundation && !didChangeBarrier && locations === before;
                    if (!isUnchanged) continue;

                    switch (command.type) {
                        case 'build-roof':
                            locations = buildRoof({ ...command, player, locations });
                            break;
                        case 'roof-rain':
                            locations = changeRoofRain({
                                ...command,
                                player,
                                locations,
                                worldTimeMs: this.worldTimeMs,
                            });
                            break;
                        case 'potato-bed':
                            locations = changePotatoBed({
                                ...command,
                                player,
                                locations,
                                worldTimeMs: this.worldTimeMs,
                            });
                            break;
                        case 'gather-stones':
                        case 'build-hearth':
                        case 'light-yard-hearth':
                        case 'install-rack':
                        case 'detach-rack':
                            locations = changeYardHearth({
                                ...command,
                                player,
                                locations,
                                worldTimeMs: this.worldTimeMs,
                            });
                            break;
                        case 'build-bed':
                            locations = buildBed({ ...command, player, locations });
                            break;
                        case 'build-tower-cache':
                            locations = buildTowerCache({ ...command, player, locations });
                            break;
                        case 'store-in-cache':
                        case 'take-from-cache':
                            locations = transferTowerCacheItem({ ...command, player, locations });
                            break;
                        case 'build-chest':
                            locations = buildChest({ ...command, player, locations });
                            break;
                        case 'store-in-chest':
                        case 'take-from-chest':
                            locations = transferChestItem({ ...command, player, locations });
                            break;
                        case 'dismantle-base':
                            locations = dismantleBase({
                                ...command,
                                player,
                                locations,
                                worldTimeMs: this.worldTimeMs,
                                isBedOccupied: this.rest.isBedOccupied,
                            });
                            break;
                    }
                }

                if (locations !== before) {
                    this.pickup.stageLocations(locations);
                    didChangeBarrier = true;
                    // Reinstalling the same board next tick must start a new contact interval.
                    if (fenceWindups.size > 0) {
                        const standing = new Set(
                            locations
                                .filter(row => row.type === 'gate' || row.type === 'wall')
                                .map(row => row.item.itemId),
                        );

                        fenceWindups = new Map(
                            [...fenceWindups].filter(([, hit]) => standing.has(hit.itemId)),
                        );
                    }
                }
            }

            if (didChangeBarrier && previousWalls?.roofRain) {
                const locations = this.pickup.stagedLocations();
                const updated = checkpointRoofRain({
                    previous: previousWalls,
                    locations,
                    worldTimeMs: this.worldTimeMs,
                });
                if (updated !== locations) this.pickup.stageLocations(updated);
            }

            if (nextWorkshop !== undefined && (!nextWorkshop.doorOpen || doorWindups.size > 0)) {
                const attacks = stepDoorAttacks({
                    workshop: nextWorkshop,
                    windups: doorWindups,
                    zombies: pursuers,
                    playerId: soloPlayerId,
                    player: movement.soloPosition(),
                    obstacles: zombie.obstacles,
                });
                nextWorkshop = attacks.workshop;
                doorWindups = attacks.windups;
            }
            if (nextWorkshop !== undefined) {
                const health = this.combat.health(soloPlayerId);
                const interrupted = health === 0 || health < previousHealth;
                this.chopping.step({
                    snapshots,
                    chunks: movement.loadedChunks(),
                    pickup: this.pickup,
                    timers: this.lootTimers,
                    interrupted,
                    worldTimeMs: this.worldTimeMs,
                });
                nextWorkshop = this.cooking.step({
                    snapshots,
                    chunks: movement.loadedChunks(),
                    pickup: this.pickup,
                    workshop: nextWorkshop,
                    interrupted,
                    worldTimeMs: this.worldTimeMs,
                });
            }

            const didChangeWorkshop = nextWorkshop !== workshop;
            for (const snapshot of snapshots.values()) {
                const acceptedAttack =
                    this.melee.action(snapshot) !== null || this.firearm.action(snapshot) !== null;
                if (acceptedAttack) this.combat.markAttack(snapshot.player.playerId);
            }
            const didRest =
                options.soloStore !== undefined &&
                this.rest.step({
                    walls: didChangeBarrier ? this.pickup.stagedWalls() : nextWalls,
                    baseRevision:
                        didChangeBarrier || didLayFoundation ? this.worldTimeMs : baseRevision,
                    isInCombat: this.combat.remainingCombatTicks(soloPlayerId) > 0,
                    didBreakDoor: workshop?.doorHealth !== 0 && nextWorkshop?.doorHealth === 0,
                    worldTimeMs: this.worldTimeMs,
                    fatigueMs: this.needs.fatigueMs,
                    playerFor: sessionId => {
                        const snapshot = snapshots.get(sessionId);
                        return snapshot === undefined
                            ? undefined
                            : {
                                  position: snapshot.player.position,
                                  health: this.combat.health(snapshot.player.playerId),
                              };
                    },
                });
            if (didRest) this.needs = { ...this.needs, fatigueMs: this.rest.restedFatigueMs };
            this.reload.finish({
                ...reloadInput,
                stage: locations => {
                    this.pickup.stageLocations(locations);
                },
            });

            for (const [sessionId, snapshot] of snapshots) {
                if (this.combat.health(snapshot.player.playerId) > 0) continue;

                movement.stopPlayer(snapshot.player.playerId);
                if (sessionId !== 'offline:solo')
                    snapshots.set(sessionId, movement.snapshot(sessionId));
            }

            const repaired = this.repair.step(
                snapshots,
                this.pickup,
                this.combat.health(soloPlayerId),
                savedCombat.maintenanceXp,
            );
            if (repaired) this.combat.finishRepair(soloPlayerId);

            const wasOfflineVulnerable =
                this.offlineVulnerabilityTicks > 0 && !movement.isPlayerConnected(soloPlayerId);
            const nextLogoutVulnerabilityTicks =
                wasOfflineVulnerable && this.combat.health(soloPlayerId) > 0
                    ? this.offlineVulnerabilityTicks - 1
                    : 0;
            const nextCombat: SavedCombat = {
                ...(lifeRevision === 0 ? {} : { lifeRevision }),
                health: this.combat.health(soloPlayerId),
                cooldownTicks: this.melee.remainingCooldown(soloPlayerId),
                bleedingTicks: this.combat.bleedingTicks(soloPlayerId),
                ...this.combat.injuries(soloPlayerId),
                ...(nextLogoutVulnerabilityTicks > 0
                    ? { logoutVulnerabilityTicks: nextLogoutVulnerabilityTicks }
                    : {}),
            };

            const isCombatChanged =
                nextCombat.health !== savedCombat.health ||
                nextCombat.cooldownTicks !== savedCombat.cooldownTicks ||
                nextCombat.bleedingTicks !== savedCombat.bleedingTicks ||
                nextCombat.wounds !== savedCombat.wounds ||
                nextCombat.maintenanceXp !== savedCombat.maintenanceXp ||
                nextCombat.firstAidXp !== savedCombat.firstAidXp ||
                nextCombat.infectionMs !== savedCombat.infectionMs ||
                nextCombat.logoutVulnerabilityTicks !== savedCombat.logoutVulnerabilityTicks;
            // A committed equipment change becomes active in combat on the next step.
            const meleeStates = new Map(
                [...snapshots].map(([sessionId, snapshot]) => [
                    sessionId,
                    this.melee.snapshot(snapshot),
                ]),
            );
            const store = options.soloStore;
            const isDying = savedCombat.health > 0 && nextCombat.health === 0;
            const deathPosition = isDying ? movement.soloPosition() : undefined;
            let nextCorpses = expiredCorpses ?? corpses;
            if (deathPosition !== undefined) {
                const corpse: Corpse = {
                    corpseId: randomUUID(),
                    playerId: soloPlayerId,
                    position: deathPosition,
                    diedAtMs: nowMs,
                    expiresAtMs: nowMs + corpseSettings.lifetimeMs,
                };
                this.pickup.stageDeath(corpse);
                nextCorpses = [...nextCorpses, corpse];
            }
            const replenished = this.lootTimers.replenish(
                this.pickup.stagedLocations(),
                this.worldTimeMs,
            );
            if (replenished !== null) this.pickup.stageLocations(replenished);

            this.lootTimers.stage(this.pickup.stagedLocations(), this.worldTimeMs);
            const timerSave = this.lootTimers.pendingSave();
            const worldProgress = {
                ...(didTripAlarm ? { stationAlarmTripped: true as const } : {}),
                ...(didChangeWorkshop && nextWorkshop !== undefined
                    ? { workshop: nextWorkshop }
                    : {}),
                needs: this.needs,
                worldTimeMs: this.worldTimeMs,
                ...(didDrawRain ? { rainStockMs: sources.rainStockMs } : {}),
                ...(timerSave === null ? {} : { restocks: timerSave }),
            };
            const itemSave = this.pickup.takePendingSave();
            const zombieSave = this.zombie.pendingHealthSave();
            const positionSave = this.zombie.pendingPositionSave();
            if (store === undefined) {
                corpses = nextCorpses;
                savedCombat = nextCombat;
                this.offlineVulnerabilityTicks = nextCombat.logoutVulnerabilityTicks ?? 0;
                this.pickup.setCorpses(corpses);
                this.zombie.confirmHealthSave();
                this.zombie.confirmPositionSave();
                this.lootTimers.confirmSave();
            }
            const publish = (): void => {
                // Only a committed transition creates sound. A simultaneous shot takes priority.
                if (didTripAlarm) {
                    isAlarmTripped = true;
                    this.zombie.hearStationAlarm();
                }

                if (workshop?.doorOpen === true && nextWorkshop?.doorOpen === false)
                    this.zombie.hearDoor(nextWorkshop.doorRevision);

                if (didChangeBarrier) {
                    const sections = builtOrRepairedSections({
                        previous: previousWalls,
                        current: this.pickup.baseWalls,
                    });
                    for (const section of sections) this.zombie.hearConstruction(section);
                }

                workshop = nextWorkshop;
                if (didDrawRain)
                    collector = {
                        worldTimeMs: worldProgress.worldTimeMs,
                        stockMs: sources.rainStockMs,
                    };
                publishedStockMs = sources.rainStockMs;
                isPublishedTapRunning = isWaterAvailable;
                for (const shot of this.firearm.acceptedShots()) this.zombie.hearShot(shot);
                for (const client of this.clients) {
                    const snapshot = snapshots.get(client.sessionId);
                    const meleeState = meleeStates.get(client.sessionId);

                    if (snapshot !== undefined && meleeState !== undefined) {
                        const confirmed = worldSnapshot(snapshot);
                        client.send('movement-snapshot', confirmed);
                        client.send(
                            'pickup-state',
                            pickupSnapshot(client, confirmed, didTripAlarm),
                        );
                        client.send('zombie-state', this.zombie.snapshot(snapshot));
                        client.send('health-state', {
                            ...this.combat.snapshot(snapshot),
                            lifeRevision,
                            ...(store === undefined
                                ? {}
                                : {
                                      needs: worldProgress.needs,
                                      ...this.treatment.snapshot(),
                                      rest: this.rest.snapshot(worldProgress.worldTimeMs),
                                  }),
                        });
                        client.send('melee-state', meleeState);
                        client.send('firearm-state', this.reload.snapshot(snapshot));
                        const action = this.melee.action(snapshot);

                        if (action !== null) {
                            client.send('melee-action', action);
                        }

                        const shot = this.firearm.action(snapshot);
                        if (shot !== null) client.send('shot-action', shot);

                        const playerProfile = profile.snapshot(snapshot);

                        if (playerProfile !== null) {
                            client.send('profile-state', playerProfile);
                        }
                    }
                }
                if (wasOfflineVulnerable && this.offlineVulnerabilityTicks === 0)
                    movement.hideDisconnectedSoloPlayer();
            };

            if (
                store === undefined ||
                (!didChangeWorkshop &&
                    !didTripAlarm &&
                    !didRest &&
                    !didShutOff &&
                    !didDrawRain &&
                    !isCombatChanged &&
                    itemSave === null &&
                    zombieSave === null &&
                    positionSave === null &&
                    timerSave === null)
            ) {
                publish();

                return;
            }

            // Freeze further steps until this step is durable. No IO runs in timestep.
            const finishStep = (): void => {
                this.pendingStep = null;
                try {
                    if (
                        didChangeWorkshop ||
                        didTripAlarm ||
                        didChangeBarrier ||
                        didRest ||
                        didShutOff ||
                        didDrawRain ||
                        isDying ||
                        expiredCorpses !== null ||
                        zombieSave !== null ||
                        positionSave !== null ||
                        isCombatChanged ||
                        timerSave !== null
                    )
                        store.saveCombat(
                            nextCombat,
                            itemSave ?? undefined,
                            didChangeWorkshop || didChangeBarrier || didTripAlarm
                                ? movement.soloPosition()
                                : deathPosition,
                            isDying || expiredCorpses !== null ? nextCorpses : undefined,
                            zombieSave ?? undefined,
                            positionSave ?? undefined,
                            worldProgress,
                        );
                    else if (itemSave !== null) store.saveItemLocations(itemSave, worldProgress);

                    if (itemSave !== null) {
                        this.pickup.confirmSave();
                        if (didLayFoundation || didChangeBarrier) baseRevision = this.worldTimeMs;
                    }

                    this.lootTimers.confirmSave();
                    corpses = nextCorpses;
                    this.pickup.setCorpses(corpses);
                    savedCombat = nextCombat;
                    if (zombieSave !== null) this.zombie.confirmHealthSave();
                    if (positionSave !== null) this.zombie.confirmPositionSave();
                    this.offlineVulnerabilityTicks = nextCombat.logoutVulnerabilityTicks ?? 0;
                } catch (error) {
                    this.isStopping = true;
                    clearInterval(this.saveTimer);
                    options.onSaveError(error);

                    return;
                }

                publish();
            };
            this.deferStep(finishStep);
        }, 1000 / movementSettings.ticksPerSecond);
    }

    private deferStep(finish: () => void): void {
        this.pendingStep = finish;
        setImmediate(() => {
            if (!this.isStopping && this.pendingStep === finish) finish();
        });
    }

    override onAuth(_client: Client, _options: unknown, context: AuthContext): string | false {
        return this.access?.authenticate(context.headers) ?? false;
    }

    override onJoin(client: Client, options?: unknown): void {
        const playerId: unknown = client.auth;

        if (typeof playerId !== 'string') {
            throw new Error('Player authentication is missing.');
        }

        if (playerId === this.access?.soloPlayerId && this.offlineVulnerabilityTicks > 0) {
            this.pendingStep?.();
            if (this.isStopping || this.save?.(0) === false)
                throw new Error('Failed to save the returning player.');
            this.offlineVulnerabilityTicks = 0;
        }
        if (typeof options === 'object' && options !== null) {
            if ('tomatoDrying' in options && options.tomatoDrying === true)
                this.dryingClients.add(client);
            if ('dryingRack' in options && options.dryingRack === true)
                this.rackClients.add(client);
            if ('gutter' in options && options.gutter === true) this.gutterClients.add(client);
            if ('firewood' in options && options.firewood === true)
                this.firewoodClients.add(client);

            if ('potatoBed' in options && options.potatoBed === true)
                this.potatoBedClients.add(client);
            if ('yardHearth' in options && options.yardHearth === true)
                this.yardClients.add(client);
            if ('planks' in options && options.planks === true) this.plankClients.add(client);
            if ('towerCache' in options && options.towerCache === true)
                this.towerCacheClients.add(client);
            if ('chest' in options && options.chest === true) this.chestClients.add(client);
            if ('potato' in options && options.potato === true) this.potatoClients.add(client);
            if ('potatoStew' in options && options.potatoStew === true)
                this.potatoStewClients.add(client);
        }

        this.movement?.join(client.sessionId, playerId);
        this.pickup.initializePlayer(playerId);
        this.movement?.setCarriedWeight(playerId, this.pickup.weightGrams(playerId));
        if (this.save !== undefined && playerId === this.access?.soloPlayerId)
            this.movement?.setNeedsEffects(playerId, this.needs);
    }

    override onLeave(client: Client): void {
        if (this.workshopInput?.sessionId === client.sessionId) this.workshopInput = null;
        this.treatment.leave(client.sessionId);
        this.cooking.leave(client.sessionId);
        this.chopping.leave(client.sessionId);
        this.repair.leave(client.sessionId);
        this.rest.leave(client.sessionId, this.worldTimeMs);
        this.movement?.leave(client.sessionId);
        this.pickup.leave(client.sessionId);
        this.melee.leave(client.sessionId);
        this.firearm.leave(client.sessionId);
        this.reload.leave(client.sessionId);

        const playerId: unknown = client.auth;
        if (
            typeof playerId !== 'string' ||
            playerId !== this.access?.soloPlayerId ||
            this.movement?.isPlayerConnected(playerId) === true
        ) {
            return;
        }

        this.pendingStep?.();
        if (this.isStopping) return;

        const isInCombat =
            this.combat.remainingCombatTicks(playerId) > 0 ||
            this.combat.bleedingTicks(playerId) > 0;
        const logoutVulnerabilityTicks =
            isInCombat && this.combat.health(playerId) > 0
                ? combatSettings.logoutVulnerabilityTicks
                : 0;
        if (
            (logoutVulnerabilityTicks === 0
                ? this.save?.()
                : this.save?.(logoutVulnerabilityTicks)) === false
        )
            return;

        this.offlineVulnerabilityTicks = logoutVulnerabilityTicks;
        if (logoutVulnerabilityTicks === 0) this.movement?.hideDisconnectedSoloPlayer();
    }

    override onBeforeShutdown(): void {
        if (!this.isStopping) {
            this.pendingStep?.();
        }

        if (!this.isStopping) {
            this.isStopping = true;
            this.save?.();
        }

        clearInterval(this.saveTimer);
        super.onBeforeShutdown();
    }

    override onDispose(): void {
        this.isStopping = true;
        clearInterval(this.saveTimer);
    }
}
