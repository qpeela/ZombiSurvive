import {
    type BaseSite,
    coldSettings,
    type DaylightPhase,
    fatigueSettings,
    foresterHouse,
    fridge,
    hungerSettings,
    thirstSettings,
    wetnessSettings,
    workshopCanopy,
    workshopHearth,
    type WorldWeather,
} from '@zombi-survive/content';
import type {
    BaseWalls,
    Item,
    ItemLocation,
    PlayerNeeds,
    StaminaEffects,
    WorldPosition,
} from '@zombi-survive/domain';

import { shelteredFloor } from './base-walls.ts';

export const initialPlayerNeeds: PlayerNeeds = Object.freeze({
    thirstMs: 0,
    hungerMs: 0,
    fatigueMs: 0,
    wetnessMs: 0,
    coldMs: 0,
});

export const advanceNeeds = (needs: PlayerNeeds, elapsedWorldMs: number): PlayerNeeds => ({
    ...needs,
    thirstMs: Math.min(
        thirstSettings.maximumMs,
        needs.thirstMs + elapsedWorldMs / thirstSettings.growthDivisor,
    ),
    hungerMs: Math.min(
        hungerSettings.maximumMs,
        needs.hungerMs + elapsedWorldMs / hungerSettings.growthDivisor,
    ),
    fatigueMs: Math.min(fatigueSettings.maximumMs, needs.fatigueMs + elapsedWorldMs),
});

export const advanceWetness = ({
    wetnessMs,
    elapsedWorldMs,
    position,
    weather,
    baseWalls,
}: {
    readonly wetnessMs: number;
    readonly elapsedWorldMs: number;
    readonly position: WorldPosition;
    readonly weather: WorldWeather;
    readonly baseWalls?: BaseWalls | undefined;
}): number => {
    const { xMeters, yMeters } = position;
    const isInsideCanopyX =
        xMeters >= workshopCanopy.minXMeters && xMeters <= workshopCanopy.maxXMeters;
    const isInsideCanopyY =
        yMeters >= workshopCanopy.minYMeters && yMeters <= workshopCanopy.maxYMeters;
    const underRoof = (floor: BaseSite['floor']): boolean => {
        const insideX =
            xMeters >= floor.minXMeters && xMeters <= floor.minXMeters + floor.widthMeters;
        const insideY =
            yMeters >= floor.minYMeters && yMeters <= floor.minYMeters + floor.heightMeters;

        return insideX && insideY;
    };
    const home = shelteredFloor(baseWalls);
    const isSheltered =
        (isInsideCanopyX && isInsideCanopyY) ||
        underRoof(foresterHouse.canopy) ||
        underRoof(foresterHouse.floor) ||
        (home !== undefined && underRoof(home));
    if (isSheltered)
        return Math.max(0, wetnessMs - elapsedWorldMs * wetnessSettings.shelteredDryingMultiplier);

    return weather === 'rain'
        ? Math.min(wetnessSettings.maximumMs, wetnessMs + elapsedWorldMs)
        : Math.max(0, wetnessMs - elapsedWorldMs);
};

export const advanceCold = ({
    coldMs,
    wetnessMs,
    elapsedWorldMs,
    phase,
    isByFire = false,
}: {
    readonly coldMs: number;
    readonly wetnessMs: number;
    readonly elapsedWorldMs: number;
    readonly phase: DaylightPhase;
    readonly isByFire?: boolean;
}): number => {
    if (isByFire) return Math.max(0, coldMs - elapsedWorldMs * workshopHearth.warmingMultiplier);

    if (phase === 'day') return Math.max(0, coldMs - elapsedWorldMs);
    if (phase !== 'night') return coldMs;

    const multiplier = wetnessMs > 0 ? coldSettings.wetCoolingMultiplier : 1;
    return Math.min(coldSettings.maximumMs, coldMs + elapsedWorldMs * multiplier);
};

export const staminaEffectsFromNeeds = ({
    hungerMs,
    thirstMs,
    fatigueMs,
}: Pick<PlayerNeeds, 'hungerMs' | 'thirstMs' | 'fatigueMs'>): StaminaEffects => ({
    isRecoverySlowed: hungerMs >= hungerSettings.staminaPenaltyAtMs,
    isDrainIncreased: thirstMs >= thirstSettings.staminaPenaltyAtMs,
    ...(fatigueMs >= fatigueSettings.staminaPenaltyAtMs
        ? { maximumStamina: fatigueSettings.maximumStamina }
        : {}),
});

type ConsumeSupply = {
    readonly needs: PlayerNeeds;
    readonly locations: readonly ItemLocation[];
    readonly itemId: string;
    readonly playerId: string;
};

