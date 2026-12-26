import {
    type BaseSite,
    baseSites,
    type DaylightPhase,
    deadwood,
    farmstead,
    fireTower,
    foresterHouse,
    forestSpring,
    freightStation,
    garden,
    itemDisplayName,
    sawmill,
    towerCache,
    workshopHearth,
    type WorldWeather,
} from '@zombi-survive/content';
import {
    type BaseWalls,
    type Corpse,
    type GroundItem,
    isMeleeWeaponId,
    type PlayerMovementState,
    type WeaponId,
    type WorkshopState,
    type WorldPosition,
    type ZombieState,
} from '@zombi-survive/domain';
import type {
    MeleeAction,
    PickupSnapshot,
    ShotAction,
    ShotAim,
    StorageLoot,
} from '@zombi-survive/protocol';
import {
    hearthRemainingMs,
    isPositionVisible,
    nearbyWallSections,
    resolveMovement,
    shelteredFloor,
} from '@zombi-survive/simulation';
import { GameObjects, type Input, Scene } from 'phaser';

import { createBaseSiteMarker, inspectSections, nearestDeckPoint } from './base-site';
import { CharacterVisual } from './character-visual';
import { createDeadwoodMarker } from './deadwood-marker';
import { createFireTowerMarkers } from './fire-tower';
import { createSpringMarker } from './forest-spring';
import { createForesterMarkers } from './forester-house';
import { createStationMarkers } from './freight-station';
import { createHearthMarker, createStoneMarker } from './hearth-marker';
import { drawHeldWeapon, heldWeaponGrip } from './held-weapon';
import { isLootInViewport, type LootSource } from './loot-highlight';
import { MeleeAnimation } from './melee-animation';
import { meleeEffectDurationMs, MeleeFeedback } from './melee-feedback';
import { createPotatoBedMarker } from './potato-bed';
import { createPotatoMarker, type PotatoRow } from './potato-field';
import { createRoofRainMarker } from './roof-rain';
import { createSawmillMarker } from './sawmill-marker';
import { shotEffectDurationMs, ShotFeedback } from './shot-feedback';
import { createTomatoMarker } from './tomato-marker';
import { isInstalledFence, type WorldContextSource } from './world-context';
import { WorldLighting } from './world-lighting';
import { WorldTerrain } from './world-terrain';
import { WorldWeatherVisual } from './world-weather';

const pixelsPerMeter = 24;
const lootOutlineSizes = {
    ground: { left: -14, top: -10, width: 28, height: 20 },
    corpse: { left: -27, top: -12, width: 47, height: 24 },
    storage: { left: -15, top: -13, width: 30, height: 26 },
} as const;

export class BootScene extends Scene {
    private weather: WorldWeather | null = null;
    private worldTimeMs = 0;
    private weatherVisual: WorldWeatherVisual | null = null;
    private daylightPhase: DaylightPhase | null = null;
    private lighting: WorldLighting | null = null;
    private player: PlayerMovementState | null = null;
    private isAlive = false;
    private marker: GameObjects.Container | null = null;
    private character: CharacterVisual | null = null;
    private weaponReach = 0;
    private weapon: WeaponId | null = null;
    private weaponImage: GameObjects.Graphics | null = null;
    private facingAngle = 0;
    private isFlashlightOn = false;
    private readonly animation = new MeleeAnimation();
    private readonly shots = new ShotFeedback();
    private readonly shotVisuals = new Map<
        string,
        { tracer: GameObjects.Graphics; text: GameObjects.Text }
    >();
    private readonly feedback = new MeleeFeedback();
    private readonly effects = new Map<number, { text: GameObjects.Text; ring: GameObjects.Arc }>();
    private otherPlayers: readonly PlayerMovementState[] = [];
    private readonly otherMarkers = new Map<string, CharacterVisual>();
    private zombies: readonly ZombieState[] = [];
    private readonly zombieMarkers = new Map<string, CharacterVisual>();
    workshop: WorkshopState | undefined;
    private terrain: WorldTerrain | null = null;
    private tomatoMarker: ReturnType<typeof createTomatoMarker> | null = null;
    gardenCrop: PickupSnapshot['gardenCrop'];
    potatoRows: readonly PotatoRow[] = [];
    private roofRainMarker: ReturnType<typeof createRoofRainMarker> | null = null;
    private bedMarker: ReturnType<typeof createPotatoBedMarker> | null = null;
    private readonly potatoMarkers = new Map<string, ReturnType<typeof createPotatoMarker>>();
    private deadwoodMarker: ReturnType<typeof createDeadwoodMarker> | null = null;
    private sawmillMarker: ReturnType<typeof createSawmillMarker> | null = null;
    private towerMarkers: ReturnType<typeof createFireTowerMarkers> | null = null;
    private foresterMarkers: ReturnType<typeof createForesterMarkers> | null = null;
    private stationMarkers: ReturnType<typeof createStationMarkers> | null = null;
    private stationAlarm: PickupSnapshot['stationAlarm'];
    private ringCaptionUntilMs = 0;
    stationGutterId: PickupSnapshot['stationGutterId'];
    foresterRackId: PickupSnapshot['foresterRackId'];
    hasSawmill = false;
    canBuildTowerCache = false;
    foundationSiteId: PickupSnapshot['foundationSiteId'];
    baseWalls: BaseWalls | undefined;
    previewSite: BaseSite | undefined;
    previewStatus = '';
    private siteMarker: ReturnType<typeof createBaseSiteMarker> | null = null;
    private springMarker: GameObjects.Container | null = null;
    private yardMarker: ReturnType<typeof createHearthMarker> | null = null;
    private stoneMarker: ReturnType<typeof createStoneMarker> | null = null;
    private hearthMarker: ReturnType<typeof createHearthMarker> | null = null;
    deadwoodReadyAtWorldMs: number | undefined;

    private corpses: readonly Corpse[] = [];
    private storage: StorageLoot | null = null;
    private readonly corpseMarkers = new Map<string, GameObjects.Container>();
    private groundItem: GroundItem | null = null;
    private itemMarker: GameObjects.Container | null = null;
    private lootOutline: GameObjects.Graphics | null = null;
    private highlightedLoot: LootSource | null = null;
    private lootOutlineKind: LootSource['kind'] | null = null;
    private grid: GameObjects.Graphics | null = null;
    private aim: GameObjects.Graphics | null = null;
    private crosshair: GameObjects.Graphics | null = null;
    private destinationMarker: GameObjects.Graphics | null = null;
    private destination: WorldPosition | null = null;
    private visibilitySignature = '';
    onVisibilityChange: () => void = () => {};
    onFrame: () => void = () => {};
    onVisibilityFrame: () => void = () => {};
    onShoot: (aim: ShotAim) => void = () => {};
    onMove: (position: WorldPosition) => void = () => {};

    constructor() {
        super('boot');
    }

