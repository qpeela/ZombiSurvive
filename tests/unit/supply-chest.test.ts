import { baseSites, initialGroundItem, supplyChest, workshopCrate } from '@zombi-survive/content';
import { copyItem, type WorldPosition } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isBuildChestCommand,
    isTransferChestCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    buildChest,
    dismantleBase,
    installedWalls,
    transferChestItem,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const playerId = 'carpenter';
const [mill, farm] = baseSites;
const siteId = mill.id;
const playerAt = (position: WorldPosition) => ({
    playerId,
    position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
});
const player = playerAt(mill.chestSlots[0].position);
const board = (batch: number, index: number) => ({
    kind: 'plank' as const,
    itemId: `deadwood:restock:${String(batch)}:plank:${String(index)}`,
});
const deck = [1, 2].map(index => ({
    type: 'foundation' as const,
    siteId,
    item: board(3000, index),
}));
const boards = [1, 2].map(index => ({
    type: 'container' as const,
    playerId,
    cell: { column: 2 * (index - 1), row: 0 },
    item: board(6000, index),
}));
const stock = [...deck, ...boards];
const target = {
    siteId,
    slot: 'west',
    inventoryVersion,
    protocolVersion,
    baseRevision: 6000,
} as const;
const build = {
    ...target,
    type: 'build-chest',
    plankIds: boards.map(row => row.item.itemId),
} as const;
const chest = buildChest({ ...build, player, locations: stock });
const take = { ...target, type: 'take-from-chest', itemId: initialGroundItem.itemId } as const;
const stored = {
    type: 'storage',
    storageId: supplyChest.id,
    item: copyItem(initialGroundItem),
} as const;
const remove = { siteId, player, sectionId: 'chest' };

test('both slots, the observed base revision and exact item IDs cross the wire', () => {
    expect(isBuildChestCommand(build)).toBe(true);
    expect(isTransferChestCommand(take)).toBe(true);
    expect(isTransferChestCommand({ ...take, type: 'store-in-chest', slot: 'east' })).toBe(true);
    for (const invalid of [
        { siteId: '' },
        { slot: 'middle' },
        { slot: null },
        { baseRevision: -1 },
        { baseRevision: undefined },
        { protocolVersion: 0 },
        { inventoryVersion: 0 },
    ]) {
        expect(isBuildChestCommand({ ...build, ...invalid })).toBe(false);
        expect(isTransferChestCommand({ ...take, ...invalid })).toBe(false);
    }
    expect(isBuildChestCommand({ ...build, plankIds: ['same', 'same'] })).toBe(false);
    expect(isTransferChestCommand({ ...take, itemId: '' })).toBe(false);

    const legacy = {
        ...createMovementSnapshot('world', 1, player, null),
        baseWalls: { siteId, sectionIds: [] },
    };
    expect(readMovementSnapshot(legacy)?.baseWalls).not.toHaveProperty('chest');
    const read = (chest: unknown) =>
        readMovementSnapshot({ ...legacy, baseWalls: { ...legacy.baseWalls, chest } });
    expect(read(null)?.baseWalls?.chest).toBeNull();
    const snapshot = { slot: 'west', count: 3 };
    const copy = read(snapshot);
    snapshot.count++;
    expect(copy?.baseWalls?.chest).toEqual({ slot: 'west', count: 3 });
    for (const invalid of [
        { slot: 'middle', count: 0 },
        { slot: 'west', count: -1 },
        { slot: 'east', count: 0.5 },
        { slot: 'east', count: 5 },
    ])
        expect(read(invalid)).toBeNull();
});

test.each(baseSites)('one chest on either side of $name locks only its foundation', site => {
    const siteId = site.id;
    const locations = [...deck.map(row => ({ ...row, siteId })), ...boards];
    for (const { side: slot, position } of site.chestSlots) {
        const input = { ...build, siteId, slot, player: playerAt(position), locations };
        const built = buildChest(input);
        expect(installedWalls(built)?.chest).toEqual({ slot, count: 0 });
        expect(built.filter(row => row.type === 'container')).toHaveLength(0);
        const spare = [
            ...built,
            ...boards.map((row, index) => ({ ...row, item: board(9000, index + 1) })),
        ];
        expect(
            buildChest({
                ...input,
                locations: spare,
                plankIds: [board(9000, 1).itemId, board(9000, 2).itemId],
            }),
        ).toBe(spare);
        const entrance = { player: playerAt(site.position), siteId, sectionId: 'foundation' };
        expect(dismantleBase({ ...entrance, locations: built })).toBe(built);
        expect(dismantleBase({ ...entrance, sectionId: 'chest', locations: built })).toBe(built);
        const empty = dismantleBase({ ...remove, siteId, player: input.player, locations: built });
        expect(empty.slice(-2)).toEqual([boards[0], { type: 'consumed', item: board(6000, 2) }]);
        expect(installedWalls(dismantleBase({ ...entrance, locations: empty }))).toBeUndefined();
    }
});

