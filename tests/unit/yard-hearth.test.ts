import {
    baseSites,
    initialGroundItem,
    pickupSettings,
    workshopHearth,
} from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import { inventoryVersion, isYardHearthCommand, protocolVersion } from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    changeYardHearth,
    dismantleBase,
    installedWalls,
    inventoryWeightGrams,
    isWarmedByHearth,
    lightHearth,
    playerInventory,
    resolveMovement,
    wallObstacles,
} from '@zombi-survive/simulation';
import { generateChunkLoot, loadWorldChunks } from '@zombi-survive/worldgen';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { yardActions } from '../../apps/client/src/yard-hearth.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const [mill, farm] = baseSites;
const playerId = 'builder';
const deck = (siteId: string) =>
    [1, 2].map(index => ({
        type: 'foundation' as const,
        siteId,
        item: { kind: 'plank' as const, itemId: `deadwood:restock:3000:plank:${String(index)}` },
    }));
const player = (position: WorldPosition) => ({
    playerId,
    position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
});
const worldTimeMs = 30000;
const gather = {
    type: 'gather-stones',
    siteId: mill.id,
    itemId: mill.stonePile.item.itemId,
    player: player(mill.stonePile.position),
    locations: deck(mill.id),
    worldTimeMs,
} as const;
const preview = (locations: readonly ItemLocation[]) => {
    const walls = installedWalls(locations);
    if (walls === undefined) throw new Error('Missing foundation');

    return yardActions({
        walls,
        baseRevision: 1,
        items: playerInventory(locations, playerId),
        worldTimeMs,
        ignitionReason: null,
    });
};

test.each(baseSites)(
    'the $id yard stays clear of v1 loot and walls throughout both interaction circles',
    site => {
        const chunks = loadWorldChunks({ positions: [site.position], previousChunks: [] });
        const obstacles = [
            ...chunks.flatMap(chunk => chunk.obstacles),
            ...wallObstacles({
                siteId: site.id,
                sectionIds: site.sections.map(section => section.id),
                gate: { itemId: 'gate', revision: 0, isOpen: false },
            }),
        ];
        const loot = chunks.flatMap(chunk => generateChunkLoot(chunk));
        const { stonePile, yardHearth } = site;
        const entrance = { ...site.position, yMeters: site.position.yMeters + 1 };
        for (const { position } of [stonePile, yardHearth, site.potatoBed]) {
            expect(resolveMovement(entrance, position, obstacles)).toEqual(position);
            for (const item of loot) {
                expect(
                    Math.hypot(
                        position.xMeters - item.position.xMeters,
                        position.yMeters - item.position.yMeters,
                    ),
                ).toBeGreaterThan(pickupSettings.rangeMeters);
            }
            for (const x of [-1, 0, 1]) {
                for (const y of [-1, 0, 1]) {
                    const end = {
                        xMeters: position.xMeters + x * pickupSettings.rangeMeters,
                        yMeters: position.yMeters + y * pickupSettings.rangeMeters,
                    };
                    expect(resolveMovement(position, end, obstacles)).toEqual(end);
                }
            }
        }
        expect(resolveMovement(stonePile.position, yardHearth.position, obstacles)).toEqual(
            yardHearth.position,
        );
    },
);

