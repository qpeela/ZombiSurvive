import { burner, workshopHearth } from '@zombi-survive/content';
import type { ItemLocation, WorkshopState } from '@zombi-survive/domain';

import { isFoodSpoiled } from './needs.ts';
import { drinkingBottle, findRainBottle } from './water.ts';

type Kitchen = { readonly workshop: WorkshopState; readonly locations: readonly ItemLocation[] };
type CookingSource = Kitchen & { readonly hearthSiteId?: string | undefined };

/** A new fire cannot finish a batch started on a previous one. */
const isSameFire = ({
    workshop,
    locations,
    hearthSiteId,
    hearthUntilWorldMs,
    worldTimeMs,
}: CookingSource & {
    readonly hearthUntilWorldMs: number;
    readonly worldTimeMs: number;
}): boolean => {
    if (hearthUntilWorldMs <= worldTimeMs) return false;
    if (hearthSiteId === undefined) return workshop.hearthUntilWorldMs === hearthUntilWorldMs;

    const hearth = locations.find(location => location.type === 'yard-hearth');

    return hearth?.siteId === hearthSiteId && hearth.hearthUntilWorldMs === hearthUntilWorldMs;
};

export const stepTomatoDrying = (
    input: Kitchen & {
        readonly playerId: string;
        readonly itemId: string;
        readonly rackId: string;
        readonly hearthSiteId: string;
        readonly hearthUntilWorldMs: number;
        readonly ticks: number;
        readonly worldTimeMs: number;
    },
): Kitchen | null => {
    const { workshop, locations, playerId, itemId, worldTimeMs } = input;
    if (!isSameFire(input)) return null;

    const rack = locations.find(location => location.type === 'hearth-rack');
    if (rack?.siteId !== input.hearthSiteId || rack.item.itemId !== input.rackId) return null;

    const fruit = locations.find(location => location.item.itemId === itemId);
    if (fruit?.type !== 'container' || fruit.playerId !== playerId) return null;

    const { item } = fruit;
    if (item.kind !== 'tomato' || isFoodSpoiled(item, worldTimeMs)) return null;
    if (input.ticks < workshopHearth.dryTomatoTicks) return { workshop, locations };

    // The lighter fruit keeps its cell and effective harvest time, including prior cooling.
    return {
        workshop,
        locations: locations.map(location =>
            location === fruit ? { ...fruit, item: { ...item, kind: 'dried-tomato' } } : location,
        ),
    };
};

export const stepBoiling = (
    input: CookingSource & {
        readonly playerId: string;
        readonly itemId: string;
        readonly revision: number;
        readonly hearthUntilWorldMs: number;
        readonly ticks: number;
        readonly worldTimeMs: number;
    },
): Kitchen | null => {
    const { workshop, locations, ticks, revision } = input;
    if (!isSameFire(input)) return null;

    const bottle = findRainBottle(input);
    if (bottle === null) return null;
    if (ticks < workshopHearth.boilTicks) return { workshop, locations };

    return {
        workshop,
        locations: locations.map(location =>
            location === bottle ? drinkingBottle(bottle, revision) : location,
        ),
    };
};

/** A null result cancels. No inventory slot or cartridge is reserved during cooking. */
export const stepCooking = ({
    workshop,
    locations,
    playerId,
    itemId,
    bottleId,
    revision,
    hearthSiteId,
    hearthUntilWorldMs,
    ticks,
    worldTimeMs,
}: CookingSource & {
    readonly playerId: string;
    readonly itemId: string;
    readonly bottleId: string;
    readonly revision: number;
    readonly hearthUntilWorldMs?: number;
    readonly ticks: number;
    readonly worldTimeMs: number;
}): Kitchen | null => {
    const isHearth = hearthUntilWorldMs !== undefined;
    if (isHearth) {
        if (!isSameFire({ workshop, locations, hearthSiteId, hearthUntilWorldMs, worldTimeMs }))
            return null;
    } else if (hearthSiteId !== undefined || workshop.burnerFuel === 0) return null;

    const ingredient = locations.find(location => location.item.itemId === itemId);
    if (ingredient?.type !== 'container' || ingredient.playerId !== playerId) return null;
    const expectedKind = isHearth ? 'potato' : 'apple';
    if (ingredient.item.kind !== expectedKind || isFoodSpoiled(ingredient.item, worldTimeMs))
        return null;

    const bottle = locations.find(location => location.item.itemId === bottleId);
    if (bottle?.type !== 'container' || bottle.playerId !== playerId) return null;

    const water = bottle.item;
    if (water.kind !== 'waterBottle' || water.servings !== 1 || water.isRainwater === true)
        return null;
    if ((water.revision ?? 0) !== revision || !Number.isSafeInteger(revision + 1)) return null;

    const source = isHearth ? workshopHearth : burner;
    if (ticks < source.cookTicks) return { workshop, locations };

    // Both meals fit the ingredient's cell. The emptied bottle contributes the extra 80 g.
    const kind = isHearth ? 'potato-stew' : 'stew';
    return {
        workshop: isHearth ? workshop : { ...workshop, burnerFuel: 0 },
        locations: locations.map((location): ItemLocation => {
            if (location === ingredient)
                return {
                    ...ingredient,
                    item: { kind, itemId, harvestedAtWorldMs: worldTimeMs },
                };
            if (location === bottle)
                return { ...bottle, item: { ...water, servings: 0, revision: revision + 1 } };

            return location;
        }),
    };
};
