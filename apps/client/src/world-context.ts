import {
    type BaseSite,
    fenceSettings,
    fridge,
    itemDefinitions,
    supplyChest,
} from '@zombi-survive/content';
import type { WorkshopAction } from '@zombi-survive/domain';
import type { BuildChestCommand } from '@zombi-survive/protocol';

import {
    type BedAction,
    bedCost,
    type Dismantling,
    type FenceRepair,
    type RoofAssembly,
    roofCost,
} from './base-site';
import type { LootSource } from './loot-highlight';
import type { YardAction } from './yard-hearth';

export type WorldContextSource =
    | (LootSource & { readonly dismantling?: Dismantling | undefined })
    | YardAction
    | (BedAction & { readonly id: string })
    | {
          readonly kind: 'build-chest';
          readonly id: string;
          readonly command: Omit<BuildChestCommand, 'protocolVersion' | 'inventoryVersion'>;
      }
    | { readonly kind: 'inspect-site'; readonly id: string; readonly site: BaseSite }
    | {
          readonly kind: 'inspect-wall';
          readonly id: string;
          readonly repair: FenceRepair | null | undefined;
          readonly dismantling: Dismantling | undefined;
      }
    | {
          readonly kind: 'build-gate' | 'open-gate' | 'close-gate';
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
    secondary.after(roof, dismantle);
    let displayedRevision: number | undefined;
    let pressedRevision: number | undefined;
    let selected: WorldContextSource | null = null;
    const readSelected = (): Target | undefined =>
        getTargets().find(target => target.kind === selected?.kind && target.id === selected.id);

    const close = (): boolean => {
        if (selected === null) return false;

        const hadFocus = panel.contains(document.activeElement);
        selected = null;
        panel.hidden = true;
        if (hadFocus) playfield.focus({ preventScroll: true });

        return true;
    };
    const render = (target: Target): void => {
        if (title.textContent !== target.label) title.textContent = target.label;
        let label = actionLabels[target.kind];
        if (target.kind === 'storage' && target.id === fridge.id) label = 'Открыть холодильник';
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
        roof.hidden = assembly === undefined;
        roof.disabled = assembly?.reason !== null;
        displayedRevision = assembly?.command.baseRevision ?? removal?.command.baseRevision;
        dismantle.hidden = removal === undefined;
        dismantle.disabled = removal?.disabled ?? true;
        if (removal !== undefined && dismantle.textContent !== removal.label)
            dismantle.textContent = removal.label;

        const repairReason = repair === null ? 'Для починки нужна 1 доска в рюкзаке.' : '';
        const message = [primaryReason, repairReason, assembly?.reason, removal?.reason]
            .filter(Boolean)
            .join(' ');
        if (reason.textContent !== message) reason.textContent = message;
        reason.hidden = message === '';
        if (target.reason !== null && document.activeElement === action) panel.focus();
        action.disabled = target.reason !== null;
        panel.hidden = false;

        const field = playfield.getBoundingClientRect();
        const left = Math.max(field.left + 8, field.right - panel.offsetWidth - 8);
        const top = Math.max(field.top + 8, field.bottom - panel.offsetHeight - 8);
        panel.style.left = `${String(Math.min(left, Math.max(field.left + 8, target.x + 14)))}px`;
        panel.style.top = `${String(Math.min(top, Math.max(field.top + 8, target.y + 12)))}px`;
    };
    const takeAction = (): void => {
        const target = readSelected();
        if (target === undefined || target.reason !== null) return;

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
        const isBaseWork = event.target === dismantle || event.target === roof;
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

        if (event.currentTarget === roof) {
            if (!('roof' in target) || target.roof?.reason !== null) return;
            if (target.roof.command.baseRevision !== expectedRevision) return;

            onBuildRoof(target.roof.command);
            return;
        }

        const { dismantling } = target;
        if (dismantling?.command.baseRevision !== expectedRevision || dismantling.disabled) return;

        onDismantle(dismantling.command);
    };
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
            climb.removeEventListener('click', onClimb);
            climb.remove();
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
