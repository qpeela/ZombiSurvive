import type { WorldPosition } from '@zombi-survive/domain';

import { getHikeBearing, type HikeTarget } from './map-direction';

export type HikeChoice = HikeTarget & { readonly id: string; readonly label: string };

export const createHikeBearing = ({
    select,
    help,
    arrow,
    getPlayer,
    isMapOpen,
    signal,
}: {
    readonly select: HTMLSelectElement;
    readonly help: HTMLElement;
    readonly arrow: HTMLElement;
    readonly getPlayer: () => WorldPosition | null;
    readonly isMapOpen: () => boolean;
    readonly signal: AbortSignal;
}): {
    setChoices: (choices: readonly HikeChoice[]) => void;
    update: () => void;
    clear: () => void;
} => {
    const targets = new Map<string, HikeChoice>();
    const clear = (): void => {
        if (select.value !== '') select.value = '';
        if (help.textContent !== '') help.textContent = '';
        if (arrow.hidden === false) arrow.hidden = true;
    };
    const update = (): void => {
        const player = getPlayer();
        const target = targets.get(select.value);
        if (player === null || target === undefined) {
            clear();

            return;
        }

        const bearing = getHikeBearing({ player, target });
        if (bearing === null) {
            clear();
            help.textContent = 'Вы уже у цели.';

            return;
        }

        if (isMapOpen()) {
            arrow.hidden = true;
            const origin = target.kind === 'hint' ? 'от вышки' : 'по прямой';
            const text = `${bearing.direction} ${origin}. Закройте карту (Esc).`;
            if (help.textContent !== text) help.textContent = text;

            return;
        }

        const label = `${target.label} · ${bearing.direction}`;
        if (arrow.dataset['kind'] !== target.kind) arrow.dataset['kind'] = target.kind;
        if (arrow.ariaLabel !== label) arrow.ariaLabel = label;
        arrow.style.setProperty('--bearing', `${String(bearing.angleRadians)}rad`);
        if (arrow.hidden !== false) arrow.hidden = false;
    };
    select.addEventListener('change', update, { signal });

    return {
        setChoices: choices => {
            const selected = select.value;
            targets.clear();
            for (const choice of choices) targets.set(choice.id, choice);

            const options = choices.map(({ id, label }) => new Option(label, id));
            select.replaceChildren(new Option('Без ориентира', ''), ...options);
            select.disabled = choices.length === 0;
            select.value = targets.has(selected) ? selected : '';
            update();
        },
        update,
        clear,
    };
};
