import type { HealthSnapshot } from '@zombi-survive/protocol';
import { firstAidLevel, infectionStage, maintenanceLevel } from '@zombi-survive/simulation';

const symptoms = { chills: 'I · озноб', fever: 'II · жар', delirium: 'III · помрачение' };

export type HealthStatus = Pick<
    HealthSnapshot,
    | 'maintenanceXp'
    | 'firstAidXp'
    | 'infectionMs'
    | 'treatingId'
    | 'wounds'
    | 'health'
    | 'maxHealth'
    | 'bleedingTicks'
    | 'lifeState'
>;
type Treatment = { readonly state: HealthStatus | null; readonly hasBandage: boolean | null };

const areas = { arm: 'Рука', leg: 'Нога', torso: 'Корпус' };
const statuses = { bleeding: 'кровотечение', bruise: 'ушиб', bandaged: 'перевязано' };

export const createHealthPanel = ({
    health,
    wounds,
    skills,
    infection,
    bleeding,
    action,
    reason,
}: {
    readonly skills: HTMLElement;
    readonly infection: HTMLElement;
    readonly wounds: HTMLElement;
    readonly health: HTMLElement;
    readonly bleeding: HTMLElement;
    readonly action: HTMLButtonElement;
    readonly reason: HTMLElement;
}): { update: (treatment: Treatment) => boolean } => ({
    update: ({ state, hasBandage }) => {
        const hp = state === null ? '—' : `${String(state.health)} / ${String(state.maxHealth)} HP`;
        let wound = '—';
        if (state !== null) wound = state.bleedingTicks > 0 ? 'есть' : 'нет';
        const healthLabel = `Здоровье: ${hp}`;
        const bleedingLabel = `Кровотечение: ${wound}`;
        if (health.textContent !== healthLabel) health.textContent = healthLabel;
        if (bleeding.textContent !== bleedingLabel) bleeding.textContent = bleedingLabel;

        const xp = state?.firstAidXp ?? 0;
        const aid =
            state === null
                ? '—'
                : `Первая помощь · ур. ${String(firstAidLevel(xp))} · опыт ${String(xp)}`;
        const maintenance = state?.maintenanceXp ?? 0;
        const summary =
            state === null
                ? aid
                : aid +
                  ` · Обслуживание · ур. ${String(maintenanceLevel(maintenance))} · опыт ${String(maintenance)}`;
        if (skills.textContent !== summary) skills.textContent = summary;

        const stage = infectionStage(state?.infectionMs);
        const symptom = stage === null ? '' : 'Зараза «Морок» · ' + symptoms[stage];
        if (infection.textContent !== symptom) infection.textContent = symptom;
        infection.hidden = stage === null;
        const injuries = state?.wounds ?? [];
        const labels = injuries.map(
            entry =>
                areas[entry.area] +
                (entry.bite === true ? ' · укус · ' : ' · ') +
                statuses[entry.status],
        );
        const ids = injuries.map(entry => entry.id).join(',');
        if (wounds.dataset['ids'] !== ids || wounds.textContent !== labels.join('')) {
            wounds.dataset['ids'] = ids;
            wounds.replaceChildren(
                ...labels.map((label, index) => {
                    const row = document.createElement('li');
                    const wound = injuries[index];
                    if (wound?.status !== 'bleeding') {
                        row.textContent = label;
                        return row;
                    }

                    const option = document.createElement('label');
                    const radio = document.createElement('input');
                    radio.type = 'radio';
                    radio.name = 'wound';
                    radio.value = String(wound.id);
                    option.append(radio, label);
                    row.append(option);

                    return row;
                }),
            );
        }
        wounds.hidden = injuries.length === 0;

        let message = 'Бинт остановит кровотечение. Здоровье не восстановится.';
        const isAvailable =
            state !== null &&
            state.lifeState === 'alive' &&
            state.bleedingTicks > 0 &&
            hasBandage === true;

        if (injuries.filter(entry => entry.status === 'bleeding').length > 1)
            message = 'Быстрая перевязка остановит кровь в самой старой открытой ране.';

        if (state === null) message = 'Ожидание данных персонажа…';
        else if (state.lifeState === 'dead') message = 'Персонаж погиб.';
        else if (state.bleedingTicks === 0) message = 'Кровотечения нет.';
        else if (hasBandage === null) message = 'Ожидание данных инвентаря…';
        else if (!hasBandage) message = 'В рюкзаке нет бинта.';

        const busy = state?.treatingId !== undefined;
        const selected = wounds.querySelector<HTMLInputElement>('input:checked');
        for (const radio of wounds.querySelectorAll('input')) {
            radio.disabled = busy || !isAvailable;
            if (busy) radio.checked = radio.value === String(state.treatingId);
        }

        let caption = 'Перевязаться';
        if (busy) {
            caption = 'Прервать перевязку';
            message = 'Перевязка… Оставайтесь на месте.';
        } else if (selected !== null && isAvailable) {
            caption = 'Перевязать выбранную рану';
            message = 'Движение или удар прервут перевязку.';
        }
        if (action.textContent !== caption) action.textContent = caption;
        action.disabled = !busy && !isAvailable;
        if (reason.textContent !== message) reason.textContent = message;

        return isAvailable;
    },
});
