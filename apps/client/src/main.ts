import './style.css';

import {
    baseSites,
    burner,
    clubDurability,
    clubMaxDurability,
    deadwood,
    fireTower,
    foresterHouse,
    forestSpring,
    foundation,
    freightStation,
    fridge,
    garden,
    itemDefinitions,
    itemDisplayName,
    meleeWeapons,
    movementSettings,
    pistolSettings,
    rainBarrel,
    restSettings,
    sawmill,
    sleepingBag,
    storageName,
    supplyChest,
    towerCache,
    workbench,
    workshopBench,
    workshopCrate,
    workshopDoor,
    workshopHearth,
    workshopTap,
    workshopWindow,
} from '@zombi-survive/content';
import {
    type GroundItem,
    type InventoryItem,
    isMeleeWeaponId,
    isWeaponId,
    type Item,
    type PlayerLifeState,
    type PlayerMovementState,
    type WorkshopAction,
    type WorldPosition,
} from '@zombi-survive/domain';
import type {
    FillBottleCommand,
    FirearmSnapshot,
    HealthSnapshot,
    MovementSnapshot,
    PickupSnapshot,
    StorageLoot,
    TransferChestCommand,
    TransferTowerCacheCommand,
} from '@zombi-survive/protocol';
import {
    barricadeAction,
    craftBandage,
    equipmentWeightGrams,
    findInventorySpace,
    getDaylightPhase,
    getWorldWeather,
    hearthRemainingMs,
    isFoodSpoiled,
    isTowerSupply,
    isWarmedByHearth,
    nearbyWallSections,
    nearbyYardFire,
    placeInventoryItem,
    repairAmount,
    sawFirewood,
} from '@zombi-survive/simulation';
import { AUTO, Game, Scale } from 'phaser';

import {
    bedAction,
    dismantlingAction,
    fenceCondition,
    fenceRepair,
    foundationCost,
    foundationReason,
    isNearPlan,
    nearbyBaseSite,
    roofAssembly,
    sleepDuration,
    wallTitle,
} from './base-site';
import { BootScene } from './boot-scene';
import { createCharacterHud } from './character-hud';
import { createControlPanels } from './control-panels';
import { createEquipmentHud } from './equipment-hud';
import { createFullscreenControls } from './fullscreen';
import { createHealthPanel } from './health-panel';
import { createInterfaceScale } from './interface-scale';
import type { InventoryContextAction } from './inventory-context-menu';
import { createInventoryGrid } from './inventory-grid';
import { createLootDrag } from './loot-drag';
import { createMovementInputController } from './movement-input';
import { MovementPrediction } from './movement-prediction';
import {
    type CorpseLoot,
    createNearbyLoot,
    getPickupReason,
    isWithinPickupRange,
} from './nearby-loot';
import { createOutingJournal } from './outing-journal';
import { createPlayerProfileControls } from './player-profile';
import { potatoBedTarget } from './potato-bed';
import { potatoHarvestReason, readPotatoRows } from './potato-field';
import { createRestHud } from './rest-hud';
import { roofRainTarget } from './roof-rain';
import { gutterInfo, rackInfo } from './salvage';
import { createVisitedMap } from './visited-map';
import { formatWorldTime } from './world-clock';
import { createWorldConnection } from './world-connection';
import { createWorldContext, isInstalledFence, type WorldContextSource } from './world-context';
import { createWorldHud } from './world-hud';
import { createWorldSession } from './world-session';
import { yardActions } from './yard-hearth';

const profileForm = document.querySelector<HTMLFormElement>('#player-profile');
const displayName = document.querySelector<HTMLInputElement>('#display-name');
const saveName = document.querySelector<HTMLButtonElement>('#save-name');
const profileMessage = document.querySelector<HTMLElement>('#profile-message');
const flashlightButton = document.querySelector<HTMLButtonElement>('#flashlight');
const weatherLabel = document.querySelector<HTMLElement>('#weather-label');
const daylightLabel = document.querySelector<HTMLElement>('#daylight-label');
const worldTime = document.querySelector<HTMLElement>('#world-time');
const worldSummary = document.querySelector<HTMLElement>('#world-hud summary');
const worldClockStatus = document.querySelector<HTMLElement>('#world-clock-status');
const playerName = document.querySelector<HTMLElement>('#player-name');
const shell = document.querySelector<HTMLElement>('.game-shell');
const interfaceScaleSelect = document.querySelector<HTMLSelectElement>('#interface-scale');
const controlScroll = document.querySelector<HTMLElement>('.control-scroll');
const inventoryPanel = document.querySelector<HTMLElement>('#inventory-panel');
const equipmentPanel = document.querySelector<HTMLElement>('#equipment-panel');
const inventoryToggle = document.querySelector<HTMLButtonElement>('#toggle-inventory');
const equipmentToggle = document.querySelector<HTMLButtonElement>('#toggle-equipment');
const healthPanel = document.querySelector<HTMLElement>('#health-panel');
const healthToggle = document.querySelector<HTMLButtonElement>('#toggle-health');
const panelSkills = document.querySelector<HTMLElement>('#panel-skills');
const panelInfection = document.querySelector<HTMLElement>('#panel-infection');
const panelWounds = document.querySelector<HTMLElement>('#panel-wounds');
const panelHealth = document.querySelector<HTMLElement>('#panel-health');
const panelBleeding = document.querySelector<HTMLElement>('#panel-bleeding');
const panelBandage = document.querySelector<HTMLButtonElement>('#panel-bandage');
const panelBandageReason = document.querySelector<HTMLElement>('#panel-bandage-reason');
const journalPanel = document.querySelector<HTMLElement>('#journal-panel');
const journalToggle = document.querySelector<HTMLButtonElement>('#toggle-journal');
const journalEvents = document.querySelector<HTMLElement>('#journal-events');
const journalEmpty = document.querySelector<HTMLElement>('#journal-empty');
const mapPanel = document.querySelector<HTMLElement>('#map-panel');
const mapToggle = document.querySelector<HTMLButtonElement>('#toggle-map');
const mapViewport = document.querySelector<HTMLElement>('#map-viewport');
const mapPosition = document.querySelector<HTMLElement>('#map-position');
const mapLandmarks = document.querySelector<HTMLElement>('#map-landmarks');
const mapTower = document.querySelector<HTMLElement>('#map-tower');
const mapBearing = document.querySelector<HTMLSelectElement>('#map-bearing');
const mapBearingHelp = document.querySelector<HTMLElement>('#map-bearing-help');
const hikeArrow = document.querySelector<HTMLElement>('#hike-arrow');
const mapZoomIn = document.querySelector<HTMLButtonElement>('#map-zoom-in');
const mapZoomOut = document.querySelector<HTMLButtonElement>('#map-zoom-out');
const mapCenter = document.querySelector<HTMLButtonElement>('#map-center');
const mapHome = document.querySelector<HTMLButtonElement>('#map-home');
const mapHomePin = document.querySelector<HTMLButtonElement>('#map-home-pin');
const mapHomeGuide = document.querySelector<HTMLElement>('#map-home-guide');
const mapMarkers = document.querySelector<HTMLFormElement>('#map-markers');
const settingsPanel = document.querySelector<HTMLElement>('#settings-panel');
const settingsToggle = document.querySelector<HTMLButtonElement>('#toggle-settings');
const actionsPanel = document.querySelector<HTMLElement>('#actions-panel');
const actionsToggle = document.querySelector<HTMLButtonElement>('#toggle-actions');
const helpPanel = document.querySelector<HTMLElement>('#help-panel');
const helpToggle = document.querySelector<HTMLButtonElement>('#toggle-help');
const fullscreenButton = document.querySelector<HTMLButtonElement>('#fullscreen');
const fullscreenMessage = document.querySelector<HTMLElement>('#fullscreen-message');
const container = document.querySelector<HTMLElement>('#game');
const stationCans = document.querySelector<HTMLAudioElement>('#station-cans');
const status = document.querySelector<HTMLElement>('#connection-status');
const connectionDetails = document.querySelector<HTMLElement>('#connection-details');
const weaponOptions = document.querySelector<HTMLElement>('#weapon-options');
const unequip = document.querySelector<HTMLButtonElement>('#unequip-weapon');
const itemSelectors = document.querySelector<HTMLElement>('#inventory-items');
const weaponStats = document.querySelector<HTMLElement>('#weapon-stats');
const attack = document.querySelector<HTMLButtonElement>('#melee-attack');
const shotButton = document.querySelector<HTMLButtonElement>('#pistol-shot');
const reloadButton = document.querySelector<HTMLButtonElement>('#pistol-reload');
const heldReload = document.querySelector<HTMLElement>('#held-reload');
const reloadLabel = document.querySelector<HTMLElement>('#reload-label');
const reloadProgress = document.querySelector<HTMLProgressElement>('#reload-progress');
const ammoLabel = document.querySelector<HTMLElement>('#ammo-label');
const heldItem = document.querySelector<HTMLElement>('#held-item');
const heldAmmo = document.querySelector<HTMLElement>('#held-ammo');
const weaponLabel = document.querySelector<HTMLElement>('#weapon-label');
const reconnect = document.querySelector<HTMLButtonElement>('#reconnect');
const stamina = document.querySelector<HTMLProgressElement>('#stamina');
const staminaLabel = document.querySelector<HTMLElement>('#stamina-label');
const health = document.querySelector<HTMLProgressElement>('#health');
const healthLabel = document.querySelector<HTMLElement>('#health-label');
const bleedingLabel = document.querySelector<HTMLElement>('#bleeding-label');
const combatStatus = document.querySelector<HTMLElement>('#combat-status');
const restChip = document.querySelector<HTMLElement>('#rest-chip');
const restLabel = document.querySelector<HTMLElement>('#rest-status');
const restProgress = document.querySelector<HTMLProgressElement>('#rest-progress');
const fatigueLabel = document.querySelector<HTMLElement>('#fatigue-status');
const coldLabel = document.querySelector<HTMLElement>('#cold-status');
const wetnessLabel = document.querySelector<HTMLElement>('#wetness-status');
const hungerLabel = document.querySelector<HTMLElement>('#hunger-status');
const thirstLabel = document.querySelector<HTMLElement>('#thirst-status');
const combatIdle = document.querySelector<HTMLElement>('#combat-idle');
const loadLabel = document.querySelector<HTMLElement>('#load-label');
const movementLabel = document.querySelector<HTMLElement>('#movement-label');
const groundLabel = document.querySelector<HTMLElement>('#ground-item');
const nearbyPanel = document.querySelector<HTMLElement>('#nearby-panel');
const nearbyStatus = document.querySelector<HTMLElement>('#nearby-state');
const groundRow = document.querySelector<HTMLElement>('#ground-row');
const groundReason = document.querySelector<HTMLElement>('#ground-reason');
const inventory = document.querySelector<HTMLElement>('#inventory');
const restockLabel = document.querySelector<HTMLElement>('#restock-label');
const equipmentWeight = document.querySelector<HTMLElement>('#equipment-weight');
const pickup = document.querySelector<HTMLButtonElement>('#pickup');
const lootDropZone = document.querySelector<HTMLElement>('#loot-drop-zone');
const lootDropStatus = document.querySelector<HTMLElement>('#loot-drop-status');
const inventoryGrid = document.querySelector<HTMLElement>('#inventory-grid');
const inventorySelector = document.querySelector<HTMLButtonElement>('#inventory-select');
const harvestButton = document.querySelector<HTMLButtonElement>('#harvest');
const plotLabel = document.querySelector<HTMLElement>('#garden-status');
const potatoLabel = document.querySelector<HTMLElement>('#potato-status');
const springLabel = document.querySelector<HTMLElement>('#spring-status');
const deadwoodLabel = document.querySelector<HTMLElement>('#deadwood-status');
const sawmillLabel = document.querySelector<HTMLElement>('#sawmill-status');
const hearthLabel = document.querySelector<HTMLElement>('#hearth-status');
const cancelCooking = document.querySelector<HTMLButtonElement>('#cancel-cooking');
const cancelRepair = document.querySelector<HTMLButtonElement>('#cancel-repair');
const inventoryMessage = document.querySelector<HTMLElement>('#inventory-message');
const itemDetails = document.querySelector<HTMLElement>('#item-details');
const inventoryContext = document.querySelector<HTMLElement>('#inventory-context');
const bandageButton = document.querySelector<HTMLButtonElement>('#use-bandage');
const storageItems = document.querySelector<HTMLElement>('#storage-items');
const corpseItems = document.querySelector<HTMLElement>('#corpse-items');
const worldContextPanel = document.querySelector<HTMLElement>('#world-context');
const worldContextTarget = document.querySelector<HTMLElement>('#world-context-target');
const worldContextAction = document.querySelector<HTMLButtonElement>('#world-context-action');
const worldContextReason = document.querySelector<HTMLElement>('#world-context-reason');
const previewPanel = document.querySelector<HTMLElement>('#base-preview');
const previewTitle = document.querySelector<HTMLElement>('#base-title');
const previewCost = document.querySelector<HTMLElement>('#base-cost');
const previewAvailability = document.querySelector<HTMLElement>('#base-availability');
const buildReason = document.querySelector<HTMLElement>('#foundation-reason');
const buildButton = document.querySelector<HTMLButtonElement>('#lay-foundation');
const cancelPreview = document.querySelector<HTMLButtonElement>('#cancel-preview');
const respawnButton = document.querySelector<HTMLButtonElement>('#respawn');
const deathScreen = document.querySelector<HTMLElement>('#death-screen');

