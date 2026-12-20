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

export const describeHomeDirection = ({
    player,
    entrance,
}: {
    readonly player: WorldPosition;
    readonly entrance: WorldPosition;
}): string => {
    const east = entrance.xMeters - player.xMeters;
    const south = entrance.yMeters - player.yMeters;
    const distanceMeters = Math.hypot(east, south);
    if (distanceMeters < 0.05) return 'У входа · 0 м';

    const sector = Math.round(Math.atan2(south, east) / (Math.PI / 4));
    const direction = directions.at(sector);
    if (direction === undefined) throw new RangeError('Invalid home direction.');

    return `${direction} · ${meters.format(distanceMeters)} м`;
};