    create(): void {
        this.terrain = new WorldTerrain(this);
        this.towerMarkers = createFireTowerMarkers(this, pixelsPerMeter);
        this.stationMarkers = createStationMarkers(this, pixelsPerMeter);
        this.foresterMarkers = createForesterMarkers(this, pixelsPerMeter);
        this.siteMarker = createBaseSiteMarker(this, pixelsPerMeter);
        this.tomatoMarker = createTomatoMarker(this);
        this.tomatoMarker.root.setPosition(
            480 + garden.position.xMeters * pixelsPerMeter + 22,
            270 + garden.position.yMeters * pixelsPerMeter + 3,
        );
        this.springMarker = createSpringMarker(this).setPosition(
            480 + forestSpring.position.xMeters * pixelsPerMeter,
            270 + forestSpring.position.yMeters * pixelsPerMeter,
        );
        for (const { id, position } of farmstead.rows) {
            const marker = createPotatoMarker(this);
            marker.root.setPosition(
                480 + position.xMeters * pixelsPerMeter,
                270 + position.yMeters * pixelsPerMeter,
            );
            this.potatoMarkers.set(id, marker);
        }
        this.bedMarker = createPotatoBedMarker(this);
        this.roofRainMarker = createRoofRainMarker(this);
        this.deadwoodMarker = createDeadwoodMarker(this);
        this.deadwoodMarker.root.setPosition(
            480 + deadwood.position.xMeters * pixelsPerMeter,
            270 + deadwood.position.yMeters * pixelsPerMeter,
        );
        this.sawmillMarker = createSawmillMarker(this);
        this.sawmillMarker.root.setPosition(
            480 + sawmill.position.xMeters * pixelsPerMeter,
            270 + sawmill.position.yMeters * pixelsPerMeter,
        );
        this.hearthMarker = createHearthMarker(this, pixelsPerMeter);
        this.yardMarker = createHearthMarker(this, pixelsPerMeter);
        this.stoneMarker = createStoneMarker(this);
        this.hearthMarker.root.setPosition(
            480 + workshopHearth.position.xMeters * pixelsPerMeter,
            270 + workshopHearth.position.yMeters * pixelsPerMeter,
        );
        this.lighting = new WorldLighting(this);
        this.weatherVisual = new WorldWeatherVisual(this);
        this.lighting.setPhase(this.daylightPhase);
        this.grid = this.add.graphics();
        this.aim = this.add
            .graphics()
            .lineStyle(2, 0xe3bb70)
            .lineBetween(14, 0, 32, 0)
            .lineBetween(32, 0, 26, -5)
            .lineBetween(32, 0, 26, 5)
            .setDepth(2);
        this.crosshair = this.add
            .graphics()
            .lineStyle(1, 0xe3bb70)
            .strokeCircle(0, 0, 7)
            .lineBetween(-11, 0, -4, 0)
            .lineBetween(4, 0, 11, 0)
            .lineBetween(0, -11, 0, -4)
            .lineBetween(0, 4, 0, 11)
            .setScrollFactor(0)
            .setDepth(3);
        this.destinationMarker = this.add
            .graphics()
            .lineStyle(2, 0x88a76d)
            .strokeCircle(0, 0, 9)
            .lineBetween(-4, 0, 4, 0)
            .lineBetween(0, -4, 0, 4)
            .setDepth(1);
        const onPointerDown = (pointer: Input.Pointer): void => {
            const event = pointer.event;
            const isModified = event.altKey || event.metaKey;

            if (this.player !== null && pointer.button === 2 && !isModified) {
                const camera = this.cameras.main;
                const x = pointer.x + camera.scrollX - (this.marker?.x ?? 480);
                const y = pointer.y + camera.scrollY - (this.marker?.y ?? 270);
                this.onShoot({ x, y });
                return;
            }
            if (this.player === null || pointer.button !== 0 || isModified) {
                return;
            }

            const camera = this.cameras.main;
            this.onMove({
                xMeters: (pointer.x + camera.scrollX - 480) / pixelsPerMeter,
                yMeters: (pointer.y + camera.scrollY - 270) / pixelsPerMeter,
            });
        };
        const onContextMenu = (event: MouseEvent): void => {
            if (this.player !== null && (event.ctrlKey || this.weapon === 'pistol')) {
                event.preventDefault();
            }
        };
        const onPointerPosition = (): void => {
            // HTML UI reflow can move the canvas without a window resize.
            this.game.scale.updateBounds();
        };
        const onScaleResize = (): void => {
            const pointer = this.input.activePointer;
            const event = pointer.event;

            if (this.input.manager.isOver && event instanceof MouseEvent) {
                this.input.manager.transformPointer(pointer, event.pageX, event.pageY, false);
                if (this.player !== null && this.isAlive) this.updateAim(pointer);
            }
        };
        this.game.canvas.addEventListener('mousemove', onPointerPosition, true);
        this.game.canvas.addEventListener('mousedown', onPointerPosition, true);
        this.game.canvas.addEventListener('contextmenu', onContextMenu);
        this.input.on('pointerdown', onPointerDown);
        this.scale.on('resize', onScaleResize);
        this.itemMarker = this.add
            .container(0, 0, [
                this.add.rectangle(0, 0, 18, 12, 0xe0d6bd).setStrokeStyle(2, 0x8f846b),
                this.add
                    .text(0, -24, 'Бинт', {
                        fontFamily: 'monospace',
                        fontSize: '12px',
                        color: '#e0d6bd',
                    })
                    .setOrigin(0.5),
            ])
            .setDepth(1);
        this.lootOutline = this.add.graphics().setDepth(3).setVisible(false);
        this.game.canvas.dataset['lootHighlight'] = '';
        this.setGroundItem(this.groundItem);
        this.setCorpses(this.corpses);
        this.setZombies(this.zombies);
        this.character = new CharacterVisual({ scene: this, id: 'local-player', kind: 'player' });
        this.marker = this.character.root;
        this.weaponImage = this.add.graphics().setDepth(2);
        drawHeldWeapon(this.weaponImage, this.weapon);
        this.updateWeapon();
        this.setPlayers(this.player, this.otherPlayers);
        this.events.once('shutdown', () => {
            this.input.off('pointerdown', onPointerDown);
            this.scale.off('resize', onScaleResize);
            this.game.canvas.removeEventListener('mousemove', onPointerPosition, true);
            this.game.canvas.removeEventListener('mousedown', onPointerPosition, true);
            this.game.canvas.removeEventListener('contextmenu', onContextMenu);
            this.weatherVisual?.destroy();
            this.weatherVisual = null;
            this.lighting?.destroy();
            this.lighting = null;
            this.terrain?.destroy();
            this.terrain = null;
            this.tomatoMarker = null;
            delete this.game.canvas.dataset['tomato'];
            this.deadwoodMarker = null;
            this.sawmillMarker = null;
            this.towerMarkers = null;
            this.stationMarkers = null;
            this.foresterMarkers = null;
            delete this.game.canvas.dataset['foresterRack'];
            delete this.game.canvas.dataset['stationGutter'];
            delete this.game.canvas.dataset['stationAlarm'];
            delete this.game.canvas.dataset['towerSign'];
            delete this.game.canvas.dataset['fireTowerVisible'];
            this.siteMarker = null;
            this.previewSite = undefined;
            delete this.game.canvas.dataset['baseSite'];
            delete this.game.canvas.dataset['sawmillVisible'];
            this.springMarker = null;
            this.bedMarker = null;
            this.roofRainMarker = null;
            delete this.game.canvas.dataset['roofRain'];
            delete this.game.canvas.dataset['potatoBed'];
            this.potatoMarkers.clear();
            delete this.game.canvas.dataset['potatoRows'];
            delete this.game.canvas.dataset['springVisible'];
            this.hearthMarker = null;
            this.yardMarker = null;
            this.stoneMarker = null;
            delete this.game.canvas.dataset['yardHearth'];
            delete this.game.canvas.dataset['stonePile'];
            delete this.game.canvas.dataset['hearth'];
            delete this.game.canvas.dataset['deadwoodVisible'];
            this.grid = null;
            this.aim = null;
            this.crosshair = null;
            this.destinationMarker = null;
            this.marker = null;
            this.character = null;
            this.game.canvas.dataset['playerCharacter'] = 'null';
            this.game.canvas.dataset['zombieCharacters'] = '[]';
            this.game.canvas.dataset['visibleZombies'] = '[]';
            this.game.canvas.dataset['groundItemVisible'] = 'false';
            this.game.canvas.dataset['otherCharacters'] = '[]';
            this.feedback.clear();
            this.clearShots();
            this.clearEffects();
            this.animation.setWeapon(null);
            this.weaponImage = null;
            this.game.canvas.dataset['weaponAnimation'] = 'idle';
            this.game.canvas.dataset['weaponVisible'] = 'false';
            delete this.game.canvas.dataset['weapon'];
            this.itemMarker = null;
            this.lootOutline = null;
            this.lootOutlineKind = null;
            this.highlightedLoot = null;
            this.game.canvas.dataset['lootHighlight'] = '';
            this.otherMarkers.clear();
            this.zombieMarkers.clear();
            this.corpseMarkers.clear();
        });
        this.game.canvas.dataset['sceneReady'] = 'true';
        this.game.canvas.setAttribute('aria-label', 'Игровое поле ZombiSurvive');
    }