if (
    !profileForm ||
    !displayName ||
    !saveName ||
    !profileMessage ||
    !playerName ||
    !worldTime ||
    !worldSummary ||
    !worldClockStatus ||
    !daylightLabel ||
    !weatherLabel ||
    !flashlightButton ||
    !shell ||
    !interfaceScaleSelect ||
    !controlScroll ||
    !inventoryPanel ||
    !equipmentPanel ||
    !inventoryToggle ||
    !equipmentToggle ||
    !healthPanel ||
    !healthToggle ||
    !panelSkills ||
    !panelInfection ||
    !panelWounds ||
    !panelHealth ||
    !panelBleeding ||
    !panelBandage ||
    !panelBandageReason ||
    !journalPanel ||
    !journalToggle ||
    !journalEvents ||
    !journalEmpty ||
    !mapPanel ||
    !mapToggle ||
    !mapViewport ||
    !mapPosition ||
    !mapLandmarks ||
    !mapTower ||
    !mapBearing ||
    !mapBearingHelp ||
    !hikeArrow ||
    !mapZoomIn ||
    !mapZoomOut ||
    !mapCenter ||
    !mapHome ||
    !mapHomePin ||
    !mapHomeGuide ||
    !mapMarkers ||
    !settingsPanel ||
    !settingsToggle ||
    !actionsPanel ||
    !actionsToggle ||
    !helpPanel ||
    !helpToggle ||
    !fullscreenButton ||
    !fullscreenMessage ||
    !weaponOptions ||
    !unequip ||
    !itemSelectors ||
    !weaponStats ||
    !attack ||
    !shotButton ||
    !reloadButton ||
    !heldReload ||
    !reloadLabel ||
    !reloadProgress ||
    !weaponLabel ||
    !ammoLabel ||
    !heldItem ||
    !heldAmmo ||
    !container ||
    !stationCans ||
    !status ||
    !connectionDetails ||
    !reconnect ||
    !stamina ||
    !staminaLabel ||
    !health ||
    !healthLabel ||
    !bleedingLabel ||
    !combatStatus ||
    !combatIdle ||
    !restChip ||
    !restLabel ||
    !restProgress ||
    !fatigueLabel ||
    !wetnessLabel ||
    !coldLabel ||
    !hungerLabel ||
    !thirstLabel ||
    !movementLabel ||
    !loadLabel ||
    !groundLabel ||
    !nearbyPanel ||
    !nearbyStatus ||
    !groundRow ||
    !groundReason ||
    !inventory ||
    !equipmentWeight ||
    !restockLabel ||
    !pickup ||
    !lootDropZone ||
    !lootDropStatus ||
    !inventoryGrid ||
    !inventorySelector ||
    !harvestButton ||
    !plotLabel ||
    !potatoLabel ||
    !springLabel ||
    !deadwoodLabel ||
    !sawmillLabel ||
    !hearthLabel ||
    !cancelCooking ||
    !cancelRepair ||
    !inventoryMessage ||
    !itemDetails ||
    !inventoryContext ||
    !bandageButton ||
    !deathScreen ||
    !corpseItems ||
    !storageItems ||
    !worldContextPanel ||
    !worldContextTarget ||
    !worldContextAction ||
    !worldContextReason ||
    !previewPanel ||
    !previewTitle ||
    !previewCost ||
    !previewAvailability ||
    !buildReason ||
    !buildButton ||
    !cancelPreview ||
    !respawnButton
) {
    throw new Error('Game UI is missing.');
}

const interfaceScale = createInterfaceScale({ shell, select: interfaceScaleSelect });
const scene = new BootScene();
const characterHud = createCharacterHud({
    bleedingLabel,
    combatStatus,
    combatIdle,
    fatigueLabel,
    wetnessLabel,
    coldLabel,
    hungerLabel,
    thirstLabel,
    stamina,
    staminaLabel,
    loadLabel,
});
const equipmentHud = createEquipmentHud({ heldItem, ammunition: heldAmmo });
const game = new Game({
    type: AUTO,
    parent: container,
    backgroundColor: '#17221c',
    pixelArt: true,
    banner: false,
    audio: { noAudio: true },
    scale: {
        mode: Scale.FIT,
        autoCenter: Scale.CENTER_BOTH,
        width: 960,
        height: 540,
    },
    scene: [scene],
});

const healthUi = createHealthPanel({
    infection: panelInfection,
    skills: panelSkills,
    wounds: panelWounds,
    health: panelHealth,
    bleeding: panelBleeding,
    action: panelBandage,
    reason: panelBandageReason,
});
const journal = createOutingJournal({ list: journalEvents, empty: journalEmpty });
const updateRestHud = createRestHud({ chip: restChip, label: restLabel, progress: restProgress });
let lastHealth: HealthSnapshot | null = null;
let confirmedWorldTimeMs = 0;
let inventoryItems: readonly InventoryItem[] = [];
const plotLabels = {
    empty: 'Грядка · посадите семена',
    dry: 'Грядка · нужна вода из бочки или родника',
    wet: 'Грядка · почва влажная',
    ready: 'Грядка · томат созрел',
    harvested: 'Грядка · урожай собран',
};
let plot: keyof typeof plotLabels | undefined;
let cropId: string = garden.seeds.itemId;
let cookingItem: InventoryItem | undefined;
let repairingClubId: string | undefined;
let hands: Item | null = null;
let pile: PickupSnapshot['deadwood'];
let blockedSiteId: PickupSnapshot['blockedSiteId'];
let blockedSectionIds: PickupSnapshot['blockedSectionIds'];
let baseRevision: PickupSnapshot['baseRevision'];
const baseFields = () => (baseRevision === undefined ? {} : { baseRevision });
const isAtDeadwood = (position: WorldPosition): boolean =>
    pile !== undefined && isWithinPickupRange(position, deadwood.position);
const isAtSawmill = (position: WorldPosition): boolean =>
    scene.hasSawmill && isWithinPickupRange(position, sawmill.position);
const localHearth = (
    position: WorldPosition | null,
): {
    readonly position: WorldPosition;
    readonly hearthUntilWorldMs: number;
    readonly hearthSiteId?: string;
} =>
    nearbyYardFire(scene.baseWalls, position) ?? {
        position: workshopHearth.position,
        hearthUntilWorldMs: lastMovement?.workshop?.hearthUntilWorldMs ?? 0,
    };
const isAtSpring = (position: WorldPosition): boolean =>
    lastMovement?.workshop !== undefined && isWithinPickupRange(position, forestSpring.position);
const visitedPoint = (position: WorldPosition): string | null => {
    const site = scene.hasSawmill ? nearbyBaseSite(position) : undefined;
    if (site !== undefined) return site.id;

    if (isAtDeadwood(position)) return deadwood.id;
    if (isAtSawmill(position)) return sawmill.id;
    if (isAtSpring(position)) return forestSpring.id;
    if (isWithinPickupRange(position, fireTower.position)) return fireTower.id;

    const destination = fireTower.destinations.find(site =>
        isWithinPickupRange(position, site.position),
    );
    if (destination !== undefined) return destination.id;

    if (scene.baseWalls?.yard !== undefined) {
        const yard = baseSites.find(site => site.id === scene.baseWalls?.siteId);
        if (yard !== undefined) {
            if (
                scene.baseWalls.potatoBed !== undefined &&
                isWithinPickupRange(position, yard.potatoBed.position)
            )
                return yard.potatoBed.id;
            if (
                scene.baseWalls.roofRain !== undefined &&
                isWithinPickupRange(position, yard.roofRain.position)
            )
                return yard.roofRain.id;
            if (isWithinPickupRange(position, yard.yardHearth.position)) return yard.yardHearth.id;
            if (isWithinPickupRange(position, yard.stonePile.position))
                return yard.stonePile.item.itemId;
        }
    }

    if (lastMovement?.workshop === undefined) return null;

    return isWithinPickupRange(position, workshopHearth.position) ? workshopHearth.id : null;
};
const firewoodId = (): string | undefined =>
    inventoryItems.find(item => item.kind === 'firewood')?.itemId;
const { planksPerBundle } = sawmill;
const { weightGrams: plankWeightGrams } = itemDefinitions.plank;
const outputWeightGrams = planksPerBundle * plankWeightGrams;
const sawmillRecipe = `Ручная пила · ${String(planksPerBundle)} доски по ${String(plankWeightGrams)} г (${String(outputWeightGrams)} г)`;
const sawingReason = (itemId: string | undefined): string | null => {
    if (itemId === undefined) return 'Для распила нужна связка дров в рюкзаке.';
    if (sawFirewood(inventoryItems, itemId) !== null) return null;

    const { columns, rows } = itemDefinitions.plank;

    return `Освободите место для обеих досок · каждая ${String(columns)} × ${String(rows)}. Место связки учтено.`;
};
const hearthReason = (hearthUntilWorldMs: number): string | null => {
    const remaining = hearthRemainingMs({ hearthUntilWorldMs }, confirmedWorldTimeMs);
    if (remaining > 0) {
        const status = `Очаг греет ещё ${String(Math.ceil(remaining / 60_000))} мин`;
        if (cookingItem?.kind === 'tomato') return `Сушка томата… · ${status}`;
        if (cookingItem?.kind === 'potato') return `Варится похлёбка… · ${status}`;

        return cookingItem?.kind === 'waterBottle' ? `Кипячение воды… · ${status}` : status;
    }

    if (firewoodId() === undefined) return 'Для розжига нужна связка дров в рюкзаке.';

    return null;
};
const choppingReason = (): string | null => {
    if (pile === undefined) return 'Подойдите к валежнику.';

    if (confirmedWorldTimeMs < pile.readyAtWorldMs) {
        return `Следующая заготовка · ${formatWorldTime(pile.readyAtWorldMs)}`;
    }

    if (hands?.kind !== 'axe') return 'Возьмите топор в руки.';

    const item = { kind: 'firewood', itemId: deadwood.id } as const;
    if (findInventorySpace({ items: inventoryItems, item }) === null) {
        const { columns, rows, weightGrams } = itemDefinitions.firewood;

        return `Освободите место в рюкзаке · ${String(columns)} × ${String(rows)} · ${String(weightGrams)} г`;
    }

    return null;
};
let isBleeding = false;
let lifeState: PlayerLifeState | null = null;
const equipInventoryItem = (itemId: string): void => {
    if (lifeState === 'alive') connection.sendMelee({ type: 'equip-weapon', itemId });
};
const useInventoryBandage = (itemId: string): void => {
    if (lifeState === 'alive' && isBleeding) connection.useBandage(itemId);
};
const waterSources = {
    'fill-bottle': {
        position: workshopTap.position,
        label: 'Наполнить из крана',
        hint: 'Подойдите к крану в мастерской.',
    },
    'collect-rain': {
        position: rainBarrel.position,
        label: 'Набрать из бочки',
        hint: 'Подойдите к бочке у мастерской.',
    },
    'collect-spring': {
        position: forestSpring.position,
        label: 'Набрать из родника',
        hint: 'Подойдите к роднику за садом.',
    },
};
const fillReason = (item: InventoryItem, source: FillBottleCommand['type']): string | null => {
    if (item.kind !== 'waterBottle' || item.servings !== 0) return 'Бутылка полна.';

    const position = confirmedPosition;
    const { position: target, hint } = waterSources[source];
    if (position === null || !isWithinPickupRange(position, target)) return hint;

    if (!canReachLoot(position, target)) return 'Путь к источнику перекрыт.';
    if (source === 'collect-rain' && rainServings === 0) return 'В бочке нет полной порции.';
    if (source === 'fill-bottle' && isTapRunning !== true) return 'Водопровод отключён.';

    const filled = { ...item, servings: 1 as const };
    if (placeInventoryItem({ items: inventoryItems, item: filled, cell: item.cell }) === null)
        return 'Слишком большой вес.';

    return null;
};

