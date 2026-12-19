import { burner, workshopHearth } from '@zombi-survive/content';
import type { ItemLocation, WorkshopState } from '@zombi-survive/domain';

import { hearthRemainingMs } from './hearth.ts';
import { isAppleSpoiled } from './needs.ts';
import { drinkingBottle, findRainBottle } from './water.ts';

type Kitchen = { readonly workshop: WorkshopState; readonly locations: readonly ItemLocation[] };

/** A new fire cannot finish a batch started on a previous one. */
export const stepBoiling = (
    input: Kitchen & {
        readonly playerId: string;
        readonly itemId: string;
        readonly revision: number;
        readonly hearthUntilWorldMs: number;
        readonly ticks: number;
        readonly worldTimeMs: number;
    },
): Kitchen | null => {
    const { workshop, locations, hearthUntilWorldMs, worldTimeMs, ticks, revision } = input;
    if (workshop.hearthUntilWorldMs !== hearthUntilWorldMs) return null;
    if (hearthRemainingMs(workshop, worldTimeMs) === 0) return null;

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
    ticks,
    worldTimeMs,
}: Kitchen & {
    readonly playerId: string;
    readonly itemId: string;
    readonly bottleId: string;
    readonly revision: number;
    readonly ticks: number;
    readonly worldTimeMs: number;
}): Kitchen | null => {
    if (workshop.burnerFuel === 0) return null;

    const apple = locations.find(location => location.item.itemId === itemId);
    if (apple?.type !== 'container' || apple.playerId !== playerId) return null;
    if (apple.item.kind !== 'apple' || isAppleSpoiled(apple.item, worldTimeMs)) return null;

    const bottle = locations.find(location => location.item.itemId === bottleId);
    if (bottle?.type !== 'container' || bottle.playerId !== playerId) return null;

    const water = bottle.item;
    if (water.kind !== 'waterBottle' || water.servings !== 1 || water.isRainwater === true)
        return null;
    if ((water.revision ?? 0) !== revision || !Number.isSafeInteger(revision + 1)) return null;

    if (ticks < burner.cookTicks) return { workshop, locations };

    // The meal fits the fruit cell. Its extra 80 g come from the emptied bottle.
    return {
        workshop: { ...workshop, burnerFuel: 0 },
        locations: locations.map((location): ItemLocation => {
            if (location === apple)
                return {
                    ...apple,
                    item: { kind: 'stew', itemId, harvestedAtWorldMs: worldTimeMs },
                };
            if (location === bottle)
                return { ...bottle, item: { ...water, servings: 0, revision: revision + 1 } };

            return location;
        }),
    };
};
