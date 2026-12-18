import type { PlayerId } from './movement.ts';

export type PlayerLifeState = 'alive' | 'dead';

/** Health is the durable source of truth; death has no separate mutable flag. */
export const playerLifeState = (health: number): PlayerLifeState => (health > 0 ? 'alive' : 'dead');

export type PlayerHealth = {
    readonly playerId: PlayerId;
    readonly health: number;
};

export type ZombieAttackState = {
    readonly targetPlayerId: PlayerId | null;
    readonly ticksUntilHit: number;
};

export type Wound = {
    readonly id: number;
    readonly bite?: true;
    readonly area: 'arm' | 'leg' | 'torso';
    readonly status: 'bleeding' | 'bruise' | 'bandaged';
};

export const validWounds = (value: unknown, bleedingTicks: number): value is readonly Wound[] => {
    if (!Array.isArray(value) || value.length > 3) return false;

    const areas = new Set<string>();
    let lastId = -1;
    let bleeding = false;
    for (const entry of value as unknown[]) {
        if (
            typeof entry !== 'object' ||
            entry === null ||
            !('id' in entry) ||
            !('area' in entry) ||
            !('status' in entry)
        )
            return false;
        const { id, area, status } = entry;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= lastId) return false;
        if (area !== 'arm' && area !== 'leg' && area !== 'torso') return false;
        if (status !== 'bleeding' && status !== 'bruise' && status !== 'bandaged') return false;
        if ('bite' in entry && (entry.bite !== true || status === 'bruise')) return false;
        if (areas.has(area)) return false;

        lastId = id;
        areas.add(area);
        if (status === 'bleeding') bleeding = true;
    }

    const timerRunning = bleedingTicks > 0;

    return bleeding === timerRunning;
};

export type BleedingState = {
    readonly maintenanceXp?: number;
    readonly firstAidXp?: number;
    readonly infectionMs?: number;
    readonly wounds?: readonly Wound[];
    /** Zero means no bleeding; positive values are fixed steps until the next HP loss. */
    readonly bleedingTicks: number;
};