const roofBottleAction = (bottleId: string): InventoryContextAction | undefined => {
    const walls = scene.baseWalls;
    if (!walls?.roofRain || confirmedPosition === null) return;

    const target = roofRainTarget({
        walls,
        baseRevision,
        items: inventoryItems,
        worldTimeMs: confirmedWorldTimeMs,
        bottleId,
    });
    if (target === undefined || !isWithinPickupRange(confirmedPosition, target.position)) return;
    if (!canReachLoot(confirmedPosition, target.position)) return;

    const { command } = target;
    if (command?.action.kind !== 'draw') return;

    return {
        id: target.id,
        label: target.actionLabel,
        unavailable: target.blockedReason,
        run: () => {
            if (lifeState === 'alive') connection.changeRoofRain(command);
        },
    };
};

const repairActions = (item: InventoryItem): readonly InventoryContextAction[] => {
    if (item.kind !== 'club') return [];
    const durability = clubDurability(item);
    if (durability === clubMaxDurability) return [];

    const kit = inventoryItems.find(candidate => candidate.kind === 'repairKit');
    const reason = (): string | null => {
        if (repairingClubId !== undefined) return 'Ремонт уже идёт.';
        if (
            confirmedPosition === null ||
            !isWithinPickupRange(confirmedPosition, workbench.position) ||
            !canReachLoot(confirmedPosition, workbench.position)
        )
            return 'Подойдите к верстаку справа от крана в мастерской.';
        if (kit === undefined) return 'Нужен ремкомплект в инвентаре.';
        return null;
    };

    return [
        {
            id: 'repair',
            label: 'Починить у верстака',
            confirmation: `Потратить ремкомплект и починить до ${String(Math.min(clubMaxDurability, durability + repairAmount(lastHealth?.maintenanceXp)))}/${String(clubMaxDurability)}`,
            unavailable: reason(),
            run: () => {
                if (lifeState === 'alive' && kit !== undefined)
                    connection.repairClub({ itemId: item.itemId, kitId: kit.itemId, durability });
            },
        },
    ];
};

const hearthCookingReason = ({
    position,
    hearthUntilWorldMs,
}: ReturnType<typeof localHearth>): string | null => {
    if (cookingItem !== undefined) return 'Готовка уже идёт.';
    if (confirmedPosition === null || !isWithinPickupRange(confirmedPosition, position))
        return scene.baseWalls?.yard?.stones !== 'hearth'
            ? 'Подойдите к очагу справа от навеса.'
            : 'Подойдите к очагу во дворе или у мастерской.';
    if (!canReachLoot(confirmedPosition, position)) return 'Путь к очагу перекрыт.';
    if (hearthUntilWorldMs <= confirmedWorldTimeMs) return 'Разожгите очаг одной связкой дров.';

    return null;
};

const dryingAction = (itemId: string): InventoryContextAction | undefined => {
    const rackId = scene.baseWalls?.yard?.rackId;
    const revision = baseRevision;
    if (rackId === undefined || revision === undefined) return;

    const hearth = localHearth(confirmedPosition);
    const { hearthUntilWorldMs, hearthSiteId } = hearth;
    const reason = (): string | null => {
        if (rackId === null) return 'Установите решётку из дома лесника на дворовый очаг через E.';
        if (hearthSiteId === undefined) return 'Подойдите к дворовому очагу с решёткой.';

        return hearthCookingReason(hearth);
    };

    return {
        id: `dry-${String(revision)}-${String(hearthUntilWorldMs)}`,
        label: 'Высушить томат',
        unavailable: reason(),
        run: () => {
            if (lifeState !== 'alive' || rackId === null || hearthSiteId === undefined) return;

            connection.dryTomato({
                itemId,
                rackId,
                baseRevision: revision,
                hearthSiteId,
                hearthUntilWorldMs,
            });
        },
    };
};

const burnerCookingReason = (): string | null => {
    if (cookingItem !== undefined) return 'Готовка уже идёт.';
    if (
        confirmedPosition === null ||
        !isWithinPickupRange(confirmedPosition, burner.position) ||
        !canReachLoot(confirmedPosition, burner.position)
    )
        return 'Подойдите к горелке слева от крана в мастерской.';
    if (lastMovement?.workshop?.burnerFuel === 0) return 'Топливо закончилось.';

    return null;
};

const cookingAction = ({
    itemId,
    kind,
}: Extract<InventoryItem, { kind: 'apple' | 'potato' }>): InventoryContextAction => {
    const isPotato = kind === 'potato';
    const hearth = isPotato ? localHearth(confirmedPosition) : undefined;
    const sourceReason = hearth === undefined ? burnerCookingReason() : hearthCookingReason(hearth);
    const hearthSiteId = hearth?.hearthSiteId;
    const water = inventoryItems.find(item => {
        if (item.kind !== 'waterBottle') return false;

        return item.servings === 1 && item.isRainwater !== true;
    });
    const revision = water?.kind === 'waterBottle' ? (water.revision ?? 0) : 0;
    const waterReason = water === undefined ? 'Нужна бутылка питьевой воды.' : null;

    return {
        id: `cook-${water?.itemId ?? ''}-${String(revision)}-${hearthSiteId ?? ''}-${String(hearth?.hearthUntilWorldMs ?? 0)}`,
        label: isPotato ? 'Сварить картофельную похлёбку' : 'Сварить яблочную похлёбку',
        confirmation: isPotato
            ? 'Потратить картофелину и порцию питьевой воды'
            : 'Потратить яблоко, воду и заряд горелки',
        unavailable: sourceReason ?? waterReason,
        run: () => {
            if (lifeState !== 'alive' || water === undefined) return;

            connection.cook({
                itemId,
                bottleId: water.itemId,
                revision,
                ...(hearth === undefined ? {} : { hearthUntilWorldMs: hearth.hearthUntilWorldMs }),
                ...(hearthSiteId === undefined ? {} : { hearthSiteId }),
            });
        },
    };
};

const plantingAction = (itemId: string): InventoryContextAction | undefined => {
    const walls = scene.baseWalls;
    if (walls?.potatoBed !== 'empty' || baseRevision === undefined) return;

    const { siteId } = walls;
    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined || scene.foundationSiteId !== siteId || confirmedPosition === null)
        return;

    const { position } = site.potatoBed;
    if (
        !isWithinPickupRange(confirmedPosition, position) ||
        !canReachLoot(confirmedPosition, position)
    )
        return;

    const revision = baseRevision;

    return {
        id: `plant-potato-${siteId}-${String(revision)}`,
        label: 'Посадить картофель',
        confirmation: 'Потратить клубень на посадку',
        unavailable: cookingItem?.itemId === itemId ? 'Уже идёт готовка.' : null,
        run: () => {
            if (lifeState === 'alive')
                connection.changePotatoBed({
                    type: 'potato-bed',
                    siteId,
                    baseRevision: revision,
                    action: { kind: 'plant', itemId },
                });
        },
    };
};

const boilingAction = (itemId: string, revision: number): InventoryContextAction => {
    const hearth = localHearth(confirmedPosition);
    const { hearthUntilWorldMs, hearthSiteId } = hearth;

    return {
        id: `boil-${String(revision)}-${hearthSiteId ?? ''}-${String(hearthUntilWorldMs)}`,
        label: 'Вскипятить на очаге',
        unavailable: hearthCookingReason(hearth),
        run: () => {
            if (lifeState === 'alive')
                connection.boilWater({
                    itemId,
                    revision,
                    hearthUntilWorldMs,
                    ...(hearthSiteId === undefined ? {} : { hearthSiteId }),
                });
        },
    };
};