type Consumption = { readonly needs: PlayerNeeds; readonly locations: readonly ItemLocation[] };

export const drinkWater = ({
    needs,
    locations,
    itemId,
    playerId,
    revision = 0,
}: ConsumeSupply & { readonly revision?: number }): Consumption => {
    const bottle = locations.find(location => {
        const isOwned = location.type === 'container' && location.playerId === playerId;
        const isFullBottle =
            location.item.kind === 'waterBottle' &&
            location.item.servings === 1 &&
            location.item.isRainwater !== true &&
            (location.item.revision ?? 0) === revision &&
            location.item.itemId === itemId;
        return isOwned && isFullBottle;
    });
    if (bottle === undefined || bottle.type !== 'container') return { needs, locations };

    return {
        needs: { ...needs, thirstMs: Math.max(0, needs.thirstMs - thirstSettings.servingReliefMs) },
        locations: locations.map(location =>
            location === bottle
                ? {
                      ...bottle,
                      item: {
                          itemId,
                          kind: 'waterBottle',
                          servings: 0,
                          ...(revision === 0 ? {} : { revision }),
                      },
                  }
                : location,
        ),
    };
};

export const eatRation = ({ needs, locations, itemId, playerId }: ConsumeSupply): Consumption => {
    const ration = locations.find(location => {
        const isOwned = location.type === 'container' && location.playerId === playerId;
        const isRation = location.item.kind === 'ration' && location.item.itemId === itemId;
        return isOwned && isRation;
    });
    if (ration === undefined) return { needs, locations };

    return {
        needs: { ...needs, hungerMs: Math.max(0, needs.hungerMs - hungerSettings.rationReliefMs) },
        locations: locations.map(location =>
            location === ration ? { type: 'consumed', item: { itemId, kind: 'ration' } } : location,
        ),
    };
};

type Harvest = {
    readonly kind?: Item['kind'];
    readonly harvestedAtWorldMs: number;
    readonly chilledAtWorldMs?: number;
};

/** Credit only the saved fraction of time spent in cold storage, once on removal. */
export const effectiveHarvestMs = (
    item: Harvest,
    worldTimeMs: number,
    powerCutoffMs: number = Infinity,
): number => {
    if (item.chilledAtWorldMs === undefined) return item.harvestedAtWorldMs;

    const coldMs = Math.max(0, Math.min(worldTimeMs, powerCutoffMs) - item.chilledAtWorldMs);

    return item.harvestedAtWorldMs + coldMs - Math.ceil(coldMs / fridge.agingDivisor);
};

export const foodSpoilsAtWorldMs = (
    item: Harvest,
    worldTimeMs: number,
    powerCutoffMs?: number,
): number => {
    const harvestMs = effectiveHarvestMs(item, worldTimeMs, powerCutoffMs);
    if (item.kind === 'potato') return harvestMs + hungerSettings.potatoShelfLifeMs;
    if (item.kind === 'dried-tomato') return harvestMs + hungerSettings.driedTomatoShelfLifeMs;

    return harvestMs + hungerSettings.appleShelfLifeMs;
};

export const isFoodSpoiled = (
    item: Harvest,
    worldTimeMs: number,
    powerCutoffMs?: number,
): boolean => worldTimeMs >= foodSpoilsAtWorldMs(item, worldTimeMs, powerCutoffMs);

export const useApple = ({
    needs,
    locations,
    itemId,
    playerId,
    worldTimeMs,
    kind,
}: ConsumeSupply & {
    readonly worldTimeMs: number;
    readonly kind:
        | `${'eat' | 'discard'}-${'apple' | 'stew' | 'tomato' | 'dried-tomato' | 'potato-stew'}`
        | 'discard-potato';
}): Consumption => {
    const apple = locations.find(location => location.item.itemId === itemId);
    if (apple?.type !== 'container' || apple.playerId !== playerId) return { needs, locations };

    const { item } = apple;
    if (!('harvestedAtWorldMs' in item)) return { needs, locations };
    const isDiscard = kind === `discard-${item.kind}`;
    const isMeal = item.kind !== 'potato' && kind === `eat-${item.kind}`;
    if (!isDiscard && !isMeal) return { needs, locations };

    const isStew = item.kind === 'stew' || item.kind === 'potato-stew';
    const relief = isStew ? hungerSettings.stewReliefMs : hungerSettings.appleReliefMs;
    if (isFoodSpoiled(item, worldTimeMs) !== isDiscard) return { needs, locations };

    return {
        needs: isDiscard ? needs : { ...needs, hungerMs: Math.max(0, needs.hungerMs - relief) },
        locations: locations.map(location =>
            location === apple ? { type: 'consumed', item } : location,
        ),
    };
};
