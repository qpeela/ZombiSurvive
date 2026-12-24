import { fireTower, pickupSettings } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';

// World Y increases southwards. atan2 counts clockwise from east on this map.
const directions = [
    '→ Восток',
    '↘ Юго-восток',
    '↓ Юг',
    '↙ Юго-запад',
    '← Запад',
    '↖ Северо-запад',
    '↑ Север',
    '↗ Северо-восток',
];
const meters = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const sectorRadians = (2 * Math.PI) / directions.length;

const measureDirection = ({ from, to }: { from: WorldPosition; to: WorldPosition }) => {
    const east = to.xMeters - from.xMeters;
    const south = to.yMeters - from.yMeters;
    const angleRadians = Math.atan2(south, east);
    const sector = Math.round(angleRadians / sectorRadians);
    const direction = directions.at(sector);
    if (direction === undefined) throw new RangeError('Invalid map direction.');

    return { direction, angleRadians, sector, distanceMeters: Math.hypot(east, south) };
};

export type HikeTarget = {
    readonly kind: 'hint' | 'home' | 'marker';
    readonly position: WorldPosition;
};

export const getHikeBearing = ({
    player,
    target,
}: {
    readonly player: WorldPosition;
    readonly target: HikeTarget;
}): { readonly direction: string; readonly angleRadians: number } | null => {
    const isHint = target.kind === 'hint';
    const { direction, angleRadians, sector, distanceMeters } = measureDirection({
        from: isHint ? fireTower.position : player,
        to: target.position,
    });

    // A hint only gives the printed compass sector. Finding its sign retires the hint.
    if (isHint) return { direction, angleRadians: sector * sectorRadians };
    if (distanceMeters <= pickupSettings.rangeMeters) return null;

    return { direction, angleRadians };
};

export const describeTowerDirection = (destination: WorldPosition): string => {
    const { direction, distanceMeters } = measureDirection({
        from: fireTower.position,
        to: destination,
    });
    const roundedMeters = Math.round(distanceMeters / 10) * 10;

    return `${direction} · ≈ ${String(roundedMeters)}\u00a0м`;
};

export const describeHomeDirection = ({
    player,
    entrance,
}: {
    readonly player: WorldPosition;
    readonly entrance: WorldPosition;
}): string => {
    const { direction, distanceMeters } = measureDirection({ from: player, to: entrance });
    if (distanceMeters < 0.05) return 'У входа · 0 м';

    return `${direction} · ${meters.format(distanceMeters)} м`;
};
