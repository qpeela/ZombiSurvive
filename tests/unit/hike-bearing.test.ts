import { fireTower } from '@zombi-survive/content';
import { describe, expect, it } from 'vitest';

import { getHikeBearing } from '../../apps/client/src/map-direction.ts';

describe('bearing on a hike', () => {
    const [station, house] = fireTower.destinations;

    it.each([
        { site: station, direction: '↖ Северо-запад', angleRadians: (-3 * Math.PI) / 4 },
        { site: house, direction: '↙ Юго-запад', angleRadians: (3 * Math.PI) / 4 },
    ])(
        'keeps the printed sector for $site.name even beyond the sign',
        ({ site, direction, angleRadians }) => {
            const target = { kind: 'hint', position: site.position } as const;
            const offCourse = {
                xMeters: site.position.xMeters - 10,
                yMeters: site.position.yMeters,
            };
            for (const player of [fireTower.position, offCourse]) {
                expect(getHikeBearing({ player, target })).toEqual({ direction, angleRadians });
            }
        },
    );

    it.each(['home', 'marker'] as const)(
        'tracks the exact angle to a %s and ends within 1.5 m inclusive',
        kind => {
            const target = { kind, position: { xMeters: -61, yMeters: 52 } };
            const from = (xMeters: number, yMeters: number) =>
                getHikeBearing({ player: { xMeters, yMeters }, target });

            expect(from(-61 - Math.sqrt(3), 53)?.angleRadians).toBeCloseTo(-Math.PI / 6);
            expect(from(-61, 50.49)).toEqual({ direction: '↓ Юг', angleRadians: Math.PI / 2 });
            expect(from(-61, 50.5)).toBeNull();
            expect(from(-61, 52)).toBeNull();
        },
    );
});
