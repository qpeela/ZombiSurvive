import type { RestCancellation, RestState } from '@zombi-survive/protocol';

const cancellationText: Readonly<Record<RestCancellation, string>> = {
    breach: 'Дверь выбита. Вы проснулись.',
    combat: 'Бой прервал сон.',
    movement: 'Передышка прервана из-за движения.',
    damage: 'Передышка прервана после получения урона.',
    control: 'Передышка прервана из-за потери управления.',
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
            text = cancellationText[rest.reason];
            if (isSleep) text = text.replace('Передышка прервана', 'Сон прерван');
        }

        if (label.textContent !== text) label.textContent = text;
    };