    setWeather(weather: WorldWeather | null, worldTimeMs: number): void {
        this.weather = weather;
        this.worldTimeMs = worldTimeMs;
    }

    setDaylightPhase(phase: DaylightPhase | null): void {
        if (phase === this.daylightPhase) return;

        this.daylightPhase = phase;
        this.lighting?.setPhase(phase);
    }

    setFlashlight(isEnabled: boolean): void {
        this.isFlashlightOn = isEnabled;
    }

    canSee(position: WorldPosition, { requiresFlashlight = false } = {}): boolean {
        return isPositionVisible({
            observer: this.player?.position ?? null,
            target: position,
            phase: this.daylightPhase,
            weather: this.weather,
            requiresFlashlight,
            obstacles: this.terrain?.obstacles ?? [],
            ...(this.isFlashlightOn && this.isAlive
                ? { flashlight: { angleRadians: this.facingAngle } }
                : {}),
        });
    }

    canReachLoot(from: WorldPosition, to: WorldPosition): boolean {
        if (this.terrain === null) return false;

        const reached = resolveMovement(from, to, this.terrain.obstacles);

        return Math.hypot(reached.xMeters - to.xMeters, reached.yMeters - to.yMeters) < 1e-8;
    }

    setStorage(storage: StorageLoot | null): void {
        this.storage = storage;
    }

    getContextScreenPoint(
        position: WorldPosition,
        kind: WorldContextSource['kind'],
    ): { x: number; y: number; pointerDistance: number } | null {
        const isDoor = kind === 'open-door' || kind === 'close-door';
        const isWindow = kind === 'open-window' || kind === 'close-window';
        const needsSight = !isDoor && !isWindow && !isInstalledFence(kind);
        if (this.terrain === null || (needsSight && !this.canSee(position))) return null;

        const camera = this.cameras.main;
        const target = {
            x: 480 + position.xMeters * pixelsPerMeter,
            y: 270 + position.yMeters * pixelsPerMeter,
        };
        if (!isLootInViewport(target, camera)) return null;

        const x = target.x - camera.scrollX;
        const y = target.y - camera.scrollY;
        const pointer = this.input.activePointer;
        const bounds =
            kind === 'ground' || kind === 'corpse' || kind === 'storage'
                ? lootOutlineSizes[kind]
                : { left: -18, top: -10, width: 36, height: 20 };
        const dx = pointer.x - x;
        const dy = pointer.y - y;
        const isUnderPointer =
            this.input.manager.isOver &&
            dx >= bounds.left &&
            dx <= bounds.left + bounds.width &&
            dy >= bounds.top &&
            dy <= bounds.top + bounds.height;
        const canvas = this.game.canvas.getBoundingClientRect();

        return {
            x: canvas.left + (x * canvas.width) / camera.width,
            y: canvas.top + (y * canvas.height) / camera.height,
            pointerDistance: isUnderPointer ? Math.hypot(dx, dy) : Infinity,
        };
    }

    setLootHighlight(source: LootSource | null): void {
        this.highlightedLoot = source;
    }

    private updateLootHighlight({
        corpseIds,
        isGroundVisible,
        isStorageVisible,
    }: {
        readonly corpseIds: ReadonlySet<string>;
        readonly isGroundVisible: boolean;
        readonly isStorageVisible: boolean;
    }): void {
        const outline = this.lootOutline;
        if (outline === null) return;

        const source = this.highlightedLoot;
        let target: { x: number; y: number } | null = null;
        if (source?.kind === 'ground' && isGroundVisible && this.groundItem?.itemId === source.id) {
            target = this.itemMarker;
        } else if (source?.kind === 'corpse' && corpseIds.has(source.id)) {
            target = this.corpseMarkers.get(source.id) ?? null;
        } else if (
            source?.kind === 'storage' &&
            isStorageVisible &&
            this.storage?.storageId === source.id
        ) {
            target = {
                x: 480 + this.storage.position.xMeters * pixelsPerMeter,
                y: 270 + this.storage.position.yMeters * pixelsPerMeter,
            };
        }

        let label = '';
        if (source !== null && target !== null && isLootInViewport(target, this.cameras.main)) {
            const { kind, id } = source;
            if (this.lootOutlineKind !== kind) {
                const size = lootOutlineSizes[kind];
                outline
                    .clear()
                    .lineStyle(2, 0xcde499)
                    .strokeRoundedRect(size.left, size.top, size.width, size.height, 3);
                this.lootOutlineKind = kind;
            }

            outline.setPosition(target.x, target.y);
            label = `${kind}:${id}`;
        }

        outline.setVisible(label !== '');
        const canvas = this.game.canvas;
        if (canvas.dataset['lootHighlight'] !== label) canvas.dataset['lootHighlight'] = label;
    }

