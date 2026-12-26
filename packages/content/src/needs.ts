import type { GroundItem } from '@zombi-survive/domain';

const worldHourMs = 60 * 60 * 1000;
export const thirstSettings = Object.freeze({
    growthDivisor: 6,
    maximumMs: 8 * worldHourMs,
    noticeableMs: 2 * worldHourMs,
    servingReliefMs: 4 * worldHourMs,
    staminaPenaltyAtMs: 6 * worldHourMs,
    drainMultiplier: 1.5,
});

export const hungerSettings = Object.freeze({
    growthDivisor: 5,
    maximumMs: 12 * worldHourMs,
    noticeableMs: 3 * worldHourMs,
    stewReliefMs: 6 * worldHourMs,
    appleReliefMs: 2 * worldHourMs,
    appleShelfLifeMs: 12 * worldHourMs,
    driedTomatoShelfLifeMs: 48 * worldHourMs,
    potatoShelfLifeMs: 48 * worldHourMs,
    rationReliefMs: 6 * worldHourMs,
    staminaPenaltyAtMs: 8 * worldHourMs,
    recoveryMultiplier: 0.5,
});

export const fatigueSettings = Object.freeze({
    maximumMs: 24 * worldHourMs,
    noticeableMs: 12 * worldHourMs,
    staminaPenaltyAtMs: 16 * worldHourMs,
    maximumStamina: 0.65,
});

export const wetnessSettings = Object.freeze({
    maximumMs: worldHourMs,
    noticeableMs: 5 * 60 * 1000,
    shelteredDryingMultiplier: 2,
});

export const coldSettings = Object.freeze({
    maximumMs: 3 * worldHourMs,
    noticeableMs: 20 * 60 * 1000,
    walkPenaltyAtMs: 90 * 60 * 1000,
    wetCoolingMultiplier: 2,
    walkSpeedMultiplier: 0.7,
});

export const restSettings = Object.freeze({
    durationWorldMs: 8 * 60 * 1000,
    feedbackWorldMs: 10 * 60 * 1000,
    restedFatigueMs: 14 * worldHourMs,
    sleepDurationWorldMs: 16 * 60 * 1000,
    sleepThresholdMs: fatigueSettings.noticeableMs,
    awakeFatigueMs: 4 * worldHourMs,
});

export const rationLoot = Object.freeze({
    chunkX: 0,
    chunkY: 1,
    item: Object.freeze({
        itemId: 'chunk-loot-v1:0:1:ready-ration',
        kind: 'ration',
        position: Object.freeze({ xMeters: 0, yMeters: 64 }),
    } satisfies GroundItem),
});

export const workshopWater = Object.freeze({
    chunkX: -1,
    chunkY: 0,
    item: Object.freeze({
        itemId: 'chunk-loot-v1:-1:0:workshop-water',
        kind: 'waterBottle',
        servings: 1,
        position: Object.freeze({ xMeters: -65, yMeters: -2 }),
    } satisfies GroundItem),
});
