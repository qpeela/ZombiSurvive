import { workshopHearth } from '@zombi-survive/content';
import type { ItemLocation, WorkshopState, WorldPosition } from '@zombi-survive/domain';

import { distanceBetween } from './zombie-navigation.ts';

export const hearthRemainingMs = (
    workshop: WorkshopState | undefined,
    worldTimeMs: number,
): number => Math.max(0, (workshop?.hearthUntilWorldMs ?? 0) - worldTimeMs);

export const isWarmedByHearth = ({
    workshop,
    worldTimeMs,
    position,
}: {
    readonly workshop: WorkshopState | undefined;
    readonly worldTimeMs: number;
    readonly position: WorldPosition;
}): boolean =>
    hearthRemainingMs(workshop, worldTimeMs) > 0 &&
    distanceBetween(position, workshopHearth.position) <= workshopHearth.warmthRadiusMeters;

export const lightHearth = ({
    workshop,
    worldTimeMs,
    revision,
    locations,
    itemId,
    playerId,
}: {
    readonly workshop: WorkshopState;
    readonly worldTimeMs: number;
    readonly revision: number;
    readonly locations: readonly ItemLocation[];
    readonly itemId: string;
    readonly playerId: string;
}): { readonly workshop: WorkshopState; readonly locations: readonly ItemLocation[] } | null => {
    if ((workshop.hearthUntilWorldMs ?? 0) !== revision) return null;
    if (hearthRemainingMs(workshop, worldTimeMs) > 0) return null;

    const bundle = locations.find(location => location.item.itemId === itemId);
    if (bundle?.type !== 'container' || bundle.playerId !== playerId) return null;

    const { item } = bundle;
    if (item.kind !== 'firewood') return null;

    const hearthUntilWorldMs = worldTimeMs + workshopHearth.burnDurationMs;
    if (!Number.isSafeInteger(hearthUntilWorldMs)) return null;

    // Keep the canonical instance ID for validation against the pile's restock timer.
    return {
        workshop: { ...workshop, hearthUntilWorldMs },
        locations: locations.map(location =>
            location === bundle ? { type: 'consumed', item } : location,
        ),
    };
};