test('missing deck, stale site, missing boards, wrong owner and leaving keep both boards untouched', () => {
    for (const locations of [
        boards,
        stock.slice(0, 3),
        [...deck, ...boards.map(row => ({ ...row, playerId: 'other' }))],
    ])
        expect(buildChest({ ...build, player, locations })).toBe(locations);

    const input = { ...build, player, locations: stock };
    expect(buildChest({ ...input, siteId: farm.id })).toBe(stock);
    expect(buildChest({ ...input, slot: 'east' })).toBe(stock);
    expect(buildChest({ ...input, plankIds: ['gone', board(6000, 2).itemId] })).toBe(stock);
    const edge = (delta: number) =>
        playerAt({ ...player.position, yMeters: player.position.yMeters + delta });
    expect(buildChest({ ...input, player: edge(1.5) })).toEqual(chest);
    expect(buildChest({ ...input, player: edge(1.501) })).toBe(stock);
});

test('full chest, foreign sources, distance and a changed slot cannot move items', () => {
    const items = addStarterWeapons([], playerId);
    const contents = items.map(({ item }) => ({ ...stored, item }));
    const bandage = {
        type: 'container',
        item: stored.item,
        cell: { column: 0, row: 0 },
        playerId,
    } as const;
    const full = [...chest, ...contents, bandage];
    const deposit = { ...take, type: 'store-in-chest', player } as const;
    expect(transferChestItem({ ...deposit, locations: full })).toBe(full);
    expect(dismantleBase({ ...remove, locations: full })).toBe(full);
    const available = [...chest, bandage];
    expect(
        transferChestItem({
            ...deposit,
            locations: available,
            player: { ...player, playerId: 'other' },
        }),
    ).toBe(available);
    const loaded = transferChestItem({ ...deposit, locations: available });
    expect(loaded).toEqual([...chest, stored]);
    const pickup = { ...take, player, locations: loaded };
    expect(transferChestItem({ ...pickup, slot: 'east' })).toBe(loaded);
    expect(transferChestItem({ ...pickup, player: playerAt(mill.position) })).toBe(loaded);
    const foreign = [...chest, { ...stored, storageId: workshopCrate.id }];
    expect(transferChestItem({ ...pickup, locations: foreign })).toBe(foreign);
    expect(transferChestItem(pickup)).toEqual(available);
});

test('the refund and retrieval require free adjacent cells and mass in the backpack', () => {
    const fragmented = Array.from({ length: 6 }, (_, index) => ({
        type: 'container' as const,
        playerId,
        cell: { column: (index % 2) * 2, row: Math.floor(index / 2) },
        item: { kind: 'knife' as const, itemId: 'knife-' + String(index) },
    }));
    const heavy = addStarterWeapons([], playerId);
    for (const items of [fragmented, heavy]) {
        const empty = [...chest, ...items];
        expect(dismantleBase({ ...remove, locations: empty })).toBe(empty);
        const loaded = [
            ...empty,
            {
                ...stored,
                item: { kind: 'pistol' as const, itemId: 'pistol', rounds: 3, magazineCapacity: 8 },
            },
        ];
        expect(transferChestItem({ ...take, itemId: 'pistol', player, locations: loaded })).toBe(
            loaded,
        );
    }
});

test('SQLite rejects mismatched planks, orphaned contents, overflow and cooling in a chest', () => {
    const equipment = addStarterWeapons([], playerId);
    const valid = [...chest, ...equipment, stored];
    const read = (rows: readonly unknown[]) => readSavedItems(JSON.stringify(rows), playerId);
    expect(read(valid)).toEqual(valid);
    const corrupt = [
        [...stock, ...equipment, stored],
        [...chest, ...equipment.map(({ item }) => ({ ...stored, item })), stored],
        valid.map((row, index) => (index === 2 ? { ...row, slot: 'east' } : row)),
        valid.map((row, index) => (index === 2 ? { ...row, siteId: farm.id } : row)),
        valid.map((row, index) => (index === 2 ? { ...row, type: 'consumed' } : row)),
        valid.map((row, index) => (index === 2 ? { ...row, playerId } : row)),
        valid.map(row => (row.type === 'chest' ? { ...row, slot: 'outside' } : row)),
        valid.map(row => (row.type === 'foundation' ? { type: 'consumed', item: row.item } : row)),
        valid.map(row =>
            row === stored ? { ...row, item: { ...row.item, chilledAtWorldMs: 42 } } : row,
        ),
    ];
    for (const rows of corrupt) expect(() => read(rows)).toThrow('invalid item location');
});
