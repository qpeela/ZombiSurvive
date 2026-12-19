import {
    baseSites,
    farmstead,
    initialZombie,
    pickupSettings,
    sawmill,
    zombieSettings,
} from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import { isPositionVisible, overlapsObstacle, resolveMovement } from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { inspectSections, isNearPlan, nearbyBaseSite } from '../../apps/client/src/base-site.ts';

const [mill, farm] = baseSites;

test.each([
    { site: mill, approach: sawmill.position },
    { site: farm, approach: farmstead.rows[1].position },
])('$site.name has a clear v1 approach, footprint and southern opening', ({ site, approach }) => {
    const chunks = loadWorldChunks({ positions: [site.position], previousChunks: [] });
    const terrain = chunks.flatMap(chunk => chunk.obstacles);
    const loot = chunks.flatMap(chunk => generateChunkLoot(chunk));
    const { floor, sections, position } = site;
    const left = floor.minXMeters;
    const top = floor.minYMeters;
    const right = left + floor.widthMeters;
    const bottom = top + floor.heightMeters;
    const yard = {
        id: site.id,
        minXMeters: left - 1,
        minYMeters: top - 1,
        maxXMeters: right + 1,
        maxYMeters: bottom + 1,
    };
    expect(loot.some(item => overlapsObstacle(item.position, yard))).toBe(false);
    expect(resolveMovement(approach, position, terrain)).toEqual(position);
    expect(resolveMovement(position, approach, terrain)).toEqual(approach);
    for (let xMeters = left - 1; xMeters <= right + 1; xMeters++) {
        const from = { xMeters, yMeters: top - 1 };
        const to = { xMeters, yMeters: bottom + 1 };
        expect(resolveMovement(from, to, terrain)).toEqual(to);
        expect(resolveMovement(to, from, terrain)).toEqual(from);
    }

    // Keep an ordinary inspection outside the initial sight range of nearby v1 zombies.
    for (const chunk of chunks) {
        for (const x of zombieSettings.spawnOffsetsMeters) {
            for (const y of zombieSettings.spawnOffsetsMeters) {
                const isCenter = x === 0 && y === 0;
                const offsetX = isCenter ? initialZombie.position.xMeters : x;
                const spawnX = chunk.chunkX * chunk.sizeMeters + offsetX;
                const spawnY = chunk.chunkY * chunk.sizeMeters + y;
                const dx = Math.max(left - spawnX, 0, spawnX - right);
                const dy = Math.max(top - spawnY, 0, spawnY - bottom);
                expect(Math.hypot(dx, dy)).toBeGreaterThan(zombieSettings.sightRangeMeters);
            }
        }
    }

    const entry = sections.filter(section => section.isEntrance);
    expect(entry).toMatchObject([{ side: 'south', position }]);
    const walls = sections.filter(section => !section.isEntrance);
    expect(walls).toHaveLength(9);
    expect(new Set(sections.map(section => section.id)).size).toBe(sections.length);
    expect(walls.some(section => overlapsObstacle(position, section))).toBe(false);
    for (const section of sections) {
        expect(isNearPlan(site, section.position)).toBe(true);
    }
});

test('inspection starts at one stake and ends outside the nearest edge, including corners', () => {
    const { xMeters, yMeters } = mill.position;
    const edge = { xMeters, yMeters: yMeters + pickupSettings.rangeMeters };
    expect(nearbyBaseSite(edge)).toBe(mill);
    expect(nearbyBaseSite(farm.position)).toBe(farm);
    expect(nearbyBaseSite({ ...edge, yMeters: edge.yMeters + 0.01 })).toBeUndefined();
    expect(isNearPlan(mill, farm.position)).toBe(false);
    const corner = { xMeters: mill.floor.minXMeters - 1, yMeters: mill.floor.minYMeters - 1 };
    expect(nearbyBaseSite(corner)).toBeUndefined();
    expect(isNearPlan(mill, corner)).toBe(true);
    expect(
        isNearPlan(mill, {
            ...corner,
            xMeters: corner.xMeters - 0.1,
            yMeters: corner.yMeters - 0.1,
        }),
    ).toBe(false);
});

test('a contact covers both sides of a joint and moving away frees exactly those slots', () => {
    const occupied = (visibleOccupants: readonly WorldPosition[]) =>
        inspectSections({ site: farm, visibleOccupants, canSee: () => true })
            .filter(slot => slot.state === 'occupied')
            .map(slot => slot.section.id);
    const corner = { xMeters: farm.floor.minXMeters, yMeters: farm.floor.minYMeters };
    expect(occupied([corner, farm.position])).toEqual(['north-0', 'south-1', 'west-0']);
    expect(occupied([farm.position])).toEqual(['south-1']);
    expect(occupied([{ ...farm.position, yMeters: farm.position.yMeters - 1 }])).toEqual([]);
});

test('darkness conceals occupancy until the flashlight reveals the far wall', () => {
    const occupant = { ...mill.position, yMeters: mill.floor.minYMeters };
    const inspect = (occupants: readonly WorldPosition[], lit: boolean) =>
        inspectSections({
            site: mill,
            visibleOccupants: occupants,
            canSee: target =>
                isPositionVisible({
                    observer: mill.position,
                    target,
                    phase: 'night',
                    ...(lit ? { flashlight: { angleRadians: -Math.PI / 2 } } : {}),
                }),
        });
    expect(inspect([occupant], false)).toEqual(inspect([], false));
    const north = (lit: boolean) =>
        inspect([occupant], lit).find(slot => slot.section.id === 'north-1');
    expect(north(false)?.state).toBe('hidden');
    expect(north(true)?.state).toBe('occupied');
});
