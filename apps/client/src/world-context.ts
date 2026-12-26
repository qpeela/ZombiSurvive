import {
    type BaseSite,
    fenceSettings,
    fridge,
    itemDefinitions,
    supplyChest,
    towerCache,
} from '@zombi-survive/content';
import type { WorkshopAction } from '@zombi-survive/domain';
import type { BuildChestCommand, BuildTowerCacheCommand } from '@zombi-survive/protocol';

import {
    type BedAction,
    bedCost,
    type Dismantling,
    type FenceRepair,
    type RoofAssembly,
    roofCost,
} from './base-site';
import type { LootSource } from './loot-highlight';
import type { PotatoBedTarget } from './potato-bed';
import type { RoofRainTarget } from './roof-rain';
import type { YardAction } from './yard-hearth';

export type WorldContextSource =
    | (LootSource & { readonly dismantling?: Dismantling | undefined })
    | Omit<PotatoBedTarget, 'position' | 'label'>
    | Omit<RoofRainTarget, 'position' | 'label'>
    | YardAction
    | (BedAction & { readonly id: string })
    | {
          readonly kind: 'build-chest';
          readonly id: string;
          readonly command: Omit<BuildChestCommand, 'protocolVersion' | 'inventoryVersion'>;
      }
    | {
          readonly kind: 'build-tower-cache';
          readonly id: string;
          readonly command: Omit<BuildTowerCacheCommand, 'protocolVersion' | 'inventoryVersion'>;
      }
    | { readonly kind: 'inspect-site'; readonly id: string; readonly site: BaseSite }
    | { readonly kind: 'read-tower-map'; readonly id: string }
    | { readonly kind: 'remove-gutter' | 'take-drying-rack'; readonly id: string }
    | {
          readonly kind: 'inspect-wall';
          readonly noiseRadiusMeters: number | undefined;
          readonly id: string;
          readonly repair: FenceRepair | null | undefined;
          readonly dismantling: Dismantling | undefined;
      }
    | {
          readonly kind: 'build-gate' | 'open-gate' | 'close-gate';
          readonly noiseRadiusMeters: number | undefined;
          readonly roof: RoofAssembly | undefined;
          readonly repair: FenceRepair | null | undefined;
          readonly dismantling: Dismantling | undefined;
          readonly id: string;
          readonly siteId: string;
          readonly sectionId: string;
          readonly itemId: string | undefined;
          readonly revision: number;
      }
    | {
          readonly kind: 'build-wall';
          readonly noiseRadiusMeters: number | undefined;
          readonly id: string;
          readonly siteId: string;
          readonly sectionId: string;
          readonly itemId: string | undefined;
      }
    | {
          readonly kind: 'saw-firewood';
          readonly id: string;
          readonly itemId: string | undefined;
      }
    | {
          readonly kind: 'harvest-potato';
          readonly id: string;
          readonly itemId: string;
          readonly revision: number;
      }
    | {
          readonly kind: 'light-hearth';
          readonly id: string;
          readonly itemId: string | undefined;
          readonly revision: number;
      }
    | {
          readonly kind: 'bench' | 'chop-firewood' | 'cancel-chopping' | WorkshopAction['action'];
          readonly id: string;
      };

/** A solid part hides its centre from ordinary loot reach and sight checks. */
export const isInstalledFence = (kind: WorldContextSource['kind']): boolean =>
    kind === 'open-gate' || kind === 'close-gate' || kind === 'inspect-wall';