test.each(baseSites)(
    'one set at $id, one installation and two separate fires down to the last tick',
    site => {
        const { stonePile, yardHearth, id: siteId } = site;
        const pack = (itemId: string, column: number) => ({
            type: 'container' as const,
            playerId,
            cell: { column, row: 0 },
            item: { kind: 'firewood' as const, itemId },
        });
        const fuel = [pack('home', 0), pack('workshop', 2)];
        const locations = [...deck(siteId), ...fuel];
        const collect = {
            ...gather,
            locations,
            siteId,
            itemId: stonePile.item.itemId,
            player: player(stonePile.position),
        };
        const { position } = yardHearth;
        expect(changeYardHearth({ ...collect, player: player(position) })).toBe(locations);
        expect(changeYardHearth({ ...collect, siteId: 'old' })).toBe(locations);
        expect(changeYardHearth({ ...collect, itemId: 'other' })).toBe(locations);
        const stones = changeYardHearth(collect);
        expect(inventoryWeightGrams(playerInventory(stones, playerId))).toBe(1500);
        expect(changeYardHearth({ ...collect, locations: stones })).toBe(stones);
        const build = {
            ...collect,
            type: 'build-hearth' as const,
            locations: stones,
            player: player(position),
        };
        expect(changeYardHearth({ ...build, player: collect.player })).toBe(stones);
        expect(changeYardHearth({ ...build, itemId: 'home' })).toBe(stones);
        expect(changeYardHearth({ ...build, player: { ...build.player, playerId: 'other' } })).toBe(
            stones,
        );
        const built = changeYardHearth(build);
        expect(inventoryWeightGrams(playerInventory(built, playerId))).toBe(1200);
        expect(changeYardHearth({ ...build, locations: built })).toBe(built);
        const ignite = {
            ...build,
            locations: built,
            type: 'light-yard-hearth' as const,
            itemId: 'home',
        };
        expect(changeYardHearth({ ...ignite, locations: stones })).toBe(stones);
        expect(changeYardHearth({ ...ignite, player: collect.player })).toBe(built);
        expect(changeYardHearth({ ...ignite, worldTimeMs: Number.MAX_SAFE_INTEGER })).toBe(built);
        const lit = changeYardHearth(ignite);
        const deadline = worldTimeMs + workshopHearth.burnDurationMs;
        const walls = installedWalls(lit);
        expect(walls?.yard).toEqual({
            hearthUntilWorldMs: deadline,
            stones: 'hearth',
            rackId: null,
        });
        expect(preview(lit)[0]?.dismantling?.disabled).toBe(true);
        expect(changeYardHearth({ ...ignite, locations: lit, itemId: 'workshop' })).toBe(lit);
        expect(inventoryWeightGrams(playerInventory(lit, playerId))).toBe(600);

        const expired = { ...ignite, locations: lit, worldTimeMs: deadline };
        expect(changeYardHearth(expired)).toBe(lit);
        const relit = changeYardHearth({ ...expired, itemId: 'workshop' });
        expect(installedWalls(relit)?.yard?.hearthUntilWorldMs).toBe(
            deadline + workshopHearth.burnDurationMs,
        );
        expect(playerInventory(relit, playerId)).toHaveLength(0);

        const other = lightHearth({
            locations: lit,
            playerId,
            revision: 0,
            itemId: 'workshop',
            worldTimeMs: worldTimeMs + 3000,
            workshop: {
                doorHealth: 4,
                doorOpen: true,
                doorRevision: 0,
                windowOpen: false,
                windowRevision: 0,
                burnerFuel: 0,
            },
        });
        if (other === null) throw new Error('Missing workshop fire');
        expect(other.workshop.hearthUntilWorldMs).toBe(deadline + 3000);
        expect(other.workshop.burnerFuel).toBe(0);
        expect(installedWalls(other.locations)).toEqual(walls);
        const warmth = { workshop: other.workshop, walls, worldTimeMs: deadline - 1 };
        const edge = (distance: number) => ({ ...position, xMeters: position.xMeters + distance });
        expect(isWarmedByHearth({ ...warmth, position: edge(2) })).toBe(true);
        expect(isWarmedByHearth({ ...warmth, position: edge(2.01) })).toBe(false);
        expect(isWarmedByHearth({ ...warmth, position, worldTimeMs: deadline })).toBe(false);
        expect(
            isWarmedByHearth({
                ...warmth,
                position: workshopHearth.position,
                worldTimeMs: deadline,
            }),
        ).toBe(true);

        const remove = {
            siteId,
            sectionId: 'hearth',
            player: build.player,
            locations: other.locations,
            worldTimeMs: deadline,
        };
        expect(dismantleBase({ ...remove, worldTimeMs: deadline - 1 })).toBe(other.locations);
        expect(dismantleBase({ ...remove, player: collect.player })).toBe(other.locations);
        expect(
            dismantleBase({
                ...remove,
                sectionId: 'foundation',
                player: player(entranceAt(site.position)),
            }),
        ).toBe(other.locations);
        const clear = dismantleBase(remove);
        expect(installedWalls(clear)?.yard).toEqual({ stones: 'pile', hearthUntilWorldMs: null });
        expect(clear.some(row => row.item.kind === 'hearthStones')).toBe(false);
        expect(changeYardHearth({ ...collect, locations: clear })).toContainEqual(
            expect.objectContaining({ type: 'container', item: stonePile.item }),
        );
    },
);

const entranceAt = (position: WorldPosition) => ({ ...position, yMeters: position.yMeters + 1 });

