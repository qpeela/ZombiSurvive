import { freightStation } from '@zombi-survive/content';
import {
    gutterGeneration,
    gutterItemId,
    type ItemLocation,
    type PlayerId,
    type WorldPosition,
} from '@zombi-survive/domain';

import { playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';

/** Intersect the actual step with the finite cord, including a step ending on it. */
export const crossesStationAlarm = ({
    from,
    to,
}: {
    readonly from: WorldPosition;
    readonly to: WorldPosition;
}): boolean => {
    const { alarm, floor } = freightStation;
    const deltaY = to.yMeters - from.yMeters;
    if (deltaY === 0) return false;

    const fraction = (alarm.position.yMeters - from.yMeters) / deltaY;
    if (fraction < 0 || fraction > 1) return false;

    const crossingX = from.xMeters + fraction * (to.xMeters - from.xMeters);

    return crossingX >= floor.minXMeters && crossingX <= floor.minXMeters + floor.widthMeters;
};

/** Only the last lost instance is kept. An unvisited v1 save has no entry yet. */
export const stationGutterId = (locations: readonly ItemLocation[]): string | null => {
    const current = locations.find(location => location.item.kind === 'gutter');
    if (current === undefined) return gutterItemId(1);
    if (current.type !== 'expired') return null;

    const last = gutterGeneration(current.item.itemId);
    if (last === null || last === Number.MAX_SAFE_INTEGER) return null;

    return gutterItemId(last + 1);
};

export const removeGutter = ({
    locations,
    playerId,
    itemId,
}: {
    readonly locations: readonly ItemLocation[];
    readonly playerId: PlayerId;
    readonly itemId: string;
}): readonly ItemLocation[] => {
    if (stationGutterId(locations) !== itemId) return locations;

    const item = { kind: 'gutter', itemId } as const;
    const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
    if (cell === null) return locations;

    return [
        ...locations.filter(location => location.item.kind !== 'gutter'),
        { type: 'container', playerId, item, cell },
    ];
};
