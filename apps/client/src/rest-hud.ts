import type { RestCancellation, RestState } from '@zombi-survive/protocol';

const cancellationText: Readonly<Record<RestCancellation, string>> = {
    breach: 'Дверь выбита. Вы проснулись.',
    combat: 'Бой прервал сон.',
    movement: 'Передышка прервана из-за движения.',
    damage: 'Передышка прервана после получения урона.',
    control: 'Передышка прервана из-за потери управления.',
};

const baseWakeText = {
    gate: 'Калитку открыли. Вы проснулись.',
    perimeter: 'В ограде пролом. Вы проснулись.',
    roof: 'Крышу сняли. Вы проснулись.',
};

export const createRestHud =
    ({
        chip,
        label,
        progress,
    }: {
        readonly chip: HTMLElement;
        readonly label: HTMLElement;
        readonly progress: HTMLProgressElement;
    }): ((rest?: RestState) => void) =>
    rest => {
        chip.hidden = rest === undefined || rest.state === 'idle';
        progress.hidden = rest?.state !== 'resting';
        const isSleep = rest?.sleep === true;
        progress.setAttribute('aria-label', isSleep ? 'Сон' : 'Передышка');
        let text = '';

        if (rest?.state === 'resting') {
            progress.max = rest.durationWorldMs;
            progress.value = rest.elapsedWorldMs;
            text = isSleep ? 'Сон… Двигайтесь, чтобы проснуться.' : 'Передышка…';
        } else if (rest?.state === 'completed') {
            text = isSleep ? 'Вы выспались.' : 'Передышка завершена.';
        } else if (rest?.state === 'cancelled') {
            text =
                rest.baseThreat === undefined
                    ? cancellationText[rest.reason]
                    : baseWakeText[rest.baseThreat];
            if (isSleep) text = text.replace('Передышка прервана', 'Сон прерван');
        }

        if (label.textContent !== text) label.textContent = text;
    };
