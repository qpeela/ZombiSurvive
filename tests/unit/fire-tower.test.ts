import { baseSites, fireTower, pickupSettings, towerCache } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import { isPositionVisible, resolveMovement } from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { isTrailSectionInChunk } from '../../apps/client/src/forest-spring.ts';
import { describeTowerDirection } from '../../apps/client/src/map-direction.ts';

const { fromSawmill, fromFarmstead, approach, signs } = fireTower;
const [mill, farm] = baseSites;

test.each([
    { site: mill, trail: fromSawmill, sign: signs[0] },
    { site: farm, trail: fromFarmstead, sign: signs[2] },
])('$site.name joins the same two-way trail without gaps at v1 seams', ({ site, trail, sign }) => {
    expect(trail.at(-1)).toEqual(approach[0]);
    expect(approach.at(-1)).toEqual(fireTower.position);
    const exit = { ...site.position, yMeters: site.position.yMeters + 1 };
    const route = [exit, ...trail, ...approach.slice(1)];
    const chunks = loadWorldChunks({ positions: route, previousChunks: [] });
    const obstacles = [...chunks.flatMap(chunk => chunk.obstacles), ...site.sections];
    expect(isPositionVisible({ observer: exit, target: sign, phase: 'day', obstacles })).toBe(true);
    let from: WorldPosition = exit;

    for (const to of route.slice(1)) {
        expect(resolveMovement(from, to, obstacles)).toEqual(to);
        expect(resolveMovement(to, from, obstacles)).toEqual(from);

        const owners = chunks.filter(chunk => isTrailSectionInChunk({ from, to, chunk }));
        expect(owners).toHaveLength(1);
        for (const { minXMeters, minYMeters, sizeMeters } of owners) {
            for (const end of [from, to]) {
                expect(end.xMeters).toBeGreaterThanOrEqual(minXMeters);
                expect(end.xMeters).toBeLessThanOrEqual(minXMeters + sizeMeters);
                expect(end.yMeters).toBeGreaterThanOrEqual(minYMeters);
                expect(end.yMeters).toBeLessThanOrEqual(minYMeters + sizeMeters);
            }
        }

        from = to;
    }
});

test('signs, the tower and its cache leave existing drops accessible', () => {
    const positions = [
        ...signs,
        fireTower.position,
        towerCache.position,
        ...fireTower.destinations.map(site => site.position),
    ];
    const chunks = loadWorldChunks({ positions, previousChunks: [] });
    const loot = chunks.flatMap(chunk => generateChunkLoot(chunk));
    for (const point of positions) {
        for (const { position } of loot) {
            const distance = Math.hypot(
                position.xMeters - point.xMeters,
                position.yMeters - point.yMeters,
            );
            expect(distance).toBeGreaterThan(pickupSettings.rangeMeters * 2);
        }
    }
});

test.each([
    { site: fireTower.destinations[0], hint: '↖ Северо-запад · ≈ 200\u00a0м' },
    { site: fireTower.destinations[1], hint: '↙ Юго-запад · ≈ 180\u00a0м' },
])('$site.name has a coarse bearing from the tower and an accessible marker', ({ site, hint }) => {
    expect(describeTowerDirection(site.position)).toBe(hint);
    const { xMeters, yMeters } = site.position;
    const chunks = loadWorldChunks({ positions: [site.position], previousChunks: [] });
    const obstacles = chunks.flatMap(chunk => chunk.obstacles);
    for (const offset of [-2, 2]) {
        const approach = { xMeters, yMeters: yMeters + offset };
        expect(resolveMovement(approach, site.position, obstacles)).toEqual(site.position);
        expect(resolveMovement(site.position, approach, obstacles)).toEqual(approach);
    }
});

test('sign lettering needs a clear beam even inside the night vision circle', () => {
    const target = signs[0];
    const observer = { xMeters: target.xMeters + 2, yMeters: target.yMeters };
    const input = { observer, target, phase: 'night', requiresFlashlight: true } as const;
    const lit = { ...input, flashlight: { angleRadians: Math.PI } };
    expect(isPositionVisible({ ...input, requiresFlashlight: false })).toBe(true);
    expect(isPositionVisible(input)).toBe(false);
    expect(isPositionVisible({ ...input, flashlight: { angleRadians: 0 } })).toBe(false);
    expect(isPositionVisible(lit)).toBe(true);
    expect(isPositionVisible({ ...lit, observer: null })).toBe(false);
    expect(isPositionVisible({ ...lit, observer: target })).toBe(true);
    expect(isPositionVisible({ ...input, observer: target })).toBe(false);

    const wall = {
        id: 'wall',
        minXMeters: target.xMeters + 1,
        maxXMeters: target.xMeters + 1.5,
        minYMeters: target.yMeters - 1,
        maxYMeters: target.yMeters + 1,
    };
    expect(isPositionVisible({ ...lit, obstacles: [wall] })).toBe(false);
    const distant = { ...lit, observer: { ...observer, xMeters: target.xMeters + 7 } };
    expect(isPositionVisible(distant)).toBe(true);
    expect(isPositionVisible({ ...distant, weather: 'fog' })).toBe(false);
});