    private updateHearth(): void {
        const { hearthMarker, yardMarker, stoneMarker, player } = this;
        if (hearthMarker === null || yardMarker === null || stoneMarker === null) return;

        const { dataset } = this.game.canvas;
        const showFire = (marker: typeof hearthMarker, position: WorldPosition, isLit: boolean) => {
            const isNorth = player !== null && player.position.yMeters <= position.yMeters;
            marker.label.setY(isNorth ? 27 : -35);
            marker.glow.setVisible(isLit);
            marker.flame.setVisible(isLit);
            marker.flame.scaleY = Math.floor(this.worldTimeMs / 12_000) % 2 === 0 ? 1 : 0.86;

            return isLit ? 'burning' : 'out';
        };
        const isVisible = this.workshop !== undefined && this.canSee(workshopHearth.position);
        hearthMarker.root.setVisible(isVisible);
        const state = isVisible
            ? showFire(
                  hearthMarker,
                  workshopHearth.position,
                  hearthRemainingMs(this.workshop, this.worldTimeMs) > 0,
              )
            : 'hidden';
        if (dataset['hearth'] !== state) dataset['hearth'] = state;

        const yard = this.baseWalls?.yard;
        const site = baseSites.find(candidate => candidate.id === this.baseWalls?.siteId);
        const canShowYard =
            this.isAlive &&
            site !== undefined &&
            site.id === this.foundationSiteId &&
            yard !== undefined;
        const isPileVisible =
            canShowYard && yard.stones === 'pile' && this.canSee(site.stonePile.position);
        stoneMarker.root.setVisible(isPileVisible);
        if (isPileVisible && player !== null) {
            const { xMeters, yMeters } = site.stonePile.position;
            stoneMarker.root.setPosition(
                480 + xMeters * pixelsPerMeter,
                270 + yMeters * pixelsPerMeter,
            );
            stoneMarker.label.setY(player.position.yMeters <= yMeters ? 27 : -27);
        }

        const pileState = isPileVisible ? 'visible' : 'hidden';
        if (dataset['stonePile'] !== pileState) dataset['stonePile'] = pileState;

        const isYardVisible = canShowYard && this.canSee(site.yardHearth.position);
        yardMarker.root.setVisible(isYardVisible);
        let yardState = 'hidden';
        if (isYardVisible) {
            const { position } = site.yardHearth;
            const isSlot = yard.hearthUntilWorldMs === null;
            const isLit = hearthRemainingMs(yard, this.worldTimeMs) > 0;
            yardMarker.root.setPosition(
                480 + position.xMeters * pixelsPerMeter,
                270 + position.yMeters * pixelsPerMeter,
            );
            yardMarker.slot.setVisible(isSlot);
            yardMarker.stones.setVisible(!isSlot);
            const hasRack = typeof yard.rackId === 'string';
            const name = hasRack ? 'Очаг с решёткой' : site.yardHearth.name;
            yardMarker.rack.setVisible(hasRack);
            yardMarker.label.setText(isSlot ? 'Место очага' : name);
            const state = showFire(yardMarker, position, isLit);
            yardState = isSlot ? 'slot' : state;
        }

        if (dataset['yardHearth'] !== yardState) dataset['yardHearth'] = yardState;
    }

    private updateRoofRain(): void {
        const { baseWalls, roofRainMarker } = this;
        if (roofRainMarker === null) return;

        const site = baseSites.find(candidate => candidate.id === baseWalls?.siteId);
        const isActive = this.isAlive && site !== undefined && site.id === this.foundationSiteId;
        const isVisible =
            isActive && baseWalls?.roofRain !== undefined && this.canSee(site.roofRain.position);
        roofRainMarker.root.setVisible(isVisible);
        let state = 'hidden';
        if (isVisible) {
            const { xMeters, yMeters } = site.roofRain.position;
            roofRainMarker.root.setPosition(
                480 + xMeters * pixelsPerMeter,
                270 + yMeters * pixelsPerMeter,
            );
            state = roofRainMarker.update(baseWalls, this.worldTimeMs);
        }

        const { dataset } = this.game.canvas;
        if (dataset['roofRain'] !== state) dataset['roofRain'] = state;
    }

    private updatePotatoBed(): void {
        const { baseWalls, bedMarker, player } = this;
        if (bedMarker === null) return;

        const site = baseSites.find(candidate => candidate.id === baseWalls?.siteId);
        const bed = baseWalls?.potatoBed;
        const isActive = this.isAlive && site !== undefined && site.id === this.foundationSiteId;
        const isVisible = isActive && bed !== undefined && this.canSee(site.potatoBed.position);
        bedMarker.root.setVisible(isVisible);
        let state = 'hidden';
        if (isVisible && player !== null) {
            const { xMeters, yMeters } = site.potatoBed.position;
            bedMarker.root.setPosition(
                480 + xMeters * pixelsPerMeter,
                270 + yMeters * pixelsPerMeter,
            );
            state = bedMarker.update(bed, this.worldTimeMs, player.position.yMeters <= yMeters);
        }

        const { dataset } = this.game.canvas;
        if (dataset['potatoBed'] !== state) dataset['potatoBed'] = state;
    }

    private updatePotatoRows(): void {
        const visible: string[] = [];
        for (const [id, marker] of this.potatoMarkers) {
            const row = this.potatoRows.find(candidate => candidate.id === id);
            const isVisible = row !== undefined && this.canSee(row.position);
            marker.root.setVisible(isVisible);
            if (!isVisible || this.player === null) continue;

            const isRipe = this.worldTimeMs >= row.readyAtWorldMs;
            marker.crop.setVisible(isRipe);
            marker.label.setText(isRipe ? 'Картофель · созрел' : 'Картофель · растёт');
            marker.label.setY(this.player.position.yMeters <= row.position.yMeters ? 32 : -32);
            visible.push(`${id}:${isRipe ? 'ripe' : 'growing'}`);
        }

        this.game.canvas.dataset['potatoRows'] = visible.join(' ');
    }

    private updateBaseSite(visibleOccupants: readonly WorldPosition[] | undefined): void {
        if (this.siteMarker === null) return;

        const isAvailable = this.isAlive && this.hasSawmill;
        const site = isAvailable
            ? (this.previewSite ??
              baseSites.find(candidate => {
                  if (this.canSee(candidate.position)) return true;
                  if (candidate.id !== this.foundationSiteId) return false;

                  // A completed wall hides its own centre. Its near face is still visible.
                  if (
                      this.player !== null &&
                      this.canSee(nearestDeckPoint(candidate, this.player.position))
                  )
                      return true;

                  return candidate.sections.some(section => this.canSee(section.position));
              }))
            : undefined;
        const { dataset } = this.game.canvas;
        this.previewStatus = '';
        dataset['baseRoof'] = '';
        dataset['baseBed'] = '';
        dataset['baseChest'] = '';
        if (site === undefined || this.player === null) {
            dataset['baseSite'] = '';
            this.siteMarker.hide();

            return;
        }

        if (site.id === this.foundationSiteId) {
            dataset['baseSite'] = `${site.id}:foundation`;
            const player = this.player.position;
            const walls = this.baseWalls?.siteId === site.id ? this.baseWalls : undefined;
            const chest = walls?.chest;
            const chestSlots = site.chestSlots.filter(slot => {
                const isSelected = chest === null || chest?.slot === slot.side;

                return isSelected && this.canSee(slot.position);
            });
            if (chest && chestSlots.length > 0) dataset['baseChest'] = chest.slot;

            let roof: 'dry' | 'breached' | undefined;
            if (walls?.hasRoof === true) {
                roof = shelteredFloor(walls) === undefined ? 'breached' : 'dry';
                dataset['baseRoof'] = roof;
            }

            let bed: 'built' | 'slot' | undefined;
            if (walls?.hasBed !== undefined && this.canSee(site.bedPosition)) {
                if (walls.hasBed) bed = 'built';
                else if (roof !== undefined) bed = 'slot';

                dataset['baseBed'] = bed ?? '';
            }

            const hint =
                walls === undefined
                    ? undefined
                    : nearbyWallSections(walls, player, 'inspect').find(section => {
                          // An installed part blocks the line to its own centre.
                          if (walls.health?.[section.id] !== undefined) return true;
                          if (section.isEntrance && walls.gate !== null) return true;

                          return (
                              this.canSee(section.position) &&
                              this.canReachLoot(player, section.position)
                          );
                      });
            this.siteMarker.showDeck({
                site,
                bed,
                chestSlots,
                hasChest: Boolean(chest),
                roof,
                player,
                isEntranceVisible: this.canSee(site.position),
                sectionIds: walls?.sectionIds ?? [],
                health: walls?.health,
                isGateOpen: walls?.gate?.isOpen,
                hint,
            });

            return;
        }

        if (visibleOccupants === undefined) {
            dataset['baseSite'] = `${site.id}:stake`;
            this.siteMarker.showStake(
                site,
                this.player.position,
                typeof this.foundationSiteId === 'string',
            );

            return;
        }

        const slots = inspectSections({
            site,
            visibleOccupants,
            canSee: position => this.canSee(position),
        });
        dataset['baseSite'] = `${site.id}:plan`;
        this.previewStatus = this.siteMarker.showPlan(site, slots);
    }