test('both action menu and host reject a heavy or full pack, or stones kept elsewhere', () => {
    const heavy = addStarterWeapons(gather.locations, playerId);
    const full = [
        ...gather.locations,
        ...Array.from({ length: 12 }, (_, index) => ({
            type: 'container' as const,
            playerId,
            cell: { column: index % 4, row: Math.floor(index / 4) },
            item: { kind: 'cloth' as const, itemId: String(index) },
        })),
    ];
    for (const [locations, reason] of [
        [heavy, 'тяжёлые'],
        [full, 'ячейку'],
    ] as const) {
        expect(changeYardHearth({ ...gather, locations })).toBe(locations);
        expect(
            preview(locations).find(target => target.kind === 'gather-stones')?.blockedReason,
        ).toContain(reason);
    }
    const imported = [
        ...gather.locations,
        {
            type: 'container' as const,
            playerId,
            cell: { column: 0, row: 0 },
            item: farm.stonePile.item,
        },
    ];
    expect(changeYardHearth({ ...gather, locations: imported })).toBe(imported);
    expect(
        preview(imported).find(target => target.kind === 'gather-stones')?.blockedReason,
    ).toContain('уже в рюкзаке');
    expect(
        preview(imported).find(target => target.kind === 'build-hearth')?.blockedReason,
    ).toBeNull();

    const item = mill.stonePile.item;
    for (const stored of [
        { type: 'storage', storageId: 'supply-chest', item },
        { type: 'storage', storageId: 'workshop-crate', item },
        { type: 'corpse', corpseId: 'body', item },
    ] as const) {
        const locations = [...gather.locations, stored];
        expect(changeYardHearth({ ...gather, locations })).toBe(locations);
        expect(preview(locations)).toHaveLength(1);
        expect(preview(locations)[0]?.blockedReason).toBeTruthy();
    }
    const after = changeYardHearth({
        ...gather,
        locations: [...gather.locations, { type: 'expired', item }],
    });
    expect(after.filter(row => row.item.itemId === item.itemId)).toHaveLength(1);
    expect(playerInventory(after, playerId)).toMatchObject([item]);
});

test('no yard actions on a legacy host, and no ambiguous yard state or unversioned commands', () => {
    const { siteId, itemId } = gather;
    const walls = { siteId, sectionIds: [] };
    const snapshot = createMovementSnapshot('world', 1, gather.player, null);
    const read = (yard: unknown) =>
        readMovementSnapshot({ ...snapshot, baseWalls: { ...walls, yard } });
    expect(
        yardActions({ walls, baseRevision: 1, items: [], worldTimeMs, ignitionReason: null }),
    ).toEqual([]);
    const built = { stones: 'hearth', hearthUntilWorldMs: 0 };
    expect(read(built)?.baseWalls?.yard).toEqual(built);
    for (const invalid of [
        null,
        {},
        { ...built, stones: 'pile' },
        { ...built, hearthUntilWorldMs: null },
        { ...built, hearthUntilWorldMs: -1 },
    ])
        expect(read(invalid)).toBeNull();
    for (const type of ['gather-stones', 'build-hearth', 'light-yard-hearth']) {
        const command = {
            type,
            siteId,
            itemId,
            inventoryVersion,
            protocolVersion,
            baseRevision: 0,
        };
        expect(isYardHearthCommand(command)).toBe(true);
        for (const invalid of [
            { siteId: '' },
            { itemId: ' ' },
            { baseRevision: -1 },
            { baseRevision: undefined },
            { protocolVersion: 0 },
        ])
            expect(isYardHearthCommand({ ...command, ...invalid })).toBe(false);
    }
});

test('a save needs one valid installation, the full matching deck and a canonical pile ID', () => {
    const items = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const hearth = {
        type: 'yard-hearth',
        siteId: mill.id,
        item: mill.stonePile.item,
        hearthUntilWorldMs: 0,
    };
    const read = (parts: unknown[]) =>
        readSavedItems(JSON.stringify([...items, ...parts]), playerId);
    const base = deck(mill.id);
    expect(read([...base, hearth])).toContainEqual(hearth);
    for (const parts of [
        [hearth],
        [...deck(farm.id), hearth],
        [...base, hearth, { ...hearth, item: farm.stonePile.item }],
        [
            ...base,
            hearth,
            { type: 'container', playerId, cell: { column: 1, row: 0 }, item: hearth.item },
        ],
        ...[
            { playerId },
            { cell: { column: 0, row: 0 } },
            { hearthUntilWorldMs: -1 },
            { hearthUntilWorldMs: 1.5 },
            { hearthUntilWorldMs: undefined },
            { item: { ...hearth.item, itemId: 'fake' } },
        ].map(fields => [...base, { ...hearth, ...fields }]),
    ])
        expect(() => read(parts)).toThrow(/invalid item/);
});
