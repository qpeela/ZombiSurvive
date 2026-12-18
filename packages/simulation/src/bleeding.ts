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
    {
        areaRoll = 0,
        infectionRoll = 1,
    }: { readonly areaRoll?: number; readonly infectionRoll?: number } = {},
): WoundedPlayer => {
    if (state.health <= 0) return state;

    const wounds = playerWounds(state);
    const area = hitArea(areaRoll);
    const previous = wounds.find(wound => wound.area === area);
    const isBleeding = roll < combatSettings.bleedingChance;
    const bite = roll < combatSettings.biteChance;
    const infected =
        bite && infectionRoll < combatSettings.infectionChance && state.infectionMs === undefined;
    if (previous?.status === 'bleeding' && !bite) return state;

    const id = (wounds.at(-1)?.id ?? 0) + 1;
    const wound: Wound = {
        id,
        area,
        ...(bite ? { bite: true } : {}),
        status: isBleeding ? 'bleeding' : 'bruise',
    };
    const startsBleeding = isBleeding && state.bleedingTicks === 0;

    return {
        ...state,
        ...(infected ? { infectionMs: 0 } : {}),
        wounds: [...wounds.filter(entry => entry.area !== area), wound],
        bleedingTicks: startsBleeding ? combatSettings.bleedingIntervalTicks : state.bleedingTicks,
    };
};

export const advanceInfection = (player: WoundedPlayer, elapsedWorldMs: number): WoundedPlayer => {
    if (player.infectionMs === undefined || player.health === 0) return player;

    const infectionMs = Math.min(
        combatSettings.deliriumWorldMs,
        player.infectionMs + elapsedWorldMs,
    );

    return { ...player, infectionMs };
};

export const infectionStage = (
    infectionMs: number | undefined,
): 'chills' | 'fever' | 'delirium' | null => {
    if (infectionMs === undefined || infectionMs < combatSettings.chillsWorldMs) return null;
    if (infectionMs < combatSettings.feverWorldMs) return 'chills';

    return infectionMs < combatSettings.deliriumWorldMs ? 'fever' : 'delirium';
};