const getItemActions = (item: InventoryItem): readonly InventoryContextAction[] => {
    const { itemId, kind } = item;
    if (isWeaponId(kind)) {
        const remaining = inventoryItems.filter(candidate => candidate.itemId !== itemId);
        const hasSpace =
            hands === null || findInventorySpace({ items: remaining, item: hands }) !== null;

        return [
            {
                id: 'equip',
                label: 'Взять в руки',
                unavailable: hasSpace ? null : 'Освободите место для оружия из рук.',
                run: () => {
                    equipInventoryItem(itemId);
                },
            },
            ...repairActions(item),
        ];
    }

    if (kind === 'plank' && baseRevision !== undefined) {
        const revision = baseRevision;

        return [
            {
                id: 'discard-plank',
                label: 'Выбросить доску',
                confirmation: 'Выбросить 1 доску безвозвратно',
                unavailable: null,
                run: () => {
                    if (lifeState === 'alive')
                        connection.discardPlank({ itemId, baseRevision: revision });
                },
            },
        ];
    }

    if (kind === 'seeds') {
        let reason: string | null = null;
        if (plot === undefined) reason = 'Подойдите к грядке у дома с садом.';
        else if (plot !== 'empty') reason = 'Грядка уже занята.';

        return [
            {
                id: 'plant',
                label: 'Посадить томат',
                unavailable: reason,
                run: () => {
                    connection.plant(itemId);
                },
            },
        ];
    }

    if (kind === 'cloth') {
        const result = craftBandage(inventoryItems, itemId);
        return [
            {
                id: 'craft-bandage',
                label: 'Изготовить бинт',
                confirmation: 'Сделать один бинт из ткани',
                unavailable:
                    result === null ? 'Освободите две соседние ячейки в одном ряду.' : null,
                run: () => {
                    if (lifeState === 'alive') connection.craftBandage(itemId);
                },
            },
        ];
    }

    if (kind === 'bandage') {
        return [
            {
                id: 'bandage',
                label: 'Перевязаться',
                unavailable: isBleeding ? null : 'Кровотечения нет.',
                run: () => {
                    useInventoryBandage(itemId);
                },
            },
        ];
    }

    if (kind === 'waterBottle') {
        const isNearBarrel =
            confirmedPosition !== null &&
            isWithinPickupRange(confirmedPosition, rainBarrel.position);
        const stockLabel = isNearBarrel
            ? ` · ${String(rainServings)}/${String(rainBarrel.capacity)}`
            : '';
        const tablet = inventoryItems.find(candidate => candidate.kind === 'waterTablet');
        const treatment: InventoryContextAction[] = [];
        if (item.isRainwater === true && item.revision !== undefined) {
            const { revision } = item;
            if (plot !== undefined) {
                const target = { itemId, revision, cropId };
                treatment.push({
                    id: `water-garden-${cropId}-${String(revision)}`,
                    label: 'Полить грядку',
                    unavailable: plot === 'dry' ? null : 'Полив не требуется.',
                    run: () => {
                        connection.waterGarden(target);
                    },
                });
            }

            treatment.push(boilingAction(itemId, revision));
            const tabletReason = tablet === undefined ? 'Нужна таблетка для воды.' : null;
            treatment.push({
                id: `prepare-${String(revision)}`,
                label: 'Подготовить воду',
                confirmation: 'Потратить одну таблетку',
                unavailable: cookingItem?.itemId === itemId ? 'Вода уже кипятится.' : tabletReason,
                run: () => {
                    if (lifeState === 'alive' && tablet !== undefined)
                        connection.prepareWater({ itemId, tabletId: tablet.itemId, revision });
                },
            });
        }

        const drinkReason = item.servings > 0 ? null : 'Бутылка пуста.';
        const fillAction = (type: FillBottleCommand['type']): InventoryContextAction => ({
            id: type,
            label: waterSources[type].label + (type === 'collect-rain' ? stockLabel : ''),
            unavailable: fillReason(item, type),
            run: () => {
                if (lifeState === 'alive')
                    connection.fillBottle({ type, itemId, revision: item.revision ?? 0 });
            },
        });
        const isNearSpring = confirmedPosition !== null && isAtSpring(confirmedPosition);
        const isEmpty = item.servings === 0;
        const roofAction = isEmpty ? roofBottleAction(itemId) : undefined;
        const fillActions = [];
        if (roofAction !== undefined) fillActions.push(roofAction);
        else if (!isNearSpring)
            fillActions.push(fillAction('fill-bottle'), fillAction('collect-rain'));
        if (
            roofAction === undefined &&
            (isNearSpring || (isEmpty && lastMovement?.workshop !== undefined))
        ) {
            fillActions.push(fillAction('collect-spring'));
        }

        return [
            {
                id: 'drink',
                label: 'Пить',
                unavailable:
                    item.isRainwater === true
                        ? 'Воду нужно вскипятить или обработать таблеткой.'
                        : drinkReason,
                run: () => {
                    if (lifeState === 'alive') connection.drinkWater(itemId, item.revision ?? 0);
                },
            },
            ...treatment,
            ...fillActions,
        ];
    }

    if ('harvestedAtWorldMs' in item) {
        const isSpoiled = isFoodSpoiled(item, confirmedWorldTimeMs);
        const discard: InventoryContextAction = {
            id: 'discard',
            label: 'Выбросить',
            unavailable: null,
            run: () => {
                if (lifeState === 'alive') connection.useApple(itemId, `discard-${item.kind}`);
            },
        };
        if (item.kind === 'potato') {
            if (isSpoiled) return [discard];

            const plant = plantingAction(itemId);
            const cook = cookingAction(item);

            return plant === undefined ? [cook] : [plant, cook];
        }

        const eat: InventoryContextAction = {
            id: 'eat',
            label: 'Съесть',
            unavailable: isSpoiled ? 'Еда испорчена.' : null,
            run: () => {
                if (lifeState === 'alive') connection.useApple(itemId, `eat-${item.kind}`);
            },
        };
        if (!isSpoiled && item.kind === 'tomato') {
            const dry = dryingAction(itemId);

            return dry === undefined ? [eat] : [eat, dry];
        }

        if (!isSpoiled) return item.kind === 'apple' ? [eat, cookingAction(item)] : [eat];

        return [eat, discard];
    }

    if (kind === 'ration') {
        return [
            {
                id: 'eat',
                label: 'Съесть',
                unavailable: null,
                run: () => {
                    if (lifeState === 'alive') connection.eatRation(itemId);
                },
            },
        ];
    }

    return [];
};
const storageReason = (crate: StorageLoot): string | null => {
    const position = confirmedPosition;
    if (lifeState !== 'alive' || position === null) return 'Ящик недоступен.';
    if (!isWithinPickupRange(position, crate.position)) return 'Подойдите ближе.';
    if (!canReachLoot(position, crate.position)) return 'Путь к ящику перекрыт.';
    if (crate.storageId === fridge.id)
        return crate.items.length >= fridge.capacity ? 'Холодильник заполнен.' : null;
    if (crate.storageId === supplyChest.id)
        return crate.items.length >= supplyChest.capacity ? 'Сундук заполнен.' : null;
    if (crate.storageId === towerCache.id)
        return crate.items.length >= towerCache.capacity ? 'Тайник заполнен.' : null;
    if (crate.items.length >= workshopCrate.capacity) return 'Ящик заполнен.';

    return null;
};
const transferChestItem = (type: TransferChestCommand['type'], itemId: string): void => {
    const walls = scene.baseWalls;
    if (!walls?.chest || baseRevision === undefined || lifeState !== 'alive') return;

    connection.transferChestItem({
        type,
        itemId,
        siteId: walls.siteId,
        slot: walls.chest.slot,
        baseRevision,
    });
};
const transferTowerCacheItem = (type: TransferTowerCacheCommand['type'], itemId: string): void => {
    if (baseRevision === undefined || lifeState !== 'alive') return;

    connection.transferTowerCacheItem({ type, itemId, siteId: fireTower.id, baseRevision });
};
const getContextActions = (item: InventoryItem): readonly InventoryContextAction[] => {
    const actions = getItemActions(item);
    const crate = storage;
    if (crate === null || !scene.canSee(crate.position)) return actions;
    if (crate.storageId === towerCache.id) {
        if (!isTowerSupply(item)) return actions;

        return [
            ...actions,
            {
                id: 'store',
                label: 'Положить в тайник',
                unavailable: storageReason(crate),
                run: () => {
                    transferTowerCacheItem('store-in-cache', item.itemId);
                },
            },
        ];
    }

    const isFridge = crate.storageId === fridge.id;
    const isChest = crate.storageId === supplyChest.id;
    if (!isFridge && !isChest && crate.storageId !== workshopCrate.id) return actions;
    if (isFridge && !('harvestedAtWorldMs' in item) && item.kind !== 'ration') return actions;

    const label = isFridge ? 'Положить в холодильник' : 'Положить в ящик';

    return [
        ...actions,
        {
            id: 'store',
            label: isChest ? 'Положить в сундук' : label,
            unavailable: storageReason(crate),
            run: () => {
                if (isChest) {
                    transferChestItem('store-in-chest', item.itemId);
                    return;
                }

                if (lifeState === 'alive')
                    connection.storeItem({ itemId: item.itemId, storageId: crate.storageId });
            },
        },
    ];
};
const inventoryUi = createInventoryGrid({
    grid: inventoryGrid,
    itemSelectors,
    selector: inventorySelector,
    message: inventoryMessage,
    details: itemDetails,
    worldTime: () => confirmedWorldTimeMs,
    panel: inventoryPanel,
    contextMenu: inventoryContext,
    contextActions: getContextActions,
    onMove: (itemId, cell) => {
        if (lifeState === 'alive') connection.moveItem(itemId, cell);
    },
});
let reload: FirearmSnapshot['reload'] = null;
const updateFirearm = (): void => {
    const isAlive = lifeState === 'alive';
    const pistol = hands?.kind === 'pistol' ? hands : null;
    const isPistol = pistol !== null;
    const activeReload =
        isAlive && reload !== null && reload.itemId === pistol?.itemId && reload.remainingTicks > 0
            ? reload
            : null;
    const isReloading = activeReload !== null;
    const rounds = pistol?.rounds ?? 0;
    const isFull = pistol !== null && rounds >= pistol.magazineCapacity;
    const hasAmmo = inventoryItems.some(
        item => item.kind === pistolSettings.ammoKind && item.quantity > 0,
    );

    shotButton.disabled = !isAlive || !isPistol || rounds <= 0 || isReloading;
    reloadButton.disabled = !isAlive || !isPistol || isFull || !hasAmmo || isReloading;
    heldReload.hidden = activeReload === null;
    if (activeReload === null) return;

    const { remainingTicks, totalTicks } = activeReload;
    reloadProgress.max = totalTicks;
    reloadProgress.value = totalTicks - remainingTicks;
    const remainingSeconds = (remainingTicks / movementSettings.ticksPerSecond).toLocaleString(
        'ru-RU',
        { minimumFractionDigits: 1, maximumFractionDigits: 1 },
    );
    const label = `Перезарядка: ${remainingSeconds} с`;
    if (reloadLabel.textContent !== label) reloadLabel.textContent = label;
};
const updateBandage = (): void => {
    const hasBandage = hasPickupSnapshot
        ? inventoryItems.some(item => item.kind === 'bandage')
        : null;
    bandageButton.disabled = !healthUi.update({ state: lastHealth, hasBandage });
    bandageButton.title =
        'Останавливает кровотечение. Без раны бинт не расходуется. HP не восстанавливает.';
};
const weaponDefinitions = { ...meleeWeapons, pistol: pistolSettings };
const equipmentButtons = Object.values(weaponDefinitions).map(weapon => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = weapon.equipLabel;
    button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
    const onEquip = (): void => {
        if (lifeState !== 'alive') return;

        const selected = inventoryUi.selectedItem();
        const item =
            selected?.kind === weapon.id
                ? selected
                : inventoryItems.find(candidate => candidate.kind === weapon.id);

        if (item !== undefined) equipInventoryItem(item.itemId);
    };
    button.addEventListener('click', onEquip);
    weaponOptions.append(button);

    return { weapon: weapon.id, button, onEquip };
});
const profileUi = createPlayerProfileControls({
    form: profileForm,
    input: displayName,
    button: saveName,
    message: profileMessage,
    label: playerName,
    rename: name => connection.renamePlayer(name),
});
const prediction = new MovementPrediction();
let lifeRevision: number | null = null;
let lastMovement: MovementSnapshot | null = null;
let hasPickupSnapshot = false;
let receivedGroundItem: GroundItem | null = null;
let confirmedPosition: WorldPosition | null = null;
let isFlashlightOn = false;
const updateFlashlight = (): void => {
    const isAvailable = confirmedPosition !== null && lifeState === 'alive';
    if (!isAvailable) isFlashlightOn = false;

    scene.setFlashlight(isFlashlightOn);
    flashlightButton.disabled = !isAvailable;
    flashlightButton.setAttribute('aria-pressed', String(isFlashlightOn));
    flashlightButton.textContent = `Фонарик: ${isFlashlightOn ? 'вкл.' : 'выкл.'} (L)`;
};
const onFlashlight = (): void => {
    if (flashlightButton.disabled) return;

    isFlashlightOn = !isFlashlightOn;
    updateFlashlight();
};
let corpses: readonly CorpseLoot[] = [];
let isTapRunning: boolean | undefined;
let rainServings = 0;
let storage: StorageLoot | null = null;
const canReachLoot = (from: WorldPosition, to: WorldPosition): boolean =>
    scene.canReachLoot(from, to);
const pickUp = (itemId: string): void => {
    if (storage !== null && storage.items.some(item => item.itemId === itemId)) {
        if (storage.storageId === towerCache.id) {
            transferTowerCacheItem('take-from-cache', itemId);
            return;
        }

        if (storage.storageId === supplyChest.id) {
            transferChestItem('take-from-chest', itemId);
            return;
        }
    }

    if (lifeState === 'alive') connection.pickUp(itemId);
};
const nearbyUi = createNearbyLoot({
    panel: nearbyPanel,
    status: nearbyStatus,
    groundLabel,
    groundRow,
    groundButton: pickup,
    groundReason,
    corpseList: corpseItems,
    storageList: storageItems,
    canReach: canReachLoot,
    onPickup: itemId => {
        lootDrag.request(itemId);
    },
    onHighlight: source => {
        scene.setLootHighlight(source);
    },
});
const lootDrag = createLootDrag({
    nearby: nearbyPanel,
    inventory: inventoryPanel,
    zone: lootDropZone,
    status: lootDropStatus,
    getReason: nearbyUi.pickupReason,
    onPickup: pickUp,
});
const updateNearbyVisibility = (hadFocus = nearbyPanel.contains(document.activeElement)): void => {
    const isRequested = inventoryPanel.hidden === false || actionsPanel.hidden === false;
    const hasSources = nearbyPanel.hasAttribute('data-has-sources');
    const hasRestock = restockLabel.hasAttribute('data-point-id');
    const isHidden = !isRequested && !hasSources && !hasRestock;
    if (nearbyPanel.hidden !== isHidden) nearbyPanel.hidden = isHidden;
    if (isHidden && hadFocus) container.focus({ preventScroll: true });
};
const updateNearby = (state: Parameters<typeof nearbyUi.update>[0]): void => {
    const hadFocus = nearbyPanel.contains(document.activeElement);
    nearbyUi.update(state);
    updateNearbyVisibility(hadFocus);
    lootDrag.sync();
};
const closePreview = (): boolean => {
    if (scene.previewSite === undefined) return false;

    scene.previewSite = undefined;
    previewPanel.hidden = true;
    if (previewPanel.contains(document.activeElement)) container.focus({ preventScroll: true });

    return true;
};
cancelPreview.addEventListener('click', closePreview);
const carriedPlanks = (): readonly InventoryItem[] =>
    inventoryItems.filter(item => item.kind === 'plank');
