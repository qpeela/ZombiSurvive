import { describe, expect, it } from 'vitest';

import { describeHomeDirection } from '../../apps/client/src/home-direction.ts';

describe('home direction from the player to the entrance', () => {
    const entrance = { xMeters: -61, yMeters: 52 };

    it.each([
        [-61, 57, '↑ Север'],
        [-64, 56, '↗ Северо-восток'],
        [-66, 52, '→ Восток'],
        [-64, 48, '↘ Юго-восток'],
        [-61, 47, '↓ Юг'],
        [-58, 48, '↙ Юго-запад'],
        [-56, 52, '← Запад'],
        [-58, 56, '↖ Северо-запад'],
    ] as const)('shows the straight-line distance from (%i, %i)', (xMeters, yMeters, direction) => {
        const player = { xMeters, yMeters };

        expect(describeHomeDirection({ player, entrance })).toBe(`${direction} · 5 м`);
    });

    it('uses the nearest direction on both sides of the west bearing', () => {
        for (const yMeters of [51, 53]) {
            const player = { xMeters: -57, yMeters };

            expect(describeHomeDirection({ player, entrance })).toBe('← Запад · 4,1 м');
        }
    });

    it('omits the bearing when the distance rounds to zero', () => {
        expect(describeHomeDirection({ player: entrance, entrance })).toBe('У входа · 0 м');
        const player = { xMeters: -61, yMeters: 51.96 };

        expect(describeHomeDirection({ player, entrance })).toBe('У входа · 0 м');
    });
});