    canReadTowerMap(): boolean {
        if (this.towerMarkers === null) return false;
        if (this.daylightPhase !== 'night') return true;

        // The player can aim at the painted chart or the foot of the tower.
        return (
            this.canSee(this.towerMarkers.chartPosition, { requiresFlashlight: true }) ||
            this.canSee(fireTower.position, { requiresFlashlight: true })
        );
    }

    private updateFireTower(): void {
        if (this.towerMarkers === null) return;

        const { tower, cache, signs } = this.towerMarkers;
        const isBuilt = this.storage?.storageId === towerCache.id;
        const isVisible = (this.canBuildTowerCache || isBuilt) && this.canSee(towerCache.position);
        cache.root.setVisible(isVisible);
        if (isVisible && this.player !== null) {
            const isNorth = this.player.position.yMeters <= towerCache.position.yMeters;

            cache.box.setVisible(isBuilt);
            cache.site.setVisible(!isBuilt);
            cache.label
                .setText(isBuilt ? 'Тайник · E' : 'Собрать тайник · E')
                .setPosition(isBuilt ? 0 : 28, isNorth ? 36 : -56);
        }

        const { dataset } = this.game.canvas;
        tower.setVisible(this.canSee(fireTower.position));
        const visibility = String(tower.visible);
        if (dataset['fireTowerVisible'] !== visibility) dataset['fireTowerVisible'] = visibility;

        const isNight = this.daylightPhase === 'night';
        let arrow = '';
        for (const { position, root, lettering, arrow: direction } of signs) {
            const isVisible = this.canSee(position);
            root.setVisible(isVisible);
            if (!isVisible) continue;

            const canRead = !isNight || this.canSee(position, { requiresFlashlight: true });
            lettering.setVisible(canRead);
            if (canRead && direction !== undefined) arrow = direction;
        }

        if (dataset['towerSign'] !== arrow) dataset['towerSign'] = arrow;
    }

    setStationAlarm(state: PickupSnapshot['stationAlarm']): void {
        this.stationAlarm = state;
        if (state === undefined) this.ringCaptionUntilMs = 0;

        if (state === 'ringing' && this.stationMarkers !== null)
            this.ringCaptionUntilMs = this.time.now + 1500;
    }

    private updateStation(): void {
        if (this.stationMarkers === null) return;

        const { yardSign, tracksSign, alarm, bracket, pipe, label } = this.stationMarkers;
        const { dataset } = this.game.canvas;
        const requiresFlashlight = this.daylightPhase === 'night';
        yardSign.setVisible(this.canSee(freightStation.yardEntrance, { requiresFlashlight }));
        const isLit =
            this.stationAlarm !== undefined &&
            this.canSee(freightStation.alarm.position, { requiresFlashlight });
        const isArmed = this.stationAlarm === 'armed';
        alarm.root.setVisible(isLit);
        alarm.cord.setVisible(isArmed);
        alarm.fallen.setVisible(!isArmed);
        const alarmState = isArmed ? 'armed' : 'tripped';
        const visibleAlarm = isLit ? alarmState : '';
        if (dataset['stationAlarm'] !== visibleAlarm) dataset['stationAlarm'] = visibleAlarm;

        const isRinging = this.time.now < this.ringCaptionUntilMs;
        const canRead = this.canSee(freightStation.tracksEntrance, { requiresFlashlight });
        tracksSign.setVisible(canRead || isLit || isRinging);
        if (isRinging) {
            tracksSign.setText('Звон банок!');
        } else if (isLit) {
            tracksSign.setText(isArmed ? 'Растяжка · обход со двора' : 'Банки сорваны');
        } else if (canRead) {
            tracksSign.setText('Вход с путей');
        }

        const isVisible = this.stationGutterId !== undefined && this.canSee(freightStation.gutter);
        const isMounted = typeof this.stationGutterId === 'string';
        bracket.setVisible(isVisible);
        pipe.setVisible(isMounted);
        label.setVisible(isVisible);
        if (isVisible && this.player !== null) {
            const isNorth = this.player.position.yMeters < freightStation.gutter.yMeters;
            label.setY(bracket.y + (isNorth && !isLit ? 34 : -56));
            label.setText(isMounted ? 'Водосток · E' : 'Снято');
        }

        const state = isMounted ? 'mounted' : 'empty';
        const visibleState = isVisible ? state : '';
        if (dataset['stationGutter'] !== visibleState) dataset['stationGutter'] = visibleState;
    }

    private updateForesterHouse(): void {
        if (this.foresterMarkers === null) return;

        const { clearing, canopy, hooks, grate, label } = this.foresterMarkers;
        const isNearby = this.foresterRackId !== undefined;
        const requiresFlashlight = this.daylightPhase === 'night';
        clearing.setVisible(
            isNearby && this.canSee(foresterHouse.clearing, { requiresFlashlight }),
        );
        canopy.setVisible(isNearby && this.canSee(foresterHouse.woodpile, { requiresFlashlight }));

        const isVisible = isNearby && this.canSee(foresterHouse.rack);
        const isAvailable = typeof this.foresterRackId === 'string';
        hooks.setVisible(isVisible);
        grate.setVisible(isAvailable);
        label.setVisible(isVisible);
        if (isVisible) label.setText(isAvailable ? 'Решётка · E' : 'Пустые крюки');

        const { dataset } = this.game.canvas;
        const state = isAvailable ? 'available' : 'empty';
        const visibleState = isVisible ? state : '';
        if (dataset['foresterRack'] !== visibleState) dataset['foresterRack'] = visibleState;
    }