const updatePreview = (): void => {
    const site = scene.previewSite;
    if (site === undefined) return;

    const isAvailable = lifeState === 'alive' && scene.hasSawmill;
    const isBuilt = scene.foundationSiteId === site.id;
    if (
        !isAvailable ||
        isBuilt ||
        confirmedPosition === null ||
        !isNearPlan(site, confirmedPosition)
    ) {
        closePreview();

        return;
    }

    const count = carriedPlanks().length;
    const cost = `${foundationCost} · В рюкзаке ${String(count)}`;
    if (previewCost.textContent !== cost) previewCost.textContent = cost;
    if (previewAvailability.textContent !== scene.previewStatus) {
        previewAvailability.textContent = scene.previewStatus;
    }

    buildButton.hidden = scene.foundationSiteId === undefined;
    const reason = foundationReason({
        site,
        position: confirmedPosition,
        count,
        foundationSiteId: scene.foundationSiteId,
        blockedSiteId,
    });
    buildButton.disabled = reason !== null;
    buildReason.hidden = reason === null;
    if (buildReason.textContent !== (reason ?? '')) buildReason.textContent = reason ?? '';
};
const onLayFoundation = (): void => {
    updatePreview();
    const site = scene.previewSite;
    if (site === undefined || buildButton.disabled) return;

    const plankIds = carriedPlanks()
        .slice(0, foundation.planks)
        .map(item => item.itemId);
    connection.layFoundation({ siteId: site.id, plankIds, ...baseFields() });
};
buildButton.addEventListener('click', onLayFoundation);
const updatePickup = (): void => {
    updatePreview();
    if (!hasPickupSnapshot || confirmedPosition === null) {
        updateNearby(null);

        return;
    }

    springLabel.hidden =
        !isAtSpring(confirmedPosition) ||
        lifeState !== 'alive' ||
        !scene.canSee(forestSpring.position);
    if (!springLabel.hidden) {
        const bottles = inventoryItems.filter(item => item.kind === 'waterBottle');
        let message = 'Родник · нужна пустая бутылка';
        if (bottles.some(item => item.servings === 0)) {
            message = 'Родник · I → ПКМ по пустой бутылке';
        } else if (bottles.length > 0) {
            message = 'Родник · бутылка полна';
        }

        if (springLabel.textContent !== message) springLabel.textContent = message;
    }

    const position = confirmedPosition;
    const row = scene.potatoRows.find(candidate =>
        isWithinPickupRange(position, candidate.position),
    );
    potatoLabel.hidden = row === undefined || lifeState !== 'alive' || !scene.canSee(row.position);
    if (!potatoLabel.hidden && row !== undefined) {
        const reason = potatoHarvestReason({
            readyAtWorldMs: row.readyAtWorldMs,
            worldTimeMs: confirmedWorldTimeMs,
            items: inventoryItems,
        });
        const message = `${row.name} · ${reason ?? 'E — собрать картофель'}`;
        if (potatoLabel.textContent !== message) potatoLabel.textContent = message;
    }

    deadwoodLabel.hidden =
        !isAtDeadwood(confirmedPosition) ||
        lifeState !== 'alive' ||
        !scene.canSee(deadwood.position);
    if (!deadwoodLabel.hidden) {
        const message =
            pile?.isChopping === true
                ? 'Заготовка дров… · E — прервать'
                : (choppingReason() ?? 'Валежник · E — заготовить дрова');
        if (deadwoodLabel.textContent !== message) deadwoodLabel.textContent = message;
    }

    sawmillLabel.hidden =
        !isAtSawmill(position) || lifeState !== 'alive' || !scene.canSee(sawmill.position);
    if (!sawmillLabel.hidden) {
        const message = `Лесопилка · E — ручная пила · Досок в рюкзаке: ${String(carriedPlanks().length)}`;
        if (sawmillLabel.textContent !== message) sawmillLabel.textContent = message;
    }

    const hearth = localHearth(confirmedPosition);
    const isNear =
        lastMovement?.workshop !== undefined &&
        isWithinPickupRange(confirmedPosition, hearth.position);
    const isWarm = isWarmedByHearth({
        walls: scene.baseWalls,
        workshop: lastMovement?.workshop,
        position: confirmedPosition,
        worldTimeMs: confirmedWorldTimeMs,
    });
    hearthLabel.hidden = lifeState !== 'alive' || (!isWarm && !isNear);
    if (!hearthLabel.hidden) {
        const message =
            hearthReason(hearth.hearthUntilWorldMs) ?? 'Очаг · E — разжечь одной связкой';
        if (hearthLabel.textContent !== message) hearthLabel.textContent = message;
    }

    const ground =
        receivedGroundItem !== null && scene.canSee(receivedGroundItem.position)
            ? receivedGroundItem
            : null;
    updateNearby({
        ground,
        corpses: corpses.filter(corpse => scene.canSee(corpse.position)),
        worldTimeMs: confirmedWorldTimeMs,
        storage: storage !== null && scene.canSee(storage.position) ? storage : null,
        position: confirmedPosition,
        inventory: inventoryItems,
        life: lifeState,
    });
};
const worldContext = createWorldContext({
    panel: worldContextPanel,
    title: worldContextTarget,
    action: worldContextAction,
    reason: worldContextReason,
    playfield: container,
    onRepair: target => {
        connection.repairFence({ ...target, ...baseFields() });
    },
    onDismantle: target => {
        connection.dismantleBase(target);
    },
    onChangeRack: target => {
        connection.changeYardHearth(target);
    },
    onBuildRoof: target => {
        connection.buildRoof(target);
    },
    getTargets: () => {
        const position = confirmedPosition;
        if (position === null || lifeState !== 'alive' || !hasPickupSnapshot) return [];

        const targets: (WorldContextSource & {
            readonly position: WorldPosition;
            readonly label: string;
            readonly item: GroundItem | null;
        })[] = corpses.map(corpse => ({
            kind: 'corpse',
            id: corpse.corpseId,
            position: corpse.position,
            label: 'Тело',
            item: null,
        }));
        targets.push({
            kind: 'read-tower-map',
            id: fireTower.id,
            position: fireTower.position,
            label: 'Схема окрестностей',
            item: null,
        });
        if (scene.canBuildTowerCache && baseRevision !== undefined) {
            const plankIds = carriedPlanks()
                .slice(0, towerCache.planks)
                .map(board => board.itemId);

            targets.push({
                kind: 'build-tower-cache',
                id: `${towerCache.id}:${String(baseRevision)}:${plankIds.join(',')}`,
                command: {
                    type: 'build-tower-cache',
                    siteId: fireTower.id,
                    plankIds,
                    baseRevision,
                },
                position: towerCache.position,
                label: `${towerCache.name} · ${String(towerCache.capacity)} места для еды и воды`,
                item: null,
            });
        }

        if (typeof scene.stationGutterId === 'string') {
            targets.push({
                kind: 'remove-gutter',
                id: scene.stationGutterId,
                position: freightStation.gutter,
                label: gutterInfo.label,
                item: null,
            });
        }

        if (typeof scene.foresterRackId === 'string') {
            targets.push({
                kind: 'take-drying-rack',
                id: scene.foresterRackId,
                position: foresterHouse.rack,
                label: rackInfo.label,
                item: null,
            });
        }

        const ground = receivedGroundItem;
        if (ground !== null) {
            targets.push({
                kind: 'ground',
                id: ground.itemId,
                position: ground.position,
                label: itemDisplayName(ground),
                item: ground,
            });
        }

        if (storage !== null) {
            const walls = scene.baseWalls;
            const dismantling =
                storage.storageId === supplyChest.id && walls?.chest
                    ? dismantlingAction({
                          walls,
                          section: 'chest',
                          baseRevision,
                          items: inventoryItems,
                      })
                    : undefined;

            targets.push({
                kind: 'storage',
                dismantling,
                id: storage.storageId,
                position: storage.position,
                label: storageName(storage.storageId),
                item: null,
            });
        }

        for (const row of scene.potatoRows) {
            targets.push({
                kind: 'harvest-potato',
                id: `${row.id}:${String(row.readyAtWorldMs)}`,
                itemId: row.id,
                revision: row.readyAtWorldMs,
                position: row.position,
                label: `${row.name} · ${String(itemDefinitions.potato.weightGrams)} г`,
                item: null,
            });
        }

        if (pile !== undefined) {
            targets.push({
                kind: pile.isChopping ? 'cancel-chopping' : 'chop-firewood',
                id: String(pile.readyAtWorldMs),
                position: deadwood.position,
                label: deadwood.name,
                item: null,
            });
        }

        if (scene.hasSawmill) {
            const walls = scene.baseWalls;
            if (walls !== undefined && walls.siteId === scene.foundationSiteId) {
                const boards = carriedPlanks();
                const plankId = boards[0]?.itemId;
                const rest = lastHealth?.rest;
                const yard = {
                    walls,
                    baseRevision,
                    items: inventoryItems,
                    worldTimeMs: confirmedWorldTimeMs,
                };
                targets.push(
                    ...yardActions({
                        ...yard,
                        ignitionReason: hearthReason(walls.yard?.hearthUntilWorldMs ?? 0),
                    }),
                );
                const rainTarget = roofRainTarget(yard);
                if (rainTarget !== undefined) targets.push({ ...rainTarget, item: null });

                const plotTarget = potatoBedTarget(yard);
                if (plotTarget !== undefined) targets.push({ ...plotTarget, item: null });

                const bed = bedAction({
                    walls,
                    boards,
                    baseRevision,
                    items: inventoryItems,
                    isBedOccupied: rest?.state === 'resting' && rest.sleep === true,
                });
                if (bed !== undefined) targets.push({ ...bed, item: null });

                if (walls.chest === null && baseRevision !== undefined) {
                    const site = baseSites.find(candidate => candidate.id === walls.siteId);
                    const plankIds = boards.slice(0, supplyChest.planks).map(board => board.itemId);
                    for (const { side, position } of site?.chestSlots ?? []) {
                        const direction = side === 'west' ? 'Запад' : 'Восток';

                        targets.push({
                            kind: 'build-chest',
                            id: `${walls.siteId}:${side}:${String(baseRevision)}:${plankIds.join(',')}`,
                            command: {
                                type: 'build-chest',
                                siteId: walls.siteId,
                                slot: side,
                                baseRevision,
                                plankIds,
                            },
                            position,
                            label: `${direction} · Сундук на ${String(supplyChest.capacity)} предмета`,
                            item: null,
                        });
                    }
                }

                for (const section of nearbyWallSections(walls, position, 'inspect')) {
                    const noiseRadiusMeters = walls.constructionNoiseRadiusMeters;
                    const repair = fenceRepair({ walls, section, plankId });
                    const dismantling = dismantlingAction({
                        walls,
                        section,
                        baseRevision,
                        items: inventoryItems,
                    });
                    if (section.isEntrance) {
                        const { gate, siteId } = walls;
                        const itemId = gate?.itemId ?? plankId;
                        const revision = gate?.revision ?? 0;
                        const isOpen = gate?.isOpen === true;
                        const toggle = isOpen ? 'close-gate' : 'open-gate';
                        const state = isOpen ? 'открыта' : 'закрыта';

                        targets.push({
                            kind: gate === null ? 'build-gate' : toggle,
                            noiseRadiusMeters,
                            repair,
                            dismantling,
                            roof: roofAssembly({ walls, baseRevision, boards }),
                            id: `${siteId}:${section.id}:${itemId ?? ''}:${String(revision)}:${String(walls.hasRoof)}`,
                            siteId,
                            sectionId: section.id,
                            itemId,
                            revision,
                            position: section.position,
                            label:
                                gate === null
                                    ? `Южный вход · ${String(plankWeightGrams)} г`
                                    : `Калитка · ${state}${fenceCondition(walls.health?.['gate'])}`,
                            item: null,
                        });
                        continue;
                    }

                    const health = walls.health?.[section.id];
                    if (health !== undefined) {
                        targets.push({
                            kind: 'inspect-wall',
                            noiseRadiusMeters,
                            repair,
                            dismantling,
                            id: `${walls.siteId}:${section.id}`,
                            position: section.position,
                            label: wallTitle(section, health),
                            item: null,
                        });
                        continue;
                    }

                    targets.push({
                        kind: 'build-wall',
                        noiseRadiusMeters,
                        id: `${walls.siteId}:${section.id}:${plankId ?? ''}`,
                        siteId: walls.siteId,
                        sectionId: section.id,
                        itemId: plankId,
                        position: section.position,
                        label: wallTitle(section),
                        item: null,
                    });
                }
            }

            const site = nearbyBaseSite(position);
            if (
                site !== undefined &&
                site.id !== scene.foundationSiteId &&
                scene.previewSite === undefined
            ) {
                // In an exact tie with a body, E can inspect the stake, then open the body.
                targets.unshift({
                    kind: 'inspect-site',
                    site,
                    id: site.id,
                    position: site.position,
                    label: site.name,
                    item: null,
                });
            }

            const itemId = firewoodId();
            targets.push({
                kind: 'saw-firewood',
                id: itemId ?? sawmill.id,
                itemId,
                position: sawmill.position,
                label: sawmillRecipe,
                item: null,
            });
        }

        const workshop = lastMovement?.workshop;
        if (workshop !== undefined) {
            const revision = workshop.hearthUntilWorldMs ?? 0;
            const itemId = firewoodId();
            targets.push({
                kind: 'light-hearth',
                id: `${String(revision)}:${itemId ?? ''}`,
                revision,
                itemId,
                position: workshopHearth.position,
                label: workshopHearth.name,
                item: null,
            });
            targets.push({
                kind: workshop.windowOpen ? 'close-window' : 'open-window',
                id: String(workshop.windowRevision),
                position: workshopWindow.position,
                label: workshop.windowOpen ? 'Окно мастерской открыто' : 'Окно мастерской закрыто',
                item: null,
            });
            const doorStatus = workshop.doorOpen ? 'открыта' : 'закрыта';
            const doorLabel =
                workshop.doorHealth === 0
                    ? 'Дверь разрушена'
                    : `Дверь мастерской ${doorStatus} · Прочность ${String(workshop.doorHealth)}/${String(workshopDoor.maxHealth)}`;
            targets.push({
                kind: workshop.doorOpen ? 'close-door' : 'open-door',
                id: String(workshop.doorRevision),
                position: workshopDoor.position,
                label: doorLabel,
                item: null,
            });
        }

        if (lastHealth?.rest !== undefined) {
            targets.push({
                kind: 'bed',
                id: sleepingBag.id,
                position: sleepingBag.position,
                label: `Спальник · ${sleepDuration}`,
                item: null,
            });
            targets.push({
                kind: 'bench',
                id: workshopBench.id,
                position: workshopBench.position,
                label: 'Скамья у мастерской',
                item: null,
            });
        }

        return targets.flatMap(({ position: target, item, ...source }) => {
            const isDoor = source.kind === 'open-door' || source.kind === 'close-door';
            const isWindow = source.kind === 'open-window' || source.kind === 'close-window';
            const needsReach = !isDoor && !isWindow && !isInstalledFence(source.kind);
            if (!isWithinPickupRange(position, target)) return [];
            if (needsReach && !canReachLoot(position, target)) return [];

            const point = scene.getContextScreenPoint(target, source.kind);
            if (point === null) return [];

            let secondary: WorkshopAction['action'] | undefined;
            if (workshop !== undefined) {
                if (isDoor) secondary = barricadeAction(workshop, position);
                if (isWindow)
                    secondary = workshop.curtainClosed === true ? 'open-curtain' : 'close-curtain';
            }

            let reason: string | null = null;
            if (item !== null) {
                reason = getPickupReason(
                    { position, life: lifeState, inventory: inventoryItems },
                    target,
                    item,
                    canReachLoot,
                );
            } else if (source.kind === 'remove-gutter') {
                reason = gutterInfo.reason(inventoryItems, source.id);
            } else if (source.kind === 'take-drying-rack') {
                reason = rackInfo.reason(inventoryItems, source.id);
            } else if (source.kind === 'read-tower-map') {
                if (!scene.canReadTowerMap()) reason = 'Направьте фонарь (L) на схему у вышки.';
            } else if (source.kind === 'harvest-potato') {
                reason = potatoHarvestReason({
                    readyAtWorldMs: source.revision,
                    worldTimeMs: confirmedWorldTimeMs,
                    items: inventoryItems,
                });
                const isGrowing = source.revision > confirmedWorldTimeMs;
                if (isGrowing && reason !== null)
                    reason = `Часть клубней осталась в земле. ${reason}`;
            } else if (source.kind === 'chop-firewood') {
                reason = choppingReason();
            } else if (source.kind === 'saw-firewood') {
                reason = sawingReason(source.itemId);
            } else if (
                source.kind === 'potato-bed' ||
                source.kind === 'roof-rain' ||
                source.kind === 'build-bed' ||
                source.kind === 'gather-stones' ||
                source.kind === 'build-hearth' ||
                source.kind === 'light-yard-hearth'
            ) {
                reason = source.blockedReason;
            } else if (source.kind === 'build-tower-cache') {
                if (source.command.plankIds.length < towerCache.planks)
                    reason = `Для тайника нужны ${String(towerCache.planks)} доски в рюкзаке.`;
            } else if (source.kind === 'build-chest') {
                if (source.command.plankIds.length < supplyChest.planks)
                    reason = `Для сундука нужны ${String(supplyChest.planks)} доски в рюкзаке.`;
            } else if (
                source.kind === 'build-wall' ||
                source.kind === 'build-gate' ||
                source.kind === 'close-gate'
            ) {
                if (blockedSectionIds?.includes(source.sectionId) === true)
                    reason =
                        source.kind === 'build-wall'
                            ? 'Место занято. Освободите полосу для стены.'
                            : 'Проём занят. Освободите проход.';
                else if (source.itemId === undefined)
                    reason =
                        source.kind === 'build-gate'
                            ? 'Нужна 1 доска в рюкзаке для установки калитки.'
                            : 'Нужна 1 доска в рюкзаке.';
            } else if (source.kind === 'light-hearth') {
                reason = hearthReason(source.revision);
            } else if (isDoor && workshop?.doorHealth === 0) {
                reason = 'Проход свободен. Закрыть дверь нельзя.';
            } else if (isDoor && (workshop?.barricadeHealth ?? 0) > 0) {
                reason = `Баррикада ${String(workshop?.barricadeHealth)}/${String(workshopDoor.barricadeHealth)}. Снимается изнутри.`;
            } else if (source.kind === 'close-door' && lastMovement?.doorOccupied === true) {
                reason = 'Проём занят. Освободите проход.';
            } else if (source.kind === 'bed') {
                if (source.blockedReason !== undefined && source.blockedReason !== null)
                    reason = source.blockedReason;
                else if (lastHealth?.rest?.state === 'resting') reason = 'Отдых уже идёт.';
                else if ((lastHealth?.combatTicks ?? 0) > 0) reason = 'В бою уснуть нельзя.';
                else if ((lastHealth?.needs?.fatigueMs ?? 0) < restSettings.sleepThresholdMs)
                    reason = 'Для сна нужно 12 игровых часов усталости.';
            } else if (source.kind === 'bench') {
                const fatigueMs = lastHealth?.needs?.fatigueMs ?? 0;
                if (lastHealth?.rest?.state === 'resting') reason = 'Передышка уже идёт.';
                else if (fatigueMs <= restSettings.restedFatigueMs)
                    reason = 'Передышка доступна после 14 игровых часов усталости.';
            }

            return [
                {
                    ...point,
                    ...source,
                    secondary,
                    climb: lastMovement?.climb,
                    distance: Math.hypot(
                        target.xMeters - position.xMeters,
                        target.yMeters - position.yMeters,
                    ),
                    reason,
                },
            ];
        });
    },
    onAction: source => {
        const { kind, id } = source;
        if (kind === 'inspect-wall') return;

        if (kind === 'read-tower-map') {
            visitedMap.readTowerMap();
            if (mapPanel.hidden !== false) mapToggle.click();
            mapTower.focus();

            return;
        }

        if (kind === 'remove-gutter') connection.removeGutter(id);
        else if (kind === 'take-drying-rack') connection.takeDryingRack(id);
        else if (kind === 'ground') lootDrag.request(id);
        else if (kind === 'corpse' || kind === 'storage') nearbyUi.focusGroup({ kind, id });
        else if (kind === 'build-tower-cache') connection.buildTowerCache(source.command);
        else if (kind === 'build-chest') connection.buildChest(source.command);
        else if (
            kind === 'gather-stones' ||
            kind === 'build-hearth' ||
            kind === 'light-yard-hearth'
        )
            connection.changeYardHearth(source.command);
        else if (kind === 'roof-rain') {
            if (source.command !== null) connection.changeRoofRain(source.command);
        } else if (kind === 'potato-bed') {
            if (source.command !== null) connection.changePotatoBed(source.command);
            else if (inventoryPanel.hidden !== false) inventoryToggle.click();
            else inventoryPanel.focus();
        } else if (kind === 'build-bed') connection.buildBed(source.command);
        else if (kind === 'bed') connection.sendRest('sleep', source.base);
        else if (kind === 'bench') connection.sendRest('rest-at-bench');
        else if (kind === 'cancel-chopping') connection.sendRest('cancel-chopping');
        else if (kind === 'chop-firewood') {
            if (hands?.kind === 'axe')
                connection.chopFirewood({ itemId: hands.itemId, readyAtWorldMs: Number(id) });
        } else if (kind === 'inspect-site') {
            scene.previewSite = source.site;
            previewTitle.textContent = `${source.site.name} · Один дом на мир`;
            previewPanel.hidden = false;
            updatePreview();
        } else if (kind === 'build-wall') {
            const { siteId, sectionId, itemId } = source;
            if (itemId !== undefined)
                connection.buildWall({ siteId, sectionId, itemId, ...baseFields() });
        } else if (kind === 'build-gate' || kind === 'open-gate' || kind === 'close-gate') {
            const { siteId, itemId, revision } = source;
            if (itemId !== undefined)
                connection.changeGate({ type: kind, siteId, itemId, revision, ...baseFields() });
        } else if (kind === 'saw-firewood') {
            if (source.itemId !== undefined) connection.sawFirewood(source.itemId);
        } else if (kind === 'harvest-potato') {
            connection.harvestPotato({ itemId: source.itemId, revision: source.revision });
        } else if (kind === 'light-hearth') {
            const { itemId, revision } = source;
            if (itemId !== undefined) connection.lightHearth({ itemId, revision });
        } else {
            if (kind === 'climb-in' || kind === 'climb-out') input.reset();
            connection.sendWorkshop({ action: kind, revision: Number(id) });
        }
    },
});
const messages = {
    connecting: 'Подключение к локальному миру…',
    disconnected: 'Связь с хостом потеряна.',
    error: 'Не удалось подключиться к миру. Проверьте сервер хоста; для кооператива откройте действующее приглашение.',
};
const input = createMovementInputController(
    (direction, modifiers) => {
        connection.sendMovement(direction, modifiers);
    },
    {
        onIntentChange: intent => {
            prediction.setIntent(intent, performance.now());
        },
        sendTarget: (target, modifiers) => {
            connection.sendTarget(target, modifiers);
        },
        onTargetChange: target => {
            scene.setDestination(target);
        },
    },
);
const worldHud = createWorldHud({
    summary: worldSummary,
    time: worldTime,
    daylight: daylightLabel,
    weather: weatherLabel,
    waiting: worldClockStatus,
    onFocus: input.reset,
});
const updateWorldTime = (worldTimeMs?: number): void => {
    const previous = confirmedWorldTimeMs;
    confirmedWorldTimeMs = worldTimeMs ?? 0;
    const expired = inventoryItems.some(
        item =>
            'harvestedAtWorldMs' in item &&
            isFoodSpoiled(item, previous) !== isFoodSpoiled(item, confirmedWorldTimeMs),
    );
    if (expired) inventoryUi.update(inventoryItems, lifeState === 'alive');

    const state =
        worldTimeMs === undefined
            ? null
            : {
                  worldTimeMs,
                  phase: getDaylightPhase(worldTimeMs),
                  weather: getWorldWeather(worldTimeMs),
              };
    scene.setDaylightPhase(state?.phase ?? null);
    scene.setWeather(state?.weather ?? null, worldTimeMs ?? 0);
    worldHud.setState(state);
};
const fullscreen = createFullscreenControls({
    container: shell,
    button: fullscreenButton,
    message: fullscreenMessage,
    onChange: () => {
        input.reset();
        game.scale.getParentBounds();
        game.scale.refresh();
    },
});
const visitedMap = createVisitedMap({
    viewport: mapViewport,
    coordinates: mapPosition,
    landmarks: mapLandmarks,
    towerMap: mapTower,
    bearingSelect: mapBearing,
    bearingHelp: mapBearingHelp,
    hikeArrow,
    zoomIn: mapZoomIn,
    zoomOut: mapZoomOut,
    centerPlayer: mapCenter,
    centerHome: mapHome,
    homePin: mapHomePin,
    homeGuide: mapHomeGuide,
    markerForm: mapMarkers,
    host: window.location.origin,
});
const nearbyAnchor = document.createComment('nearby panel position');
nearbyPanel.before(nearbyAnchor);
const controlPanels = createControlPanels({
    shell,
    playfield: container,
    panels: [
        {
            element: inventoryPanel,
            button: inventoryToggle,
            shortcut: 'KeyI',
            onVisibilityChange: isOpen => {
                if (isOpen) inventoryPanel.append(nearbyPanel);
                else nearbyAnchor.after(nearbyPanel);
                updateNearbyVisibility();
                lootDrag.sync();
            },
            onEscape: inventoryUi.dismissContextMenu,
        },
        { element: equipmentPanel, button: equipmentToggle, shortcut: 'KeyQ' },
        { element: healthPanel, button: healthToggle, shortcut: 'KeyH' },
        { element: journalPanel, button: journalToggle, shortcut: 'KeyJ' },
        {
            element: mapPanel,
            button: mapToggle,
            shortcut: 'KeyM',
            onVisibilityChange: visitedMap.setOpen,
        },
        {
            element: actionsPanel,
            button: actionsToggle,
            onVisibilityChange: () => {
                updateNearbyVisibility();
            },
        },
        { element: settingsPanel, button: settingsToggle },
        { element: helpPanel, button: helpToggle },
    ],
    protectedRegions: [nearbyPanel, worldContextPanel, previewPanel],
    dismissOverlay: () =>
        worldContext.close() || (!controlScroll.contains(document.activeElement) && closePreview()),
    resetInput: input.reset,
});
scene.onVisibilityChange = controlPanels.preserveFocus(updatePickup);
scene.onVisibilityFrame = worldContext.update;
const gameResize = new ResizeObserver(() => {
    game.scale.getParentBounds();
    game.scale.refresh();
});
gameResize.observe(container);
scene.onMove = position => {
    input.moveTo(position);
};
let otherPlayers: readonly PlayerMovementState[] = [];
scene.onFrame = () => {
    const player = prediction.sample(performance.now());
    scene.setPlayer(player);
    const movement =
        player === null
            ? 'Режим: —'
            : `${player.isSneaking ? 'Скрытность' : 'Обычный режим'} · Шум: ${String(player.noiseRadiusMeters)} м`;
    if (movementLabel.textContent !== movement) movementLabel.textContent = movement;
};
const connection = createWorldConnection(
    window.location.origin,
    controlPanels.preserveFocus(state => {
        status.dataset['status'] = state.status;
        reconnect.disabled = state.status === 'connecting' || state.status === 'connected';
        input.setEnabled(state.status === 'connected' && lifeState === 'alive');

        if (state.status === 'connected') {
            const { snapshot } = state;
            lastMovement = snapshot;
            scene.workshop = snapshot.workshop;
            scene.baseWalls = snapshot.baseWalls;
            characterHud.setMovement(snapshot.player);
            updateWorldTime(snapshot.worldTimeMs);
            prediction.accept(snapshot, performance.now());
            confirmedPosition = snapshot.player.position;
            visitedMap.accept(snapshot, visitedPoint(confirmedPosition));
            updateFlashlight();
            updatePickup();
            otherPlayers = snapshot.otherPlayers;
            input.updatePosition(snapshot.player.position);
            const { xMeters, yMeters } = snapshot.player.position;
            status.dataset['worldId'] = snapshot.worldId;
            status.dataset['playerId'] = snapshot.player.playerId;
            status.dataset['xMeters'] = String(xMeters);
            status.dataset['yMeters'] = String(yMeters);
            status.dataset['tick'] = String(snapshot.tick);
            status.dataset['stamina'] = String(snapshot.player.stamina);
            status.dataset['exhausted'] = String(snapshot.player.isExhausted);
            status.dataset['sneaking'] = String(snapshot.player.isSneaking);
            status.dataset['noiseRadius'] = String(snapshot.player.noiseRadiusMeters);
            status.dataset['ack'] = String(snapshot.lastProcessedInputSequence);
            if (status.textContent !== 'Мир подключён.') status.textContent = 'Мир подключён.';
            const details = `Позиция: ${xMeters.toFixed(2)}, ${yMeters.toFixed(2)} м. Персонажей: ${String(snapshot.otherPlayers.length + 1)}.`;
            if (connectionDetails.textContent !== details) connectionDetails.textContent = details;
            scene.setPlayers(prediction.sample(performance.now()), otherPlayers);
            status.dataset['playerCount'] = String(snapshot.otherPlayers.length + 1);

            return;
        }

        updateWorldTime();
        profileUi.update(null);
        journal.disconnect();
        visitedMap.disconnect();
        lastHealth = null;
        updateRestHud();
        lifeState = null;
        worldContext.close();
        closePreview();
        scene.setAlive(false);
        lifeRevision = null;
        lastMovement = null;
        scene.workshop = undefined;
        scene.baseWalls = undefined;
        respawnButton.disabled = true;
        deathScreen.hidden = true;
        prediction.reset();
        health.value = 0;
        healthLabel.textContent = 'Здоровье: —';
        characterHud.reset();
        equipmentHud.reset();
        ammoLabel.textContent = 'Патроны: —';
        hasPickupSnapshot = false;
        lootDrag.reset();
        receivedGroundItem = null;
        corpses = [];
        scene.setCorpses([]);
        isTapRunning = undefined;
        rainServings = 0;
        storage = null;
        scene.setStorage(null);
        confirmedPosition = null;
        updateFlashlight();
        inventory.textContent = 'Контейнер: —';
        equipmentWeight.textContent = 'Вес снаряжения: —';
        restockLabel.textContent = 'Пополнение рядом: —';
        delete restockLabel.dataset['pointId'];
        delete restockLabel.dataset['readyAtWorldMs'];
        updateNearby(null);
        inventoryItems = [];
        plot = undefined;
        scene.gardenCrop = undefined;
        scene.potatoRows = [];
        potatoLabel.hidden = true;
        pile = undefined;
        scene.deadwoodReadyAtWorldMs = undefined;
        deadwoodLabel.hidden = true;
        scene.canBuildTowerCache = false;
        scene.stationGutterId = undefined;
        scene.foresterRackId = undefined;
        scene.setStationAlarm(undefined);
        stationCans.pause();
        scene.hasSawmill = false;
        scene.foundationSiteId = undefined;
        blockedSiteId = undefined;
        blockedSectionIds = undefined;
        baseRevision = undefined;
        sawmillLabel.hidden = true;
        springLabel.hidden = true;
        hearthLabel.hidden = true;
        plotLabel.hidden = true;
        harvestButton.hidden = true;
        cookingItem = undefined;
        cancelCooking.hidden = true;
        cancelCooking.disabled = true;
        repairingClubId = undefined;
        cancelRepair.hidden = true;
        cancelRepair.disabled = true;
        isBleeding = false;
        updateBandage();
        hands = null;
        unequip.disabled = true;
        inventoryUi.update(null);
        scene.setGroundItem(null);
        scene.setZombies([]);
        for (const { button } of equipmentButtons) {
            button.disabled = true;
            button.setAttribute('aria-pressed', 'false');
        }
        attack.disabled = true;
        reload = null;
        updateFirearm();
        scene.setWeapon(null);
        weaponLabel.textContent = 'Оружие: —';
        weaponStats.textContent = 'Характеристики: —';
        otherPlayers = [];
        delete status.dataset['worldId'];
        delete status.dataset['playerId'];
        delete status.dataset['xMeters'];
        delete status.dataset['yMeters'];
        delete status.dataset['tick'];
        delete status.dataset['stamina'];
        delete status.dataset['exhausted'];
        delete status.dataset['sneaking'];
        delete status.dataset['noiseRadius'];
        delete status.dataset['ack'];
        delete status.dataset['playerCount'];
        scene.setPlayers(null, []);
        status.textContent = messages[state.status];
        connectionDetails.textContent = 'Позиция: —';
    }),
    command => {
        prediction.recordSent(command, performance.now());
    },
    controlPanels.preserveFocus(snapshot => {
        hasPickupSnapshot = true;
        corpses = snapshot.corpses ?? [];
        scene.setCorpses(corpses);
        isTapRunning = snapshot.isTapRunning;
        rainServings = snapshot.rainServings ?? 0;
        storage = snapshot.storage ?? null;
        scene.setStorage(storage);
        receivedGroundItem = snapshot.groundItem;
        scene.setGroundItem(receivedGroundItem);
        inventory.textContent = `Контейнер: предметов ${String(snapshot.items.length)}`;
        inventoryItems = snapshot.items;
        pile = snapshot.deadwood;
        scene.canBuildTowerCache = snapshot.canBuildTowerCache === true;
        scene.stationGutterId = snapshot.stationGutterId;
        scene.foresterRackId = snapshot.foresterRackId;
        scene.setStationAlarm(snapshot.stationAlarm);
        if (snapshot.stationAlarm === 'armed' && stationCans.preload === 'none')
            stationCans.preload = 'auto';

        if (snapshot.stationAlarm === 'ringing') {
            stationCans.currentTime = 0;
            stationCans.play().catch(() => {
                // Browsers can block playback in a background tab. The scene also captions the ring.
            });
        }

        scene.hasSawmill = snapshot.hasSawmill === true;
        scene.foundationSiteId = snapshot.foundationSiteId;
        blockedSiteId = snapshot.blockedSiteId;
        blockedSectionIds = snapshot.blockedSectionIds;
        baseRevision = snapshot.baseRevision;
        scene.deadwoodReadyAtWorldMs = pile?.readyAtWorldMs;
        scene.gardenCrop = snapshot.gardenCrop;
        scene.potatoRows = readPotatoRows(snapshot.potatoRows);
        cropId = snapshot.gardenCrop?.itemId ?? garden.seeds.itemId;
        plot =
            snapshot.gardenStatus === undefined
                ? undefined
                : (snapshot.gardenCrop?.status ?? snapshot.gardenStatus);
        plotLabel.hidden = plot === undefined;
        harvestButton.hidden = plot !== 'ready';
        if (plot !== undefined) {
            const isFull =
                plot === 'ready' &&
                findInventorySpace({
                    items: inventoryItems,
                    item: {
                        kind: 'tomato',
                        itemId: cropId,
                        harvestedAtWorldMs: confirmedWorldTimeMs,
                    },
                }) === null;
            harvestButton.disabled = isFull;
            const isRegrowth = cropId !== garden.seeds.itemId;
            const isDry = plot === 'dry';
            let label = plotLabels[plot];
            if (isRegrowth && isDry) label = 'Грядка · полейте куст для нового урожая';
            if (isFull) label = 'Грядка · освободите место для томата';

            if (plotLabel.textContent !== label) plotLabel.textContent = label;
        }
        if (cookingItem?.itemId !== snapshot.cookingId) {
            cookingItem = inventoryItems.find(item => item.itemId === snapshot.cookingId);
            if (cookingItem?.kind === 'tomato') cancelCooking.textContent = 'Прервать сушку';
            else if (cookingItem?.kind === 'waterBottle')
                cancelCooking.textContent = 'Прервать кипячение';
            else cancelCooking.textContent = 'Прервать готовку';
        }

        cancelCooking.hidden = cookingItem === undefined;
        cancelCooking.disabled = cookingItem === undefined || lifeState !== 'alive';
        repairingClubId = snapshot.repairingClubId;
        cancelRepair.hidden = repairingClubId === undefined;
        cancelRepair.disabled = repairingClubId === undefined || lifeState !== 'alive';
        const restock = snapshot.restocks?.[0];
        if (restock === undefined) {
            restockLabel.textContent = 'Пополнение рядом: —';
            delete restockLabel.dataset['pointId'];
            delete restockLabel.dataset['readyAtWorldMs'];
        } else {
            restockLabel.textContent = `Срок пополнения · ${itemDefinitions[restock.kind].name}: ${formatWorldTime(restock.readyAtWorldMs)}`;
            restockLabel.dataset['pointId'] = restock.pointId;
            restockLabel.dataset['readyAtWorldMs'] = String(restock.readyAtWorldMs);
        }
        updateBandage();
        hands = snapshot.hands;
        equipmentHud.acceptEquipment(snapshot);
        const weightGrams = equipmentWeightGrams({ items: snapshot.items, hands });
        equipmentWeight.textContent = `Вес снаряжения: ${String(weightGrams)} г (сетка, руки и боезапас)`;
        updateFirearm();
        ammoLabel.textContent =
            hands?.kind === 'pistol'
                ? `Патроны: ${String(hands.rounds)}/${String(hands.magazineCapacity)}`
                : 'Патроны: —';
        const hasSpace =
            hands === null || findInventorySpace({ items: inventoryItems, item: hands }) !== null;
        unequip.disabled = hands === null || !hasSpace || health.value <= 0;
        unequip.title = hasSpace
            ? 'Перенести предмет из рук в свободную ячейку'
            : 'Недостаточно места в сетке';
        inventoryUi.update(snapshot.items, lifeState === 'alive');
        updatePickup();
        lootDrag.accept(snapshot);
        journal.acceptInventory(snapshot);
    }),
    snapshot => {
        scene.setZombies(snapshot.zombies);
    },
    controlPanels.preserveFocus(snapshot => {
        const nextLife = snapshot.lifeRevision ?? 0;
        if (lifeRevision !== null && nextLife !== lifeRevision) {
            closePreview();
            input.reset();
            prediction.reset();
            if (lastMovement !== null) prediction.accept(lastMovement, performance.now());
            scene.setDestination(null);
        }
        lifeRevision = nextLife;
        health.dataset['lifeRevision'] = String(nextLife);
        lifeState = snapshot.lifeState;
        lastHealth = snapshot;
        updateRestHud(snapshot.rest);
        journal.acceptHealth(snapshot);
        equipmentHud.acceptLife(snapshot);
        const isAlive = lifeState === 'alive';
        scene.setAlive(isAlive);
        updateFlashlight();
        deathScreen.hidden = isAlive;
        respawnButton.disabled = isAlive;
        input.setEnabled(isAlive);

        if (!isAlive) reload = null;

        if (!isAlive) {
            worldContext.close();
            prediction.suspend();
            scene.setDestination(null);
            scene.setWeapon(null);
            unequip.disabled = true;
            cancelRepair.disabled = true;

            for (const { button } of equipmentButtons) button.disabled = true;
        }

        isBleeding = snapshot.bleedingTicks > 0;
        inventoryUi.update(inventoryItems, isAlive);
        updatePickup();
        attack.disabled = attack.disabled || snapshot.health <= 0;
        updateFirearm();
        characterHud.setHealth({
            isBleeding,
            combatTicks: isAlive ? snapshot.combatTicks : 0,
            thirstMs: isAlive ? snapshot.needs?.thirstMs : undefined,
            hungerMs: isAlive ? snapshot.needs?.hungerMs : undefined,
            fatigueMs: isAlive ? snapshot.needs?.fatigueMs : undefined,
            wetnessMs: isAlive ? snapshot.needs?.wetnessMs : undefined,
            coldMs: isAlive ? snapshot.needs?.coldMs : undefined,
        });
        health.max = snapshot.maxHealth;
        health.value = snapshot.health;
        updateBandage();
        healthLabel.textContent = `Здоровье: ${String(snapshot.health)} / ${String(snapshot.maxHealth)}`;
    }),
    controlPanels.preserveFocus(snapshot => {
        scene.setWeapon(lifeState === 'alive' ? snapshot.weapon : null);
        const isEquipped = isMeleeWeaponId(snapshot.weapon);
        for (const { weapon, button } of equipmentButtons) {
            const isSelected = snapshot.weapon === weapon;
            const isAvailable = inventoryItems.some(item => item.kind === weapon);
            button.disabled = !isAvailable || health.value <= 0;
            button.setAttribute('aria-pressed', String(isSelected));
        }
        const isBroken = hands?.kind === 'club' && hands.durability === 0;
        attack.disabled = !isEquipped || health.value <= 0 || isBroken;
        const definition = snapshot.weapon === null ? null : weaponDefinitions[snapshot.weapon];
        weaponLabel.textContent =
            definition === null ? 'Оружие: в руках пусто' : `Оружие: ${definition.name}`;
        const formatNumber = (value: number): string => value.toLocaleString('ru-RU');
        weaponStats.textContent =
            definition === null
                ? 'Экипируйте оружие из сетки.'
                : `Урон: ${String(definition.damage)} · Дальность: ${formatNumber(definition.rangeMeters)} м · Пауза: ${formatNumber(definition.cooldownTicks / movementSettings.ticksPerSecond)} с`;
        if (snapshot.weapon === 'club' && hands?.kind === 'club') {
            weaponStats.textContent +=
                ' · Прочность ' + String(clubDurability(hands)) + '/' + String(clubMaxDurability);
            if (isBroken) weaponStats.textContent += ' · Сломана';
        }
    }),
    snapshot => {
        profileUi.update(snapshot);
    },
    action => {
        if (lifeState === 'alive') scene.playAttack(action);
    },
    action => {
        if (lifeState === 'alive') scene.playShot(action);
    },
    snapshot => {
        reload = snapshot.reload;
        updateFirearm();
    },
);
const session = createWorldSession();
let connectAttempt = 0;
let isPageActive = true;
const onConnect = (): void => {
    const attempt = ++connectAttempt;
    reconnect.disabled = true;
    status.dataset['status'] = 'connecting';
    status.textContent = messages.connecting;
    session
        .ensure()
        .then(async () => {
            if (isPageActive && attempt === connectAttempt) {
                await connection.connect();
            }
        })
        .catch(() => {
            if (!isPageActive || attempt !== connectAttempt) {
                return;
            }

            status.dataset['status'] = 'error';
            status.textContent = messages.error;
            reconnect.disabled = false;
        });
};
const onPageHide = (): void => {
    closePreview();
    isPageActive = false;
    connectAttempt++;
    session.cancel();
    connection.disconnect();
};
const onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) {
        isPageActive = true;
        onConnect();
    }
};
const onUnequip = (): void => {
    if (lifeState === 'alive' && hands !== null)
        connection.sendMelee({ type: 'unequip-weapon', itemId: hands.itemId });
};
const onUseBandage = (): void => {
    const bandage = inventoryItems.find(item => item.kind === 'bandage');

    if (!bandageButton.disabled && bandage !== undefined) useInventoryBandage(bandage.itemId);
};
bandageButton.addEventListener('click', onUseBandage);
const onCancelCooking = (): void => {
    connection.sendRest('cancel-cooking');
};
cancelCooking.addEventListener('click', onCancelCooking);
const onCancelRepair = (): void => {
    connection.sendRest('cancel-repair');
};
cancelRepair.addEventListener('click', onCancelRepair);
const onTreatWound = (): void => {
    if (lastHealth?.treatingId !== undefined) {
        connection.sendRest('cancel-treatment');
        return;
    }

    const selected = panelWounds.querySelector<HTMLInputElement>('input:checked');
    if (selected === null) {
        onUseBandage();
        return;
    }

    const bandage = inventoryItems.find(item => item.kind === 'bandage');
    if (bandage !== undefined && !panelBandage.disabled)
        connection.treatWound(bandage.itemId, Number(selected.value));
};
panelWounds.addEventListener('change', updateBandage);
panelBandage.addEventListener('click', onTreatWound);
unequip.addEventListener('click', onUnequip);
const onAttack = (): void => {
    if (!attack.disabled) connection.sendMelee({ type: 'melee-attack' });
};
const onShot = (): void => {
    if (!shotButton.disabled) connection.shoot(scene.aimDirection());
};

