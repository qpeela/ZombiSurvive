import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { workshopTap, workshopWater } from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import { inventoryVersion, protocolVersion } from '@zombi-survive/protocol';
import {
    drinkWater,
    fillBottle,
    initialPlayerNeeds,
    isTapRunning,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';
import { SoloWorldStore } from '../../apps/server/src/solo-world-store.ts';

const playerId = 'solo';
const { itemId } = workshopWater.item;
const empty = {
    type: 'container',
    playerId,
    cell: { column: 0, row: 0 },
    item: { kind: 'waterBottle', itemId, servings: 0 },
} as const;
const command = {
    type: 'fill-bottle',
    protocolVersion,
    inventoryVersion,
    itemId,
    revision: 0,
} as const;
const sessions = (position: WorldPosition) =>
    new Map([
        [
            'session',
            createMovementSnapshot(
                'world',
                1,
                {
                    playerId,
                    position,
                    stamina: 1,
                    isExhausted: false,
                    isSneaking: false,
                    noiseRadiusMeters: 0,
                },
                null,
            ),
        ],
    ]);

test('tap checks position at execution, life, ownership and current contents before committing once', () => {
    const pickup = new LocalWorldPickup([empty]);
    const near = sessions(workshopTap.position);
    const step = (players: ReturnType<typeof sessions>, health = 100) => {
        pickup.step(players, () => health, undefined, undefined, { isTapRunning: true });
    };
    pickup.receiveSupplyUse('session', command);
    step(sessions({ xMeters: -64, yMeters: 0 }));
    pickup.receiveSupplyUse('session', command);
    step(near, 0);
    for (const invalid of [
        { itemId: 'gone' },
        { revision: 1 },
        { revision: -1 },
        { inventoryVersion: -1 },
    ]) {
        pickup.receiveSupplyUse('session', { ...command, ...invalid });
        step(near);
    }
    expect(pickup.takePendingSave()).toBeNull();

    pickup.receiveSupplyUse('session', command);
    step(near);
    expect(pickup.takePendingSave()).toEqual([
        { ...empty, item: { ...empty.item, servings: 1, revision: 1 } },
    ]);
    pickup.confirmSave();
    for (const revision of [0, 1]) {
        pickup.receiveSupplyUse('session', { ...command, revision });
        step(near);
        expect(pickup.takePendingSave()).toBeNull();
    }
});

test('refill and drink replays cannot affect a later serving or an unowned bottle', () => {
    const input = { locations: [empty], playerId, itemId, revision: 0, needs: initialPlayerNeeds };
    expect(fillBottle({ ...input, playerId: 'other' })).toBe(input.locations);
    const locations = fillBottle(input);
    expect(drinkWater({ ...input, locations }).locations).toBe(locations);
    const after = drinkWater({ ...input, locations, revision: 1 });
    expect(after.locations).toEqual([{ ...empty, item: { ...empty.item, revision: 1 } }]);
    expect(fillBottle({ ...input, locations: after.locations })).toBe(after.locations);
    expect(fillBottle({ ...input, locations: after.locations, revision: 1 })).not.toBe(
        after.locations,
    );
});

test('water cannot push the backpack over its weight limit', () => {
    const locations: ItemLocation[] = [
        empty,
        ...[0, 1, 2].map(row => ({
            type: 'container' as const,
            playerId,
            cell: { column: 1, row },
            item: { itemId: String(row), kind: 'crowbar' as const },
        })),
        {
            type: 'container',
            playerId,
            cell: { column: 2, row: 1 },
            item: { kind: 'bandage', itemId: 'bandage' },
        },
        {
            type: 'container',
            playerId,
            cell: { column: 2, row: 2 },
            item: { kind: 'ration', itemId: 'ration' },
        },
    ];
    expect(fillBottle({ locations, itemId, playerId, revision: 0 })).toBe(locations);
});

test('the last instant before shutoff permits a refill but the boundary rejects it', () => {
    const connectedAtMs = 9 * workshopTap.supplyDurationMs;
    const cutoff = connectedAtMs + workshopTap.supplyDurationMs;
    const attempt = (worldTimeMs: number) => {
        const pickup = new LocalWorldPickup([empty]);
        pickup.receiveSupplyUse('session', command);
        pickup.step(sessions(workshopTap.position), undefined, undefined, undefined, {
            isTapRunning: isTapRunning({ worldTimeMs, connectedAtMs }),
        });

        return pickup.takePendingSave();
    };

    expect(attempt(cutoff - 1)?.[0]?.item).toMatchObject({ servings: 1 });
    expect(attempt(cutoff)).toBeNull();
    expect(attempt(cutoff + 1)).toBeNull();
});

test('a v24 world gets its own full day of supply exactly once and stays dry on restart', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-water-clock-'));
    const path = join(directory, 'world.sqlite');
    const connectedAtMs = 7 * workshopTap.supplyDurationMs;
    const stores: SoloWorldStore[] = [];
    const open = () => {
        const store = new SoloWorldStore(path);
        stores.push(store);

        return store;
    };

    try {
        const original = open();
        original.savePosition(workshopTap.position, connectedAtMs);
        original.close();
        const db = new DatabaseSync(path);
        try {
            db.exec(
                'ALTER TABLE solo_world DROP COLUMN water_connected_ms; PRAGMA user_version=24',
            );
        } finally {
            db.close();
        }

        const migrated = open();
        expect(migrated.waterConnectedAtMs).toBe(connectedAtMs);
        const cutoff = connectedAtMs + workshopTap.supplyDurationMs;
        migrated.savePosition(workshopTap.position, cutoff - 1);
        migrated.close();

        const before = open();
        expect(
            isTapRunning({
                worldTimeMs: before.initialWorldTimeMs,
                connectedAtMs: before.waterConnectedAtMs,
            }),
        ).toBe(true);
        before.savePosition(workshopTap.position, cutoff);
        before.close();

        const after = open();
        expect(after.waterConnectedAtMs).toBe(connectedAtMs);
        expect(
            isTapRunning({
                worldTimeMs: after.initialWorldTimeMs,
                connectedAtMs: after.waterConnectedAtMs,
            }),
        ).toBe(false);
    } finally {
        for (const store of stores) store.close();
        rmSync(directory, { recursive: true, force: true });
    }
});