    private updateVisibility(): void {
        this.updateFireTower();
        this.updateStation();
        this.updateForesterHouse();
        this.updateHearth();
        this.updatePotatoRows();
        this.updatePotatoBed();
        this.updateRoofRain();
        const isInspecting = this.previewSite !== undefined;
        const occupants = isInspecting && this.player !== null ? [this.player.position] : undefined;
        const visibleZombies: string[] = [];
        for (const [id, marker] of this.zombieMarkers) {
            const position = {
                xMeters: (marker.root.x - 480) / pixelsPerMeter,
                yMeters: (marker.root.y - 270) / pixelsPerMeter,
            };
            const isVisible = this.canSee(position);
            marker.root.setVisible(isVisible);
            if (isVisible) {
                visibleZombies.push(id);
                occupants?.push(position);
            }
        }
        for (const marker of this.otherMarkers.values())
            marker.root.setVisible(
                this.canSee({
                    xMeters: (marker.root.x - 480) / pixelsPerMeter,
                    yMeters: (marker.root.y - 270) / pixelsPerMeter,
                }),
            );
        const visibleCorpses = this.corpses.filter(corpse => this.canSee(corpse.position));
        const corpseIds = new Set(visibleCorpses.map(corpse => corpse.corpseId));
        for (const [id, marker] of this.corpseMarkers) marker.setVisible(corpseIds.has(id));
        const isGroundVisible = this.groundItem !== null && this.canSee(this.groundItem.position);
        this.itemMarker?.setVisible(isGroundVisible);
        if (occupants !== undefined) {
            for (const corpse of visibleCorpses) occupants.push(corpse.position);
            if (isGroundVisible && this.groundItem !== null)
                occupants.push(this.groundItem.position);
        }

        this.updateBaseSite(occupants);
        const canvas = this.game.canvas;
        const crop = this.gardenCrop;
        const isBushVisible = crop !== undefined && this.canSee(garden.position);
        this.tomatoMarker?.root.setVisible(isBushVisible);
        this.tomatoMarker?.wetSoil.setVisible(crop?.status === 'wet');
        this.tomatoMarker?.fruit.setVisible(crop?.status === 'ready');
        canvas.dataset['tomato'] = isBushVisible ? crop.status : '';

        const isPileVisible =
            this.deadwoodReadyAtWorldMs !== undefined && this.canSee(deadwood.position);
        this.deadwoodMarker?.root.setVisible(isPileVisible);
        this.deadwoodMarker?.sign.setVisible(this.hasSawmill);
        if (isPileVisible && this.player !== null) {
            const isNorth = this.player.position.yMeters <= deadwood.position.yMeters;

            this.deadwoodMarker?.label.setY(isNorth ? 27 : -35);
        }
        this.deadwoodMarker?.branches.setVisible(
            this.worldTimeMs >= (this.deadwoodReadyAtWorldMs ?? Infinity),
        );
        canvas.dataset['deadwoodVisible'] = String(isPileVisible);
        const isSawmillVisible = this.hasSawmill && this.canSee(sawmill.position);
        this.sawmillMarker?.root.setVisible(isSawmillVisible);
        if (isSawmillVisible && this.player !== null) {
            const isNorth = this.player.position.yMeters <= sawmill.position.yMeters;

            this.sawmillMarker?.label.setY(isNorth ? 46 : -42);
        }

        canvas.dataset['sawmillVisible'] = String(isSawmillVisible);
        const isSpringVisible = this.workshop !== undefined && this.canSee(forestSpring.position);
        this.springMarker?.setVisible(isSpringVisible);
        canvas.dataset['springVisible'] = String(isSpringVisible);
        canvas.dataset['visibleZombies'] = JSON.stringify(visibleZombies);
        canvas.dataset['groundItemVisible'] = String(isGroundVisible);
        const isStorageVisible = this.storage !== null && this.canSee(this.storage.position);
        const signature = JSON.stringify([
            this.previewStatus,
            isGroundVisible,
            isStorageVisible,
            isPileVisible,
            isSawmillVisible,
            isSpringVisible,
            ...corpseIds,
        ]);
        if (signature !== this.visibilitySignature) {
            this.visibilitySignature = signature;
            this.onVisibilityChange();
        }

        this.onVisibilityFrame();
        this.updateLootHighlight({ corpseIds, isGroundVisible, isStorageVisible });
    }

    setZombies(zombies: readonly ZombieState[]): void {
        this.zombies = zombies;

        if (this.terrain === null) {
            return;
        }

        const ids = new Set(zombies.map(zombie => zombie.zombieId));

        for (const [id, marker] of this.zombieMarkers) {
            if (!ids.has(id)) {
                marker.destroy();
                this.zombieMarkers.delete(id);
            }
        }

        for (const zombie of zombies) {
            const marker =
                this.zombieMarkers.get(zombie.zombieId) ??
                new CharacterVisual({
                    scene: this,
                    id: zombie.zombieId,
                    kind: 'zombie',
                });
            marker.setTarget({
                position: zombie.position,
                isPursuing: zombie.targetPlayerId !== null,
            });
            this.zombieMarkers.set(zombie.zombieId, marker);
        }

        this.game.canvas.dataset['zombies'] = JSON.stringify(zombies);
    }

    setCorpses(corpses: readonly Corpse[]): void {
        this.corpses = corpses;
        if (this.terrain === null) return;
        const ids = new Set(corpses.map(corpse => corpse.corpseId));
        for (const [id, marker] of this.corpseMarkers) {
            if (!ids.has(id)) {
                marker.destroy();
                this.corpseMarkers.delete(id);
            }
        }
        for (const corpse of corpses) {
            const marker =
                this.corpseMarkers.get(corpse.corpseId) ??
                this.add
                    .container(0, 0, [
                        this.add.rectangle(0, 0, 30, 14, 0x684a42),
                        this.add.rectangle(-18, 0, 10, 10, 0xab9479),
                        this.add
                            .text(0, -25, 'Тело', {
                                fontFamily: 'monospace',
                                fontSize: '12px',
                                color: '#c5a691',
                            })
                            .setOrigin(0.5),
                    ])
                    .setDepth(1);
            marker.setPosition(
                480 + corpse.position.xMeters * pixelsPerMeter,
                270 + corpse.position.yMeters * pixelsPerMeter,
            );
            this.corpseMarkers.set(corpse.corpseId, marker);
        }
        this.game.canvas.dataset['corpses'] = JSON.stringify(corpses);
    }

    setGroundItem(item: GroundItem | null): void {
        this.groundItem = item;
        this.itemMarker?.setVisible(item !== null);

        if (item !== null) {
            const label = this.itemMarker?.list[1];
            if (label instanceof GameObjects.Text) label.setText(itemDisplayName(item));
            this.itemMarker?.setPosition(
                480 + item.position.xMeters * pixelsPerMeter,
                270 + item.position.yMeters * pixelsPerMeter,
            );
        }
    }

    setWeapon(weapon: WeaponId | null): void {
        const isChanged = this.weapon !== weapon;
        this.weapon = weapon;
        this.animation.setWeapon(isMeleeWeaponId(weapon) ? weapon : null);

        if (this.weaponImage !== null && isChanged) {
            drawHeldWeapon(this.weaponImage, weapon);
        }

        this.updateWeapon();
    }

    playAttack(action: MeleeAction): void {
        this.feedback.accept(action);

        if (this.animation.accept(action)) {
            this.updateWeapon();
        }
    }