scene.onShoot = aim => {
    if (!shotButton.disabled) connection.shoot(aim);
};

shotButton.addEventListener('click', onShot);
const onReload = (): void => {
    if (!reloadButton.disabled) connection.reloadWeapon();
};

reloadButton.addEventListener('click', onReload);
const onPlayfieldPointerDown = (event: PointerEvent): void => {
    if (event.target instanceof HTMLCanvasElement) container.focus({ preventScroll: true });
};
const onGameActionKey = (event: KeyboardEvent): void => {
    const target = event.target;

    if (target === controlScroll) {
        return;
    }

    const isEditing =
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    const isModified = event.ctrlKey || event.metaKey || event.altKey;

    if (
        event.code === 'KeyE' &&
        (target === container || target === document.body) &&
        !isModified &&
        !event.shiftKey
    ) {
        event.preventDefault();
        if (!event.repeat) worldContext.open();

        return;
    }

    if (event.code === 'KeyL' && !isEditing && !isModified) {
        event.preventDefault();
        if (!event.repeat) onFlashlight();

        return;
    }

    if (event.code === 'Space' && !isEditing && !isModified) {
        event.preventDefault();
        if (!event.repeat) onShot();

        return;
    }

    if (event.code === 'KeyR' && !isEditing && !isModified) {
        event.preventDefault();
        if (!event.repeat) onReload();

        return;
    }

    const isAttackKey =
        event.code === 'KeyF' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (isAttackKey && !isEditing) {
        event.preventDefault();
        onAttack();
    }
};
attack.addEventListener('click', onAttack);
container.addEventListener('pointerdown', onPlayfieldPointerDown);
window.addEventListener('keydown', onGameActionKey);
const onHarvest = (): void => {
    if (lifeState === 'alive' && plot === 'ready') connection.harvest(cropId);
};
harvestButton.addEventListener('click', onHarvest);
flashlightButton.addEventListener('click', onFlashlight);
const onRespawn = (): void => {
    if (lifeState === 'dead') connection.respawn();
};
respawnButton.addEventListener('click', onRespawn);
reconnect.addEventListener('click', onConnect);
const onRestControlLost = (): void => {
    if (lastHealth?.rest !== undefined) connection.sendRest('cancel-rest');
};
const onRestVisibilityChange = (): void => {
    if (document.hidden) onRestControlLost();
};
window.addEventListener('blur', onRestControlLost);
document.addEventListener('visibilitychange', onRestVisibilityChange);
window.addEventListener('pagehide', onPageHide);
window.addEventListener('pageshow', onPageShow);
onConnect();

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        isPageActive = false;
        connectAttempt++;
        session.cancel();
        gameResize.disconnect();
        fullscreen.dispose();
        interfaceScale.dispose();
        controlPanels.dispose();
        visitedMap.dispose();
        worldHud.dispose();
        input.dispose();
        profileUi.dispose();
        inventoryUi.dispose();
        worldContext.dispose();
        cancelPreview.removeEventListener('click', closePreview);
        buildButton.removeEventListener('click', onLayFoundation);
        lootDrag.dispose();
        nearbyUi.dispose();
        nearbyAnchor.remove();
        connection.dispose();
        stationCans.pause();
        for (const { button, onEquip } of equipmentButtons) {
            button.removeEventListener('click', onEquip);
            button.remove();
        }
        unequip.removeEventListener('click', onUnequip);
        bandageButton.removeEventListener('click', onUseBandage);
        panelWounds.removeEventListener('change', updateBandage);
        cancelCooking.removeEventListener('click', onCancelCooking);
        cancelRepair.removeEventListener('click', onCancelRepair);
        panelBandage.removeEventListener('click', onTreatWound);
        attack.removeEventListener('click', onAttack);
        shotButton.removeEventListener('click', onShot);
        reloadButton.removeEventListener('click', onReload);
        container.removeEventListener('pointerdown', onPlayfieldPointerDown);
        window.removeEventListener('keydown', onGameActionKey);
        harvestButton.removeEventListener('click', onHarvest);
        flashlightButton.removeEventListener('click', onFlashlight);
        respawnButton.removeEventListener('click', onRespawn);
        reconnect.removeEventListener('click', onConnect);
        window.removeEventListener('blur', onRestControlLost);
        document.removeEventListener('visibilitychange', onRestVisibilityChange);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('pageshow', onPageShow);
        game.destroy(true);
    });
}