const maxHealth = String(fenceSettings.maxHealth);
const repairLabel = `Починить до ${maxHealth}/${maxHealth} · 1\u00a0доска`;
const actionLabels = {
    ground: 'Взять',
    'build-tower-cache': `Собрать тайник · ${String(towerCache.planks)}\u00a0доски (${String(towerCache.planks * itemDefinitions.plank.weightGrams)}\u00a0г)`,
    'read-tower-map': 'Изучить схему',
    'remove-gutter': 'Снять водосток',
    'take-drying-rack': 'Забрать решётку',
    'inspect-site': 'Осмотреть площадку',
    'inspect-wall': 'Закрыть',
    'build-wall': 'Поставить стену · 1 доска',
    'build-bed': bedCost,
    'build-chest': `Собрать сундук · ${String(supplyChest.planks)}\u00a0доски (${String(supplyChest.planks * itemDefinitions.plank.weightGrams)}\u00a0г)`,
    'build-gate': 'Поставить калитку · 1 доска',
    'open-gate': 'Открыть калитку',
    'close-gate': 'Закрыть калитку',
    corpse: 'Открыть вещи',
    storage: 'Открыть ящик',
    bench: 'Передохнуть',
    bed: 'Спать',
    'chop-firewood': 'Заготовить дрова',
    'saw-firewood': 'Распилить 1 связку дров',
    'harvest-potato': 'Собрать картофель',
    'light-hearth': 'Разжечь очаг · 1 связка',
    'light-yard-hearth': 'Разжечь очаг · 1 связка',
    'gather-stones': `Собрать камни · ${String(itemDefinitions.hearthStones.weightGrams)} г`,
    'build-hearth': 'Сложить очаг из камней',
    'cancel-chopping': 'Прервать заготовку',
    'install-barricade': 'Установить баррикаду · 1 комплект',
    'remove-barricade': 'Снять баррикаду без возврата',
    'open-door': 'Открыть дверь',
    'close-door': 'Закрыть дверь',
    'open-curtain': 'Открыть штору',
    'close-curtain': 'Закрыть штору',
    'open-window': 'Открыть окно',
    'close-window': 'Закрыть окно',
    'climb-in': 'Перелезть внутрь',
    'climb-out': 'Перелезть наружу',
};

type Target = WorldContextSource & {
    readonly x: number;
    readonly y: number;
    readonly secondary: WorkshopAction['action'] | undefined;
    readonly climb: 'climb-in' | 'climb-out' | undefined;
    readonly pointerDistance: number;
    readonly distance: number;
    readonly label: string;
    readonly reason: string | null;
};