    aimDirection(): ShotAim {
        return { x: Math.cos(this.facingAngle), y: Math.sin(this.facingAngle) };
    }

    playShot(action: ShotAction): void {
        if (this.player !== null) this.shots.accept(action);
    }

    private clearShots(): void {
        this.shots.clear();
        for (const visual of this.shotVisuals.values()) {
            visual.tracer.destroy();
            visual.text.destroy();
        }
        this.shotVisuals.clear();
        this.game.canvas.dataset['shotEffects'] = '[]';
    }

    private updateShots(deltaMs: number): void {
        this.shots.advance(deltaMs);
        const retained = new Set(this.shots.effects.map(effect => effect.key));
        for (const [key, visual] of this.shotVisuals) {
            if (!retained.has(key)) {
                visual.tracer.destroy();
                visual.text.destroy();
                this.shotVisuals.delete(key);
            }
        }
        for (const effect of this.shots.effects) {
            const { origin, impact } = effect.action;
            const x = 480 + impact.position.xMeters * pixelsPerMeter;
            const y = 270 + impact.position.yMeters * pixelsPerMeter;
            let visual = this.shotVisuals.get(effect.key);
            if (visual === undefined) {
                const label =
                    impact.outcome === 'miss'
                        ? 'Промах'
                        : `−${String(impact.damage)}${impact.outcome === 'kill' ? ' · Убит' : ''}`;
                visual = {
                    tracer: this.add
                        .graphics()
                        .setDepth(5)
                        .lineStyle(2, 0xffe2a0)
                        .lineBetween(
                            480 + origin.xMeters * pixelsPerMeter,
                            270 + origin.yMeters * pixelsPerMeter,
                            x,
                            y,
                        )
                        .fillStyle(0xffd16b)
                        .fillCircle(
                            480 + origin.xMeters * pixelsPerMeter,
                            270 + origin.yMeters * pixelsPerMeter,
                            9,
                        ),
                    text: this.add
                        .text(x, y - 25, label, {
                            fontFamily: 'monospace',
                            fontSize: '14px',
                            color: '#ffe2a0',
                            backgroundColor: '#111a14',
                        })
                        .setOrigin(0.5)
                        .setDepth(5),
                };
                this.shotVisuals.set(effect.key, visual);
            }
            visual.tracer.setAlpha(Math.max(0, 1 - effect.ageMs / 180));
            visual.text.setAlpha(1 - effect.ageMs / shotEffectDurationMs);
            visual.text.setVisible(this.canSee(impact.position));
            visual.tracer.setVisible(this.canSee(impact.position));
        }
        this.game.canvas.dataset['shotEffects'] = JSON.stringify(this.shots.effects);
    }

    private clearEffects(): void {
        for (const effect of this.effects.values()) {
            effect.text.destroy();
            effect.ring.destroy();
        }

        this.effects.clear();
        this.game.canvas.dataset['meleeEffects'] = '[]';
    }

    private updateFeedback(deltaMs: number): void {
        this.feedback.advance({
            deltaMs,
            isLoaded: position => this.terrain?.contains(position) ?? false,
        });
        const retained = new Set(this.feedback.effects.map(effect => effect.tick));

        for (const [tick, effect] of this.effects) {
            if (!retained.has(tick)) {
                effect.text.destroy();
                effect.ring.destroy();
                this.effects.delete(tick);
            }
        }

        for (const marker of this.zombieMarkers.values()) {
            marker.root.setAlpha(1);
        }

        for (const effect of this.feedback.effects) {
            const { impact } = effect;
            const x = 480 + impact.position.xMeters * pixelsPerMeter;
            const y = 270 + impact.position.yMeters * pixelsPerMeter;
            let visuals = this.effects.get(effect.tick);

            if (visuals === undefined) {
                const colors = { miss: 0xadb9a5, hit: 0xe7a07b, kill: 0xf3d16b };
                const color = colors[impact.outcome];
                const suffix = impact.outcome === 'kill' ? ' · Убит' : '';
                const label =
                    impact.outcome === 'miss' ? 'Промах' : `−${String(impact.damage)}${suffix}`;
                visuals = {
                    text: this.add
                        .text(x, y - 25, label, {
                            fontFamily: 'monospace',
                            fontSize: '14px',
                            color: '#ffffff',
                            backgroundColor: '#111a14',
                        })
                        .setOrigin(0.5)
                        .setDepth(5),
                    ring: this.add
                        .circle(x, y, 15, color, 0.2)
                        .setStrokeStyle(2, color)
                        .setDepth(4),
                };
                this.effects.set(effect.tick, visuals);
            }

            visuals.text.setVisible(this.canSee(impact.position));
            visuals.ring.setVisible(this.canSee(impact.position));
            const progress = effect.ageMs / meleeEffectDurationMs;
            visuals.text.setPosition(x, y - 25 - progress * 20).setAlpha(1 - progress);
            visuals.ring.setScale(1 + progress).setAlpha(1 - progress);

            if (impact.outcome === 'hit' && effect.ageMs < 150) {
                this.zombieMarkers.get(impact.zombieId)?.root.setAlpha(0.4);
            }
        }

        this.game.canvas.dataset['meleeEffects'] = JSON.stringify(this.feedback.effects);
    }

    private updateWeapon(deltaMs = 0): void {
        const image = this.weaponImage;

        if (image === null) {
            return;
        }

        const isPlayerVisible = this.player !== null && this.marker !== null && this.isAlive;
        image.setVisible(isPlayerVisible && this.weapon !== null);

        const pose = this.animation.advance(deltaMs);
        this.weaponReach = pose.reach;

        if (this.marker !== null) {
            image
                .setPosition(
                    this.marker.x + Math.cos(this.facingAngle) * pose.reach,
                    this.marker.y + Math.sin(this.facingAngle) * pose.reach,
                )
                .setRotation(this.facingAngle + pose.rotation);
        }

        const canvas = this.game.canvas;
        canvas.dataset['weaponAnimation'] = pose.phase;
        canvas.dataset['weaponAttackTick'] = String(this.animation.tick);
        canvas.dataset['weaponVisible'] = String(image.visible);
        canvas.dataset['weapon'] = this.weapon ?? '';
        canvas.dataset['weaponX'] = String(image.x);
        canvas.dataset['weaponY'] = String(image.y);
        canvas.dataset['weaponAngle'] = String(image.rotation);
    }

    setDestination(position: WorldPosition | null): void {
        this.destination = position;
    }

    private updateAim(pointer: Input.Pointer): void {
        const marker = this.marker;

        if (marker === null) {
            return;
        }

        const camera = this.cameras.main;
        const x = pointer.x + camera.scrollX;
        const y = pointer.y + camera.scrollY;
        const angle = Math.atan2(y - marker.y, x - marker.x);
        this.facingAngle = angle;
        this.aim?.setPosition(marker.x, marker.y).setRotation(angle);
        this.crosshair?.setPosition(pointer.x, pointer.y);
        const canvas = this.game.canvas;
        canvas.dataset['aimAngle'] = String(angle);
        canvas.dataset['aimX'] = String((x - 480) / pixelsPerMeter);
        canvas.dataset['aimY'] = String((y - 270) / pixelsPerMeter);
    }

