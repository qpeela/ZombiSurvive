import { combatSettings } from '@zombi-survive/content';
import type { BleedingState, PlayerHealth, Wound } from '@zombi-survive/domain';

type WoundedPlayer = PlayerHealth & BleedingState;

/** Called once per fixed world step, before new zombie wounds. Zero HP freezes the wound. */
export const stepBleeding = (state: WoundedPlayer): WoundedPlayer => {
    if (state.health <= 0 || state.bleedingTicks === 0) {
        return state;
    }

    if (state.bleedingTicks > 1) {
        return { ...state, bleedingTicks: state.bleedingTicks - 1 };
    }

    return {
        ...state,
        health: Math.max(0, state.health - combatSettings.bleedingDamage),
        bleedingTicks: combatSettings.bleedingIntervalTicks,
    };
};

/** Legacy combat JSON contained a single shared timer and no body area. */
export const playerWounds = (player: BleedingState): readonly Wound[] => {
    if (player.wounds !== undefined) return player.wounds;

    return player.bleedingTicks > 0 ? [{ id: 0, area: 'torso', status: 'bleeding' }] : [];
};

const hitArea = (roll: number): Wound['area'] => {
    if (roll < 1 / 3) return 'arm';

    return roll < 2 / 3 ? 'leg' : 'torso';
};

/** One active injury per area. All open wounds share the existing damage clock. */
export const woundFromZombieHit = (
    state: WoundedPlayer,
    roll: number,
    areaRoll = 0,
): WoundedPlayer => {
    if (state.health <= 0) return state;

    const wounds = playerWounds(state);
    const area = hitArea(areaRoll);
    const previous = wounds.find(wound => wound.area === area);
    const isBleeding = roll < combatSettings.bleedingChance;
    if (previous?.status === 'bleeding') return state;

    const id = (wounds.at(-1)?.id ?? 0) + 1;
    const wound: Wound = { id, area, status: isBleeding ? 'bleeding' : 'bruise' };
    const startsBleeding = isBleeding && state.bleedingTicks === 0;

    return {
        ...state,
        wounds: [...wounds.filter(entry => entry.area !== area), wound],
        bleedingTicks: startsBleeding ? combatSettings.bleedingIntervalTicks : state.bleedingTicks,
    };
};
