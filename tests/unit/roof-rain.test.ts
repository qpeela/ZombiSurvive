import { type BaseSite, baseSites, initialGroundItem, rainBarrel } from '@zombi-survive/content';
import { gutterItemId, type ItemLocation, type RoofRainAction } from '@zombi-survive/domain';
import { inventoryVersion, isRoofRainCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    changeRoofRain,
    checkpointRoofRain,
    dismantleBase,
    installedWalls,
    playerInventory,
    removeGutter,
    roofRainStockAt,
    stationGutterId,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { roofRainTarget } from '../../apps/client/src/roof-rain.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const hour = 3_600_000;
const [mill, farm] = baseSites;
const playerId = 'collector';
const player = {
    playerId,
    position: mill.roofRain.position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
};
const itemId = gutterItemId(1);
const install = { kind: 'install', itemId } as const;
const detach = { kind: 'detach', drainRemainder: false } as const;
const draw = { kind: 'draw', itemId: 'bottle', revision: 1 } as const;
const bottle = {
    type: 'container',
    playerId,
    cell: { column: 3, row: 0 },
    item: { kind: 'waterBottle', itemId: draw.itemId, revision: 1, servings: 0 },
} as const;
const plank = (index: number) => ({
    kind: 'plank' as const,
    itemId: `deadwood:restock:${String(Math.floor(index / 2) + 1)}:plank:${String(1 + (index % 2))}`,
});
const roof = ({ id: siteId, sections }: BaseSite): readonly ItemLocation[] => [
    { type: 'foundation', siteId, item: plank(0) },
    { type: 'foundation', siteId, item: plank(1) },
    ...sections.map((section, index): ItemLocation => {
        const item = plank(index + 2);

        return section.isEntrance
            ? { type: 'gate', siteId, item, isOpen: true, revision: 1 }
            : { type: 'wall', siteId, item, sectionId: section.id };
    }),
    { type: 'roof', siteId, item: plank(12) },
    { type: 'roof', siteId, item: plank(13) },
];
const wallsOf = (locations: readonly ItemLocation[]) => {
    const walls = installedWalls(locations);
    if (!walls) throw new Error('Missing foundation');

    return walls;
};
const work = (locations: readonly ItemLocation[], action: RoofRainAction, worldTimeMs: number) =>
    changeRoofRain({ locations, action, player, siteId: mill.id, worldTimeMs });
const carried = removeGutter({ locations: [...roof(mill), bottle], playerId, itemId });
const installed = work(carried, install, 4 * hour);

test.each(baseSites)('one owned gutter fits only on a supported roof in reach at $id', site => {
    const locations = removeGutter({ locations: roof(site), playerId, itemId });
    const { xMeters, yMeters } = site.roofRain.position;
    const at = (offset: number) => ({
        ...player,
        position: { xMeters: xMeters + offset, yMeters },
    });
    const input = { siteId: site.id, player: at(1.5), locations, action: install, worldTimeMs: 0 };
    for (const invalid of [
        { siteId: 'old-site' },
        { player: at(1.51) },
        { player: { ...at(0), playerId: 'other' } },
        { action: { ...install, itemId: gutterItemId(2) } },
    ])
        expect(changeRoofRain({ ...input, ...invalid })).toBe(locations);

    for (const missing of ['gate', 'wall', 'roof', 'container']) {
        const incomplete = locations.filter(row => row.type !== missing);
        expect(changeRoofRain({ ...input, locations: incomplete })).toBe(incomplete);
    }

    const fitted = changeRoofRain(input);
    expect(playerInventory(fitted, playerId)).toEqual([]);
    expect(changeRoofRain({ ...input, locations: fitted })).toBe(fitted);
    expect(stationGutterId(fitted)).toBeNull();
    expect(removeGutter({ locations: fitted, playerId, itemId })).toBe(fitted);
    const entrance = {
        ...input,
        player: { ...player, position: site.position },
        locations: fitted,
    };
    expect(dismantleBase({ ...entrance, sectionId: 'roof' })).toBe(fitted);
    const recovered = changeRoofRain({ ...input, locations: fitted, action: detach });
    expect(recovered).toEqual(locations);
    expect(stationGutterId(recovered)).toBeNull();
    expect(changeRoofRain({ ...input, locations: recovered, action: detach })).toBe(recovered);
});

test('rain stops at the breach, keeps fractional stock and resumes only with the final support', () => {
    const gate = installed.find(row => row.type === 'gate');
    if (!gate) throw new Error('Missing gate');

    const breached = checkpointRoofRain({
        previous: wallsOf(installed),
        locations: installed.filter(row => row !== gate),
        worldTimeMs: 5.5 * hour,
    });
    expect(roofRainStockAt(wallsOf(breached), 17 * hour)).toBe(1.5 * hour);
    const taken = work(breached, draw, 17 * hour);
    expect(roofRainStockAt(wallsOf(taken), 18 * hour)).toBe(0.5 * hour);
    expect(playerInventory(taken, playerId)).toMatchObject([
        { itemId: draw.itemId, servings: 1, revision: 2, isRainwater: true },
    ]);
    expect(work(taken, detach, 18 * hour)).toBe(taken);
    const drained = work(taken, { ...detach, drainRemainder: true }, 18 * hour);
    expect(wallsOf(drained).roofRain).toBeNull();

    const fixed = checkpointRoofRain({
        previous: wallsOf(taken),
        locations: [...taken, gate],
        worldTimeMs: 18 * hour,
    });
    expect(roofRainStockAt(wallsOf(fixed), 18.5 * hour)).toBe(hour);
    expect(roofRainStockAt(wallsOf(fixed), 40 * hour)).toBe(2.5 * hour);
});

test('only whole servings fit in a bottle, overflow is lost and neither failed command spends stock', () => {
    const full = rainBarrel.capacity * hour;
    const capacityTime = 48 * hour;
    expect(roofRainStockAt(wallsOf(installed), capacityTime)).toBe(full);
    expect(work(installed, draw, 5 * hour - 1)).toBe(installed);
    expect(work(installed, { ...draw, revision: 0 }, capacityTime)).toBe(installed);
    expect(work(installed, { ...detach, drainRemainder: true }, capacityTime)).toBe(installed);
    const taken = work(installed, draw, capacityTime);
    expect(roofRainStockAt(wallsOf(taken), capacityTime)).toBe(full - hour);
    expect(work(taken, draw, capacityTime)).toBe(taken);

    const heavy = [0, 1, 2].map(column => ({
        type: 'container' as const,
        playerId,
        cell: { column, row: 1 },
        item: { kind: 'crowbar' as const, itemId: 'bar' + String(column) },
    }));
    const overloaded = [
        ...installed,
        ...heavy,
        {
            type: 'container' as const,
            playerId,
            cell: { column: 3, row: 1 },
            item: { kind: 'knife' as const, itemId: 'knife' },
        },
    ];
    const fragmented = [0, 1, 2].map(row => ({
        type: 'container' as const,
        playerId,
        cell: { column: 1, row },
        item: { kind: 'knife' as const, itemId: 'knife' + String(row) },
    }));
    for (const blocked of [overloaded, [...installed, ...fragmented]]) {
        expect(work(blocked, detach, 4 * hour)).toBe(blocked);
        expect(stationGutterId(blocked)).toBeNull();
    }
    const pack = [
        ...overloaded,
        { ...bottle, cell: { column: 2, row: 2 }, item: { ...bottle.item, itemId: 'extra' } },
    ];
    expect(work(pack, draw, capacityTime)).toBe(pack);
});

test('old hosts hide the slot and the reader rejects impossible clocks and stocks', () => {
    const old = { siteId: mill.id, sectionIds: [], hasRoof: true };
    const state = createMovementSnapshot('world', 1, player, null);
    expect(
        roofRainTarget({ walls: old, baseRevision: 0, items: [], worldTimeMs: 0 }),
    ).toBeUndefined();
    const read = (roofRain: unknown) =>
        readMovementSnapshot({
            ...state,
            worldTimeMs: 5 * hour,
            baseWalls: { ...wallsOf(installed), roofRain },
        });
    const valid = { worldTimeMs: 4 * hour, stockMs: 0 };
    expect(read(valid)?.baseWalls?.roofRain).toEqual(valid);
    expect(read(null)?.baseWalls?.roofRain).toBeNull();
    for (const bad of [
        false,
        {},
        { ...valid, worldTimeMs: 6 * hour },
        { ...valid, stockMs: -1 },
        { ...valid, stockMs: 4 * hour + 1 },
    ])
        expect(read(bad)).toBeNull();

    const command = {
        type: 'roof-rain',
        siteId: mill.id,
        baseRevision: 0,
        protocolVersion,
        inventoryVersion,
    };
    for (const action of [install, draw, detach]) {
        expect(isRoofRainCommand({ ...command, action })).toBe(true);
        expect(isRoofRainCommand({ ...command, action, baseRevision: undefined })).toBe(false);
    }
    for (const action of [
        { ...install, itemId: 'station-gutter:0' },
        { ...draw, revision: -1 },
        { kind: 'detach' },
    ])
        expect(isRoofRainCommand({ ...command, action })).toBe(false);
});

test('a saved gutter needs its own complete roof, a valid checkpoint and unique ownership', () => {
    const original = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const read = (rows: readonly unknown[]) =>
        readSavedItems(JSON.stringify([...original, ...rows]), playerId);
    const gutter = installed.find(row => row.type === 'roof-gutter');
    if (!gutter) throw new Error('Missing installation');

    const house = roof(mill);
    expect(wallsOf(read(house)).roofRain).toBeNull();
    expect(wallsOf(read([gutter, ...house])).roofRain).toEqual(gutter.collector);
    for (const bad of [
        { ...gutter, siteId: farm.id },
        { ...gutter, playerId },
        { ...gutter, collector: { stockMs: hour * 5, worldTimeMs: 0 } },
        { ...gutter, collector: { stockMs: 0, worldTimeMs: -1 } },
    ])
        expect(() => read([...house, bad])).toThrow('invalid item');

    expect(() => read([...house.filter(row => row.type !== 'roof'), gutter])).toThrow(
        'invalid item',
    );
    expect(() => read([...house, gutter, { type: 'expired', item: gutter.item }])).toThrow(
        'invalid item',
    );
});