export const createWorldContext = ({
    panel,
    title,
    action,
    reason,
    playfield,
    getTargets,
    onAction,
    onRepair,
    onDismantle,
    onBuildRoof,
    onChangeRack,
}: {
    readonly panel: HTMLElement;
    readonly title: HTMLElement;
    readonly action: HTMLButtonElement;
    readonly reason: HTMLElement;
    readonly playfield: HTMLElement;
    readonly getTargets: () => readonly Target[];
    readonly onAction: (target: WorldContextSource) => void;
    readonly onRepair: (target: FenceRepair) => void;
    readonly onDismantle: (target: Dismantling['command']) => void;
    readonly onChangeRack: (target: YardAction['command']) => void;
    readonly onBuildRoof: (target: RoofAssembly['command']) => void;
}): {
    open: () => void;
    close: () => boolean;
    update: () => void;
    dispose: () => void;
} => {
    const climb = document.createElement('button');
    climb.type = 'button';
    climb.hidden = true;
    action.after(climb);
    const secondary = document.createElement('button');
    secondary.type = 'button';
    secondary.hidden = true;
    climb.after(secondary);
    const dismantle = document.createElement('button');
    dismantle.type = 'button';
    dismantle.hidden = true;
    const roof = document.createElement('button');
    roof.type = 'button';
    roof.textContent = roofCost;
    roof.hidden = true;
    const rack = document.createElement('button');
    rack.type = 'button';
    rack.hidden = true;
    const warning = document.createElement('span');
    warning.id = 'fence-noise-warning';
    warning.hidden = true;
    secondary.after(warning, roof, rack, dismantle);
    let displayedRevision: number | undefined;
    let pressedRevision: number | undefined;
    let isConfirmingLoss = false;
    let selected: WorldContextSource | null = null;
    const readSelected = (): Target | undefined =>
        getTargets().find(target => target.kind === selected?.kind && target.id === selected.id);

    const close = (): boolean => {
        if (selected === null) return false;

        const hadFocus = panel.contains(document.activeElement);
        selected = null;
        isConfirmingLoss = false;
        panel.hidden = true;
        if (hadFocus) playfield.focus({ preventScroll: true });

        return true;
    };
    const render = (target: Target): void => {
        const heading = isConfirmingLoss ? 'Убрать грядку вместе с посадкой?' : target.label;
        if (title.textContent !== heading) title.textContent = heading;

        let label = 'actionLabel' in target ? target.actionLabel : actionLabels[target.kind];
        if (isConfirmingLoss) label = 'Подтвердить потерю посадки';
        if (target.kind === 'storage' && target.id === fridge.id) label = 'Открыть холодильник';
        if (target.kind === 'storage' && target.id === towerCache.id) label = 'Открыть тайник';
        if (target.kind === 'storage' && target.id === supplyChest.id) label = 'Открыть сундук';
        if (action.textContent !== label) action.textContent = label;
        const repair = 'repair' in target ? target.repair : undefined;
        const secondLabel =
            target.secondary === undefined ? repairLabel : actionLabels[target.secondary];
        secondary.hidden = target.secondary === undefined && repair === undefined;
        secondary.disabled = repair === null;
        if (!secondary.hidden && secondary.textContent !== secondLabel)
            secondary.textContent = secondLabel;
        climb.hidden = target.kind !== 'close-window';
        climb.disabled = target.climb === undefined;
        const climbLabel = target.climb === undefined ? 'Перелезть' : actionLabels[target.climb];
        if (climb.textContent !== climbLabel) climb.textContent = climbLabel;
        const blocked = !climb.hidden && climb.disabled;
        const primaryReason = blocked
            ? 'Встаньте напротив окна. Место по другую сторону должно быть свободно.'
            : (target.reason ?? '');
        const removal = 'dismantling' in target ? target.dismantling : undefined;
        const assembly = 'roof' in target ? target.roof : undefined;
        const rackAction = 'rack' in target ? target.rack : undefined;
        rack.hidden = rackAction === undefined;
        rack.disabled = rackAction?.reason !== null;
        if (rackAction !== undefined && rack.textContent !== rackAction.label)
            rack.textContent = rackAction.label;
        roof.hidden = assembly === undefined;
        roof.disabled = assembly?.reason !== null;
        displayedRevision =
            assembly?.command.baseRevision ??
            rackAction?.command.baseRevision ??
            removal?.command.baseRevision;
        dismantle.hidden = removal === undefined;
        dismantle.disabled = removal?.disabled ?? true;
        const removalLabel = isConfirmingLoss ? 'Отмена' : removal?.label;
        if (removalLabel !== undefined && dismantle.textContent !== removalLabel)
            dismantle.textContent = removalLabel;

        const isBuildingFence = target.kind === 'build-wall' || target.kind === 'build-gate';
        const isNoisy = isBuildingFence || repair !== undefined;
        const radius = 'noiseRadiusMeters' in target ? target.noiseRadiusMeters : undefined;
        const work = isBuildingFence ? 'стройки' : 'починки';
        const warningText =
            isNoisy && radius !== undefined
                ? `Шум ${work} привлечёт зомби в радиусе ${String(radius)}\u00a0м.`
                : '';
        if (warning.textContent !== warningText) {
            warning.textContent = warningText;
            warning.hidden = warningText === '';
            action.removeAttribute('aria-describedby');
            secondary.removeAttribute('aria-describedby');
            const button = isBuildingFence ? action : secondary;
            if (!warning.hidden) button.setAttribute('aria-describedby', warning.id);
        }

        const repairReason = repair === null ? 'Для починки нужна 1 доска в рюкзаке.' : '';
        const details = [
            primaryReason,
            repairReason,
            assembly?.reason,
            rackAction?.reason,
            removal?.reason,
        ]
            .filter(Boolean)
            .join(' ');
        const message = isConfirmingLoss ? 'Клубень и урожай будут потеряны.' : details;
        if (reason.textContent !== message) reason.textContent = message;
        reason.hidden = message === '';
        const isDisabled = !isConfirmingLoss && target.reason !== null;
        if (isDisabled && document.activeElement === action) panel.focus();
        action.disabled = isDisabled;
        panel.hidden = false;

        const field = playfield.getBoundingClientRect();
        const left = Math.max(field.left + 8, field.right - panel.offsetWidth - 8);
        const top = Math.max(field.top + 8, field.bottom - panel.offsetHeight - 8);
        panel.style.left = `${String(Math.min(left, Math.max(field.left + 8, target.x + 14)))}px`;
        panel.style.top = `${String(Math.min(top, Math.max(field.top + 8, target.y + 12)))}px`;
    };
    const takeAction = (): void => {
        const target = readSelected();
        if (target === undefined) return;
        if (isConfirmingLoss) {
            if (target.kind !== 'potato-bed') return;

            const command = target.dismantling?.command;
            if (command?.confirmCropAtWorldMs === undefined) return;

            close();
            onDismantle(command);
            return;
        }

        if (target.reason !== null) return;

        const waitsForConfirmation =
            target.kind === 'close-door' ||
            target.kind === 'build-wall' ||
            target.kind === 'build-gate' ||
            target.kind === 'open-gate' ||
            target.kind === 'close-gate';
        if (!waitsForConfirmation) close();

        onAction(target);
    };
    const onPointerDown = (event: PointerEvent): void => {
        // A hit between press and release can turn a refund into a loss.
        const isBaseWork =
            event.target === dismantle || event.target === roof || event.target === rack;
        pressedRevision = isBaseWork ? displayedRevision : undefined;
        if (event.target instanceof Node && !panel.contains(event.target)) close();
    };
    const onClimb = (): void => {
        const target = readSelected();
        if (target?.kind !== 'close-window' || target.climb === undefined) return;

        close();
        onAction({ kind: target.climb, id: target.id });
    };
    const onSecondary = (): void => {
        const target = readSelected();
        if (target !== undefined && 'repair' in target && target.repair) {
            onRepair(target.repair);
            return;
        }

        if (target?.secondary === undefined) return;

        // A confirmed revision change closes the menu via update().
        onAction({ kind: target.secondary, id: target.id });
    };
    const onBaseWork = (event: MouseEvent): void => {
        const target = readSelected();
        if (target === undefined || !('dismantling' in target)) return;

        const expectedRevision = event.detail === 0 ? displayedRevision : pressedRevision;
        if (expectedRevision === undefined) return;

        if (event.currentTarget === rack) {
            if (!('rack' in target) || target.rack?.reason !== null) return;
            if (target.rack.command.baseRevision !== expectedRevision) return;

            onChangeRack(target.rack.command);
            return;
        }

        if (event.currentTarget === roof) {
            if (!('roof' in target) || target.roof?.reason !== null) return;
            if (target.roof.command.baseRevision !== expectedRevision) return;

            onBuildRoof(target.roof.command);
            return;
        }

        const { dismantling } = target;
        if (dismantling?.command.baseRevision !== expectedRevision || dismantling.disabled) return;

        if (isConfirmingLoss) {
            close();
            return;
        }

        if (dismantling.command.confirmCropAtWorldMs !== undefined) {
            isConfirmingLoss = true;
            render(target);
            dismantle.focus({ preventScroll: true });
            return;
        }

        onDismantle(dismantling.command);
    };
    rack.addEventListener('click', onBaseWork);
    roof.addEventListener('click', onBaseWork);
    dismantle.addEventListener('click', onBaseWork);
    secondary.addEventListener('click', onSecondary);
    climb.addEventListener('click', onClimb);
    action.addEventListener('click', takeAction);
    document.addEventListener('pointerdown', onPointerDown, true);

    return {
        open: () => {
            const targets = getTargets();
            const targeted = targets
                .filter(target => Number.isFinite(target.pointerDistance))
                .reduce<Target | undefined>(
                    (best, target) =>
                        best === undefined || target.pointerDistance < best.pointerDistance
                            ? target
                            : best,
                    undefined,
                );
            const target =
                targeted ??
                targets.reduce<Target | undefined>(
                    (best, candidate) =>
                        best === undefined || candidate.distance < best.distance ? candidate : best,
                    undefined,
                );
            if (target === undefined) return;

            isConfirmingLoss = false;
            selected = target;
            render(target);
            (action.disabled ? panel : action).focus({ preventScroll: true });
        },
        close,
        update: () => {
            if (selected === null) return;

            const target = readSelected();
            if (target === undefined) close();
            else render(target);
        },
        dispose: () => {
            close();
            warning.remove();
            action.removeAttribute('aria-describedby');
            climb.removeEventListener('click', onClimb);
            climb.remove();
            rack.removeEventListener('click', onBaseWork);
            rack.remove();
            roof.removeEventListener('click', onBaseWork);
            roof.remove();
            dismantle.removeEventListener('click', onBaseWork);
            dismantle.remove();
            secondary.removeEventListener('click', onSecondary);
            secondary.remove();
            action.removeEventListener('click', takeAction);
            document.removeEventListener('pointerdown', onPointerDown, true);
        },
    };
};