    override update(_time: number, deltaMs: number): void {
        this.onFrame();
        const camera = this.cameras.main;
        const canvas = this.game.canvas;
        const pointer = this.input.activePointer;
        const isAiming = this.player !== null && this.isAlive && this.input.manager.isOver;
        const isEmptyHands = this.weapon === null;
        this.aim?.setVisible(isAiming && isEmptyHands);
        this.crosshair?.setVisible(isAiming);
        const hasDestination = this.destination !== null && this.player !== null;
        this.destinationMarker?.setVisible(hasDestination);
        canvas.dataset['targetVisible'] = String(hasDestination);
        canvas.dataset['aimVisible'] = String(isAiming);
        canvas.dataset['cameraX'] = String(camera.scrollX);
        canvas.dataset['cameraY'] = String(camera.scrollY);

        if (this.destination !== null) {
            this.destinationMarker?.setPosition(
                480 + this.destination.xMeters * pixelsPerMeter,
                270 + this.destination.yMeters * pixelsPerMeter,
            );
            canvas.dataset['targetX'] = String(this.destination.xMeters);
            canvas.dataset['targetY'] = String(this.destination.yMeters);
        } else {
            delete canvas.dataset['targetX'];
            delete canvas.dataset['targetY'];
        }

        if (isAiming) {
            this.updateAim(pointer);
        }

        this.lighting?.draw({
            position: this.player?.position ?? null,
            angleRadians: this.facingAngle,
            isFlashlightOn: this.isFlashlightOn && this.isAlive,
            weather: this.weather,
            obstacles: this.terrain?.obstacles ?? [],
        });
        const roofs: BaseSite['floor'][] = [];
        if (this.weather === 'rain') {
            const home = shelteredFloor(this.baseWalls);
            if (home !== undefined) roofs.push(home);
            if (this.foresterRackId !== undefined)
                roofs.push(foresterHouse.floor, foresterHouse.canopy);
        }

        this.weatherVisual?.draw({
            weather: this.weather,
            worldTimeMs: this.worldTimeMs,
            roofs: roofs.map(floor => ({
                left: 480 + floor.minXMeters * pixelsPerMeter - camera.scrollX,
                top: 270 + floor.minYMeters * pixelsPerMeter - camera.scrollY,
                width: floor.widthMeters * pixelsPerMeter,
                height: floor.heightMeters * pixelsPerMeter,
            })),
        });
        this.updateWeapon(deltaMs);
        this.updateCharacters(deltaMs);
        this.updateFeedback(deltaMs);
        this.updateShots(deltaMs);

        // Only the visible grid is drawn; moving away from the origin never exhausts it.
        const grid = this.grid;

        if (grid === null) {
            return;
        }

        grid.clear().lineStyle(1, 0x293b2e, 0.4);
        const left = Math.floor((camera.scrollX - 480) / pixelsPerMeter) * pixelsPerMeter + 480;
        const top = Math.floor((camera.scrollY - 270) / pixelsPerMeter) * pixelsPerMeter + 270;

        for (let x = left; x <= camera.scrollX + camera.width; x += pixelsPerMeter) {
            grid.lineBetween(x, camera.scrollY, x, camera.scrollY + camera.height);
        }

        for (let y = top; y <= camera.scrollY + camera.height; y += pixelsPerMeter) {
            grid.lineBetween(camera.scrollX, y, camera.scrollX + camera.width, y);
        }

        grid.lineStyle(2, 0x50614a)
            .lineBetween(480, camera.scrollY, 480, camera.scrollY + camera.height)
            .lineBetween(camera.scrollX, 270, camera.scrollX + camera.width, 270);
    }

    private updateCharacters(deltaMs: number): void {
        const image = this.weaponImage;
        let weaponHand: { x: number; y: number } | undefined;

        if (image !== null && image.visible && this.marker !== null) {
            const cosine = Math.cos(image.rotation);
            const sine = Math.sin(image.rotation);
            weaponHand = {
                x: image.x - this.marker.x + cosine * heldWeaponGrip.x - sine * heldWeaponGrip.y,
                y: image.y - this.marker.y + sine * heldWeaponGrip.x + cosine * heldWeaponGrip.y,
            };
        }

        this.character?.advance({
            deltaMs,
            facingAngle: this.facingAngle,
            ...(weaponHand === undefined ? {} : { weaponHand }),
            reach: this.weaponReach,
        });
        for (const marker of this.otherMarkers.values()) marker.advance({ deltaMs });
        for (const marker of this.zombieMarkers.values()) marker.advance({ deltaMs });

        this.updateVisibility();
        const canvas = this.game.canvas;
        canvas.dataset['playerCharacter'] = JSON.stringify(
            this.player === null || !this.isAlive ? null : this.character?.snapshot(),
        );
        canvas.dataset['otherCharacters'] = JSON.stringify(
            [...this.otherMarkers.values()]
                .filter(marker => marker.root.visible)
                .map(marker => marker.snapshot()),
        );
        canvas.dataset['zombieCharacters'] = JSON.stringify(
            [...this.zombieMarkers.values()]
                .filter(marker => marker.root.visible)
                .map(marker => marker.snapshot()),
        );
    }

    setAlive(isAlive: boolean): void {
        this.isAlive = isAlive;
        if (!isAlive) this.character?.reset();
    }

    setPlayer(player: PlayerMovementState | null): void {
        this.player = player;

        if (this.marker === null) {
            return;
        }

        this.terrain?.update(player?.position ?? null, this.workshop, this.baseWalls);
        this.marker.setVisible(player !== null && this.isAlive);
        this.game.canvas.dataset['playerVisible'] = String(player !== null && this.isAlive);

        if (player === null) {
            this.character?.reset();
            this.feedback.clear();
            this.clearShots();
            this.clearEffects();
            this.facingAngle = 0;
            this.updateWeapon();
        }

        if (player !== null) {
            const x = 480 + player.position.xMeters * pixelsPerMeter;
            const y = 270 + player.position.yMeters * pixelsPerMeter;
            if (this.isAlive) {
                this.character?.setTarget({
                    position: player.position,
                    isSneaking: player.isSneaking,
                });
            } else {
                this.character?.reset();
            }
            this.cameras.main.centerOn(x, y);
            this.game.canvas.dataset['playerX'] = String(x);
            this.game.canvas.dataset['playerY'] = String(y);
        }
    }

    setPlayers(
        player: PlayerMovementState | null,
        otherPlayers: readonly PlayerMovementState[],
    ): void {
        this.otherPlayers = otherPlayers;
        this.setPlayer(player);

        if (this.marker === null) {
            return;
        }

        const ids = new Set(otherPlayers.map(other => other.playerId));

        for (const [id, marker] of this.otherMarkers) {
            if (!ids.has(id)) {
                marker.destroy();
                this.otherMarkers.delete(id);
            }
        }

        for (const other of otherPlayers) {
            const marker =
                this.otherMarkers.get(other.playerId) ??
                new CharacterVisual({
                    scene: this,
                    id: other.playerId,
                    kind: 'other',
                });
            marker.setTarget({ position: other.position, isSneaking: other.isSneaking });
            this.otherMarkers.set(other.playerId, marker);
        }

        this.game.canvas.dataset['otherPlayers'] = JSON.stringify(otherPlayers);
    }
}
