import { freightStation } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';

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
