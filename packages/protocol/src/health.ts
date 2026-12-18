import {
    type BleedingState,
    type PlayerHealth,
    type PlayerLifeState,
    playerLifeState,
    type PlayerNeeds,
    validWounds,
} from '@zombi-survive/domain';

import { protocolVersion } from './movement.ts';
import { isRestState, type RestState } from './rest.ts';

export const healthVersion = 4;
export type HealthSnapshot = PlayerHealth &
    BleedingState & {
        readonly type: 'health-state';
        readonly protocolVersion: typeof protocolVersion;
        readonly healthVersion: typeof healthVersion;
        readonly worldId: string;
        readonly tick: number;
        readonly maxHealth: number;
        readonly lifeState: PlayerLifeState;
        readonly treatingId?: number;
        readonly combatTicks: number;
        readonly lifeRevision?: number;
        readonly rest?: RestState;
        readonly needs?: Pick<PlayerNeeds, 'thirstMs'> &
            Partial<Pick<PlayerNeeds, 'hungerMs' | 'fatigueMs' | 'wetnessMs' | 'coldMs'>>;
    };
const isId = (value: unknown): value is string => {
    if (typeof value !== 'string') {
        return false;
    }

    return value.length > 0 && value.length <= 128 && value.trim() === value;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const isHealthSnapshot = (value: unknown): value is HealthSnapshot => {
    if (!isRecord(value)) {
        return false;
    }

    const record = value;
    const isType = record['type'] === 'health-state';
    const isVersion =
        record['protocolVersion'] === protocolVersion && record['healthVersion'] === healthVersion;
    const tick = record['tick'];
    const health = record['health'];
    const bleedingTicks = record['bleedingTicks'];
    const combatTicks = record['combatTicks'];
    const isCombatTicks =
        typeof combatTicks === 'number' &&
        Number.isSafeInteger(combatTicks) &&
        combatTicks >= 0 &&
        combatTicks <= 1_000_000;
    const isBleeding =
        typeof bleedingTicks === 'number' &&
        Number.isSafeInteger(bleedingTicks) &&
        bleedingTicks >= 0;
    if (!isBleeding || ('wounds' in record && !validWounds(record['wounds'], bleedingTicks)))
        return false;
    const infectionMs = record['infectionMs'];
    if (
        infectionMs !== undefined &&
        (typeof infectionMs !== 'number' || !Number.isSafeInteger(infectionMs) || infectionMs < 0)
    )
        return false;
    const treatingId = record['treatingId'];
    if (
        treatingId !== undefined &&
        (typeof treatingId !== 'number' || !Number.isSafeInteger(treatingId) || treatingId < 0)
    )
        return false;
    const maxHealth = record['maxHealth'];
    const isTick = typeof tick === 'number' && Number.isSafeInteger(tick) && tick >= 0;
    const isHealth = typeof health === 'number' && Number.isSafeInteger(health) && health >= 0;
    const isMaxHealth =
        typeof maxHealth === 'number' && Number.isSafeInteger(maxHealth) && maxHealth > 0;

    if (!isHealth || !isMaxHealth) {
        return false;
    }

    const revision = record['lifeRevision'];
    const isRevision =
        revision === undefined ||
        (typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0);

    const needs = record['needs'];
    const isNonNegativeInteger = (time: unknown): boolean =>
        typeof time === 'number' && Number.isSafeInteger(time) && time >= 0;
    const maintenanceXp = record['maintenanceXp'];
    if (maintenanceXp !== undefined && !isNonNegativeInteger(maintenanceXp)) return false;

    const firstAidXp = record['firstAidXp'];
    if (firstAidXp !== undefined && !isNonNegativeInteger(firstAidXp)) return false;

    const isNeeds =
        needs === undefined ||
        (isRecord(needs) &&
            isNonNegativeInteger(needs['thirstMs']) &&
            (needs['hungerMs'] === undefined || isNonNegativeInteger(needs['hungerMs'])) &&
            (needs['fatigueMs'] === undefined || isNonNegativeInteger(needs['fatigueMs'])) &&
            (needs['wetnessMs'] === undefined || isNonNegativeInteger(needs['wetnessMs'])) &&
            (needs['coldMs'] === undefined || isNonNegativeInteger(needs['coldMs'])));

    const rest = record['rest'];
    const isRest = rest === undefined || isRestState(rest);

    return (
        isNeeds &&
        isRest &&
        isRevision &&
        isType &&
        isVersion &&
        isTick &&
        isCombatTicks &&
        record['lifeState'] === playerLifeState(health) &&
        isId(record['worldId']) &&
        isId(record['playerId']) &&
        health <= maxHealth
    );
};
