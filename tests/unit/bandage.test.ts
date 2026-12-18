import { workshopCrate } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';
import { inventoryVersion, isUseBandageCommand, protocolVersion } from '@zombi-survive/protocol';
import { stepBleeding, useBandage } from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

const locations: readonly ItemLocation[] = [
    {
        type: 'container',
        playerId: 'solo',
        item: { itemId: 'b1', kind: 'bandage' },
        cell: { column: 0, row: 0 },
    },
    {
        type: 'container',
        playerId: 'solo',
        item: { itemId: 'b2', kind: 'bandage' },
        cell: { column: 0, row: 1 },
    },
];
const player = { playerId: 'solo', health: 1, bleedingTicks: 1 };

test('a concrete bandage stops the last bleeding tick without healing or mutating its inputs', () => {
    const result = useBandage({ locations, player, itemId: 'b1' });
    expect(stepBleeding(result.player)).toEqual({ ...player, bleedingTicks: 0, firstAidXp: 1 });
    expect(result.locations).toEqual([locations[1]]);
    expect(locations).toHaveLength(2);
    expect(player.bleedingTicks).toBe(1);
    const duplicate = useBandage({ ...result, itemId: 'b1' });
    expect(duplicate).toEqual(result);
    // A delayed duplicate cannot consume another item, even after a new wound.
    expect(useBandage({ ...result, player, itemId: 'b1' }).locations).toBe(result.locations);
});

test.each([
    { player: { ...player, health: 0 }, itemId: 'b1' },
    { player: { ...player, bleedingTicks: 0 }, itemId: 'b1' },
    { player: { ...player, playerId: 'foreign' }, itemId: 'b1' },
    { player, itemId: 'missing' },
])('invalid bandage use leaves the item and wound untouched: %j', input => {
    expect(useBandage({ locations, ...input })).toEqual({ locations, player: input.player });
});

test('ground items and weapons cannot be used as bandages', () => {
    const ground: ItemLocation = {
        type: 'ground',
        item: { itemId: 'g', kind: 'bandage', position: { xMeters: 0, yMeters: 0 } },
    };
    const weapon: ItemLocation = {
        type: 'container',
        playerId: 'solo',
        item: { itemId: 'w', kind: 'knife' },
        cell: { column: 0, row: 0 },
    };
    for (const location of [ground, weapon]) {
        const input = [location];
        expect(
            useBandage({ locations: input, player, itemId: location.item.itemId }).locations,
        ).toBe(input);
    }
});

test('bandage command validates concrete ID and both versions at the network boundary', () => {
    const command = { type: 'use-bandage', itemId: 'b1', protocolVersion, inventoryVersion };
    expect(isUseBandageCommand(JSON.parse(JSON.stringify(command)))).toBe(true);
    for (const value of [
        null,
        [],
        {},
        { ...command, type: 'pickup-item' },
        { ...command, itemId: '' },
        { ...command, itemId: ' b1' },
        { ...command, itemId: 'x'.repeat(129) },
        { ...command, protocolVersion: 4 },
        { ...command, inventoryVersion: 1 },
    ]) {
        expect(isUseBandageCommand(value)).toBe(false);
    }
});

test('targeting a specific wound never falls back to another wound or consumes twice', () => {
    const injured = {
        ...player,
        wounds: [
            { id: 2, area: 'arm', status: 'bleeding' },
            { id: 4, area: 'leg', status: 'bleeding' },
        ] as const,
    };
    const request = { player: injured, locations, itemId: 'b1', woundId: 4 };
    expect(useBandage({ ...request, woundId: 3 }).locations).toBe(locations);
    const treated = useBandage(request);
    expect(treated.player).toMatchObject({
        bleedingTicks: 1,
        wounds: [{ status: 'bleeding' }, { status: 'bandaged' }],
    });
    expect(treated.player.firstAidXp).toBe(1);
    expect(useBandage({ ...treated, itemId: 'b2', woundId: 4 })).toEqual(treated);
    expect(useBandage({ ...treated, itemId: 'b2', woundId: 2 }).player.firstAidXp).toBe(2);
    expect(useBandage({ ...treated, itemId: 'b2', woundId: 2 }).player.bleedingTicks).toBe(0);
});

test.each([workshopCrate.stock.itemId, workshopCrate.cloth.itemId])(
    'using workshop bandage %s leaves a durable spent record',
    itemId => {
        const item = { kind: 'bandage', itemId } as const;
        const result = useBandage({
            locations: [
                { type: 'container', playerId: player.playerId, cell: { row: 0, column: 0 }, item },
            ],
            itemId,
            player,
        });
        expect(result.locations).toEqual([{ type: 'consumed', item }]);
        expect(result.player.bleedingTicks).toBe(0);
        expect(useBandage({ ...result, itemId, player }).locations).toBe(result.locations);
    },
);
