import { baseSites, pickupSettings, workshopHearth } from '@zombi-survive/content';
import type {
    BaseWalls,
    ItemLocation,
    PlayerMovementState,
    WorkshopState,
    WorldPosition,
} from '@zombi-survive/domain';

import { installedWalls } from './base-walls.ts';
import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';
import { distanceBetween } from './zombie-navigation.ts';

type Hearth = { readonly hearthUntilWorldMs?: number | null };

export const hearthRemainingMs = (hearth: Hearth | undefined, worldTimeMs: number): number =>
    Math.max(0, (hearth?.hearthUntilWorldMs ?? 0) - worldTimeMs);

export const nearbyYardFire = (
    walls: BaseWalls | undefined,
    position: WorldPosition | null,
):
    | {
          readonly position: WorldPosition;
          readonly hearthSiteId: string;
          readonly hearthUntilWorldMs: number;
      }
    | undefined => {
    const hearthUntilWorldMs = walls?.yard?.hearthUntilWorldMs;
    if (position === null || hearthUntilWorldMs === undefined || hearthUntilWorldMs === null)
        return;

    const site = baseSites.find(candidate => candidate.id === walls?.siteId);
    if (site === undefined) return;
    if (distanceBetween(position, site.yardHearth.position) > workshopHearth.warmthRadiusMeters)
        return;

    return { position: site.yardHearth.position, hearthSiteId: site.id, hearthUntilWorldMs };
};

export const isWarmedByHearth = ({
    workshop,
    walls,
    worldTimeMs,
    position,
}: {
    readonly workshop: WorkshopState | undefined;
    readonly walls?: BaseWalls | undefined;
    readonly worldTimeMs: number;
    readonly position: WorldPosition;
}): boolean => {
    if (
        hearthRemainingMs(workshop, worldTimeMs) > 0 &&
        distanceBetween(position, workshopHearth.position) <= workshopHearth.warmthRadiusMeters
    )
        return true;

    return hearthRemainingMs(nearbyYardFire(walls, position), worldTimeMs) > 0;
};

type Fuel = {
    readonly worldTimeMs: number;
    readonly locations: readonly ItemLocation[];
    readonly itemId: string;
    readonly playerId: string;
};

const burnBundle = ({ locations, itemId, playerId, worldTimeMs }: Fuel) => {
    const bundle = locations.find(location => location.item.itemId === itemId);
    if (bundle?.type !== 'container' || bundle.playerId !== playerId) return null;

    const { item } = bundle;
    if (item.kind !== 'firewood') return null;

    const hearthUntilWorldMs = worldTimeMs + workshopHearth.burnDurationMs;
    if (!Number.isSafeInteger(hearthUntilWorldMs)) return null;

    // Keep the canonical instance ID for validation against the pile's restock timer.
    return {
        hearthUntilWorldMs,
        locations: locations.map((location): ItemLocation =>
            location === bundle ? { type: 'consumed', item } : location,
        ),
    };
};

export const lightHearth = ({
    workshop,
    revision,
    ...fuel
}: Fuel & {
    readonly workshop: WorkshopState;
    readonly revision: number;
}): { readonly workshop: WorkshopState; readonly locations: readonly ItemLocation[] } | null => {
    if ((workshop.hearthUntilWorldMs ?? 0) !== revision) return null;
    if (hearthRemainingMs(workshop, fuel.worldTimeMs) > 0) return null;

    const fire = burnBundle(fuel);
    if (fire === null) return null;

    return {
        workshop: { ...workshop, hearthUntilWorldMs: fire.hearthUntilWorldMs },
        locations: fire.locations,
    };
};

/** Both interaction circles are outside the fence on clear ground in v1. */
export const changeYardHearth = ({
    type,
    siteId,
    player,
    itemId,
    locations,
    worldTimeMs,
}: Omit<Fuel, 'playerId'> & {
    readonly type:
        'gather-stones' | 'build-hearth' | 'light-yard-hearth' | 'install-rack' | 'detach-rack';
    readonly siteId: string;
    readonly player: PlayerMovementState;
}): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId || walls.yard === undefined) return locations;

    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined) return locations;

    const { playerId, position } = player;
    const source = type === 'gather-stones' ? site.stonePile : site.yardHearth;
    if (distanceBetween(position, source.position) > pickupSettings.rangeMeters) return locations;

    const { yard } = walls;
    if (type === 'install-rack' || type === 'detach-rack') {
        if (yard.hearthUntilWorldMs === null) return locations;

        const rack = locations.find(location => location.item.kind === 'dryingRack');
        if (rack?.item.itemId !== itemId) return locations;

        if (type === 'install-rack') {
            if (rack.type !== 'container' || rack.playerId !== playerId) return locations;

            const { item } = rack;
            if (item.kind !== 'dryingRack') return locations;

            return locations.map(location =>
                location === rack ? { type: 'hearth-rack', siteId, item } : location,
            );
        }

        if (rack.type !== 'hearth-rack' || rack.siteId !== siteId) return locations;

        const { item } = rack;
        const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
        if (cell === null) return locations;

        return locations.map(location =>
            location === rack ? { type: 'container', playerId, item, cell } : location,
        );
    }

    if (type === 'light-yard-hearth') {
        if (yard.hearthUntilWorldMs === null || yard.hearthUntilWorldMs > worldTimeMs)
            return locations;

        const fire = burnBundle({ locations, itemId, playerId, worldTimeMs });
        if (fire === null) return locations;

        return fire.locations.map(location =>
            location.type === 'yard-hearth'
                ? { ...location, hearthUntilWorldMs: fire.hearthUntilWorldMs }
                : location,
        );
    }

    if (yard.hearthUntilWorldMs !== null) return locations;
    const target = locations.find(location => location.item.itemId === itemId);
    if (type === 'gather-stones') {
        const { item } = site.stonePile;
        if (itemId !== item.itemId || yard.stones !== 'pile') return locations;

        const items = playerInventory(locations, playerId);
        if (items.some(entry => entry.kind === 'hearthStones')) return locations;

        const cell = findInventorySpace({ items, item });
        if (cell === null) return locations;

        // Only a corpse-expiry tombstone can remain when this pile is available.
        return [
            ...locations.filter(location => location !== target),
            { type: 'container', item, cell, playerId },
        ];
    }

    if (target?.type !== 'container' || target.playerId !== playerId) return locations;
    const { item } = target;
    if (item.kind !== 'hearthStones') return locations;

    return locations.map(location =>
        location === target
            ? { type: 'yard-hearth', siteId, item, hearthUntilWorldMs: 0 }
            : location,
    );
};
