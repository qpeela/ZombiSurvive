import {
    baseSites,
    corpseSettings,
    garden,
    hungerSettings,
    initialGroundItem,
    workshopHearth,
} from '@zombi-survive/content';
import { type ItemLocation, rackItemId } from '@zombi-survive/domain';
import {
    inventoryVersion,
    isAppleCommand,
    isDryTomatoCommand,
    isPickupSnapshot,
    isYardHearthCommand,
    protocolVersion,
} from '@zombi-survive/protocol';
import {
    addStarterWeapons,
    changeYardHearth,
    dismantleBase,
    foodSpoilsAtWorldMs,
    foresterRackId,
    harvestTomato,
    initialPlayerNeeds,
    installedWalls,
    inventoryWeightGrams,
    isFoodSpoiled,
    playerInventory,
    startTomatoRegrowth,
    stepTomatoDrying,
    takeDryingRack,
    useApple,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { readMovementSnapshot } from '../../apps/client/src/movement-contract.ts';
import { yardActions } from '../../apps/client/src/yard-hearth.ts';
import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { readSavedItems } from '../../apps/server/src/saved-item.ts';

const hour = 3_600_000;
const [mill, farm] = baseSites;
const { id: siteId } = mill;
const playerId = 'gardener';
const player = {
    playerId,
    position: mill.yardHearth.position,
    stamina: 1,
    isExhausted: false,
    isSneaking: false,
    noiseRadiusMeters: 0,
};
const movement = createMovementSnapshot('world', 1, player, null);
const versions = { inventoryVersion, protocolVersion, baseRevision: 10 };
const deck = [1, 2].map(index => ({
    type: 'foundation' as const,
    siteId,
    item: { kind: 'plank' as const, itemId: `deadwood:restock:3000:plank:${String(index)}` },
}));
const hearth = {
    type: 'yard-hearth',
    siteId,
    item: mill.stonePile.item,
    hearthUntilWorldMs: 14 * hour,
} as const;
const rackId = rackItemId(1);
const rack = { kind: 'dryingRack', itemId: rackId } as const;
const mounted = { type: 'hearth-rack', item: rack, siteId } as const;
const carried = { type: 'container', item: rack, playerId, cell: { column: 0, row: 0 } } as const;
const install = { ...versions, type: 'install-rack', itemId: rackId, siteId } as const;
const detach = { ...install, type: 'detach-rack' } as const;
const fruit = {
    type: 'container',
    playerId,
    cell: { column: 3, row: 2 },
    item: { kind: 'tomato', itemId: garden.seeds.itemId, harvestedAtWorldMs: hour },
} as const;
const dry = {
    ...versions,
    type: 'dry-tomato',
    itemId: fruit.item.itemId,
    rackId,
    hearthSiteId: siteId,
    hearthUntilWorldMs: hearth.hearthUntilWorldMs,
    sequence: 1,
} as const;
const batch = {
    ...dry,
    playerId,
    ticks: workshopHearth.dryTomatoTicks,
    worldTimeMs: 13 * hour - 1,
    locations: [...deck, hearth, mounted, fruit],
    workshop: {
        doorOpen: true,
        windowOpen: false,
        doorHealth: 4,
        windowRevision: 0,
        doorRevision: 0,
        hearthUntilWorldMs: hearth.hearthUntilWorldMs,
    },
};
const dried = { ...fruit, item: { ...fruit.item, kind: 'dried-tomato' } } as const;

test('mount, remove, and dismantle only in order, preserving the unique rack across retries', () => {
    const worldTimeMs = hearth.hearthUntilWorldMs;
    const locations = [...deck, hearth, carried];
    const request = { ...install, locations, player, worldTimeMs };
    for (const change of [
        { siteId: farm.id },
        { itemId: rackItemId(2) },
        { player: { ...player, playerId: 'other' } },
        { player: { ...player, position: workshopHearth.position } },
    ])
        expect(changeYardHearth({ ...request, ...change })).toBe(locations);

    const empty = [...deck, carried];
    expect(changeYardHearth({ ...request, locations: empty })).toBe(empty);
    const fitted = changeYardHearth(request);
    expect(fitted).toEqual([...deck, hearth, mounted]);
    expect(changeYardHearth({ ...request, locations: fitted })).toBe(fitted);
    expect(foresterRackId(fitted)).toBeNull();
    expect(takeDryingRack({ locations: fitted, playerId, itemId: rackId })).toBe(fitted);
    const dismantle = { player, worldTimeMs, siteId, sectionId: 'hearth' };
    expect(dismantleBase({ ...dismantle, locations: fitted })).toBe(fitted);
    const remove = { ...request, ...detach, locations: fitted };
    expect(changeYardHearth({ ...remove, itemId: rackItemId(2) })).toBe(fitted);
    const returned = changeYardHearth(remove);
    expect(returned).toEqual(locations);
    expect(changeYardHearth({ ...remove, locations: returned })).toBe(returned);
    expect(dismantleBase({ ...dismantle, locations: returned })).toEqual([...deck, carried]);
});

test('both preview and host require 400 g and a free square to remove the rack', () => {
    const starter = addStarterWeapons([], playerId);
    const light = starter.filter(row => row.item.kind !== 'axe');
    const heavy = starter.map(row =>
        row.type === 'container' ? { ...row, cell: { ...row.cell, row: 0 } } : row,
    );
    for (const [pack, message] of [
        [heavy, '300 г'],
        [light, '2 × 2'],
    ] as const) {
        const locations = [...deck, hearth, mounted, ...pack];
        const walls = installedWalls(locations);
        if (!walls) throw new Error('No foundation');
        const worldTimeMs = hearth.hearthUntilWorldMs;
        const items = playerInventory(locations, playerId);
        const [target] = yardActions({
            walls,
            worldTimeMs,
            items,
            baseRevision: 10,
            ignitionReason: null,
        });
        expect(target?.rack?.reason).toContain(message);
        expect(changeYardHearth({ ...detach, locations, worldTimeMs, player })).toBe(locations);
        expect(foresterRackId(locations)).toBeNull();
    }
});

test('a late drying keeps the cell, ID, age and nutrition and cannot be repeated', () => {
    const { ticks, worldTimeMs, locations } = batch;
    expect(stepTomatoDrying({ ...batch, ticks: ticks - 1 })?.locations).toBe(locations);
    const result = stepTomatoDrying(batch);
    if (!result) throw new Error('Missing dried tomato');
    expect(result.locations).toEqual([...deck, hearth, mounted, dried]);
    expect(inventoryWeightGrams(playerInventory(result.locations, playerId))).toBe(30);
    expect(stepTomatoDrying({ ...batch, ...result })).toBeNull();
    expect(foodSpoilsAtWorldMs(dried.item, worldTimeMs)).toBe(49 * hour);
    expect(isFoodSpoiled(fruit.item, 13 * hour)).toBe(true);
    expect(isFoodSpoiled(dried.item, 13 * hour)).toBe(false);

    const needs = { ...initialPlayerNeeds, hungerMs: 5 * hour };
    const eat = {
        ...result,
        needs,
        playerId,
        itemId: dry.itemId,
        kind: 'eat-dried-tomato',
        worldTimeMs: 49 * hour - 1,
    } as const;
    expect(useApple({ ...eat, kind: 'eat-tomato' }).locations).toBe(result.locations);
    expect(useApple({ ...eat, kind: 'discard-dried-tomato' }).locations).toBe(result.locations);
    const eaten = useApple(eat);
    expect(eaten.needs.hungerMs).toBe(needs.hungerMs - hungerSettings.appleReliefMs);
    expect(useApple({ ...eat, ...eaten })).toEqual(eaten);
    const expired = { ...eat, worldTimeMs: 49 * hour };
    expect(useApple(expired).locations).toBe(result.locations);
    const discarded = useApple({ ...expired, kind: 'discard-dried-tomato' });
    expect(discarded.needs).toBe(needs);
    expect(discarded.locations.at(-1)).toEqual({ type: 'consumed', item: dried.item });
});

test('neither a different fire nor a missing rack, missing ingredient or spoiled tomato can finish drying', () => {
    for (const ticks of [1, batch.ticks]) {
        for (const change of [
            { locations: [...deck, mounted, fruit] },
            { locations: [...deck, hearth, fruit] },
            { locations: [...deck, hearth, mounted] },
            {
                locations: [
                    ...deck,
                    hearth,
                    mounted,
                    { ...fruit, item: { ...fruit.item, kind: 'apple' as const } },
                ],
            },
            { hearthSiteId: farm.id },
            { rackId: rackItemId(2) },
            { hearthUntilWorldMs: hearth.hearthUntilWorldMs + hour },
            { itemId: 'other' },
            { playerId: 'other' },
            { worldTimeMs: 13 * hour },
            {
                worldTimeMs: hearth.hearthUntilWorldMs,
                locations: [
                    hearth,
                    mounted,
                    { ...fruit, item: { ...fruit.item, harvestedAtWorldMs: 13 * hour } },
                ],
            },
        ])
            expect(stepTomatoDrying({ ...batch, ticks, ...change })).toBeNull();
    }
});

test('rack and drying commands validate the exact generation, hearth, versions and base revision', () => {
    for (const action of [install, detach]) {
        expect(isYardHearthCommand(action)).toBe(true);
        expect(isYardHearthCommand({ ...action, itemId: 'forester-rack:0' })).toBe(false);
        const pickup = new LocalWorldPickup([...deck, hearth, carried]);
        const queue = (baseRevision: number) => {
            pickup.receiveSupplyUse('a', action);

            return pickup.step(new Map([['a', movement]]), undefined, undefined, undefined, {
                isTapRunning: false,
                baseRevision,
            });
        };
        expect(queue(11)).toEqual([]);
        expect(queue(10)).toMatchObject([{ command: action }]);
    }
    expect(isDryTomatoCommand(dry)).toBe(true);
    for (const change of [
        { baseRevision: undefined },
        { hearthSiteId: undefined },
        { hearthUntilWorldMs: 0 },
        { rackId: 'station-gutter:1' },
        { itemId: '' },
        { sequence: 0 },
        { inventoryVersion: 0 },
    ])
        expect(isDryTomatoCommand({ ...dry, ...change })).toBe(false);

    const read = (rackId: unknown) =>
        readMovementSnapshot({
            ...movement,
            baseWalls: {
                ...installedWalls(batch.locations),
                yard: { stones: 'hearth', hearthUntilWorldMs: 0, rackId },
            },
        });
    expect(read(rackId)?.baseWalls?.yard?.rackId).toBe(rackId);
    expect(read('forester-rack:0')).toBeNull();
    expect(read(null)?.baseWalls?.yard?.rackId).toBeNull();
    for (const type of ['eat-dried-tomato', 'discard-dried-tomato'])
        expect(isAppleCommand({ ...versions, itemId: dry.itemId, type })).toBe(true);
});

test('death leaves the rack installed while the dried fruit follows the body and expires alone', () => {
    const body = {
        playerId,
        position: player.position,
        corpseId: 'body',
        diedAtMs: 1000,
        expiresAtMs: 1000 + corpseSettings.lifetimeMs,
    };
    const pickup = new LocalWorldPickup([...deck, hearth, mounted, dried], [], () => body.diedAtMs);
    const legacy = { supportsDriedTomato: false };
    expect(pickup.snapshot(movement, legacy).items).toEqual([]);
    expect(isPickupSnapshot(pickup.snapshot(movement))).toBe(true);
    pickup.stageDeath(body);
    expect(pickup.takePendingSave()).toEqual([
        ...deck,
        hearth,
        mounted,
        { type: 'corpse', corpseId: body.corpseId, item: dried.item },
    ]);
    pickup.confirmSave();
    pickup.setCorpses([body]);
    expect(pickup.snapshot(movement, legacy).corpses?.[0]?.items).toEqual([]);
    expect(pickup.snapshot(movement).corpses?.[0]?.items).toEqual([dried.item]);
    expect(pickup.stageExpiry(body.expiresAtMs)).toEqual([]);
    const after = pickup.takePendingSave();
    if (!after) throw new Error('Missing expiry');
    expect(after).toContainEqual(mounted);
    expect(foresterRackId(after)).toBeNull();
    expect(after).toContainEqual({ type: 'expired', item: dried.item });
});

test('old hearth saves remain valid and a saved rack requires one matching hearth and no other owner', () => {
    const starter = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const restore = (...rows: unknown[]) =>
        readSavedItems(JSON.stringify([...starter, ...deck, ...rows]), playerId);
    expect(installedWalls(restore(hearth))?.yard?.rackId).toBeNull();
    expect(installedWalls(restore(mounted, hearth))?.yard?.rackId).toBe(rackId);
    for (const rows of [
        [mounted],
        [hearth, { ...mounted, siteId: farm.id }],
        [hearth, mounted, carried],
        [hearth, { ...mounted, playerId }],
        [hearth, { ...mounted, storageId: 'supply-chest' }],
        [hearth, mounted, { type: 'expired', item: { ...rack, itemId: rackItemId(2) } }],
    ])
        expect(() => restore(...rows)).toThrow('invalid item');
});

test('the first dried tomato and a later dried fruit survive reloading and do not block regrowth', () => {
    const starter = addStarterWeapons([{ type: 'ground', item: initialGroundItem }], playerId);
    const restore = (rows: readonly ItemLocation[]) =>
        readSavedItems(JSON.stringify([...starter, ...rows]), playerId, [garden.seeds]);
    const seed = startTomatoRegrowth(hour);
    const second = { ...dried.item, itemId: seed.item.itemId, harvestedAtWorldMs: 49 * hour };
    const plot = {
        ...startTomatoRegrowth(49 * hour),
        wateredAtWorldMs: 79 * hour,
        grownMs: 30 * hour,
    };
    const first = { type: 'consumed', item: dried.item } as const;
    const rows = restore([first, { type: 'consumed', item: second }, plot]);
    const next = harvestTomato({
        locations: rows,
        playerId,
        itemId: plot.item.itemId,
        worldTimeMs: 97 * hour,
    });
    expect(next).toContainEqual(first);
    expect(next.some(row => row.item.itemId === second.itemId)).toBe(false);
    expect(next.find(row => row.item.itemId === plot.item.itemId)?.item.kind).toBe('tomato');
    expect(readSavedItems(JSON.stringify(next), playerId, [garden.seeds])).toEqual(next);
});
