import { clubMaxDurability, workbench } from '@zombi-survive/content';
import { copyItem, type ItemLocation } from '@zombi-survive/domain';
import { inventoryVersion, isRepairClubCommand, protocolVersion } from '@zombi-survive/protocol';
import { expect, test } from 'vitest';

import { LocalWorldPickup } from '../../apps/server/src/local-world-pickup.ts';
import { LocalWorldRepair } from '../../apps/server/src/local-world-repair.ts';
import { createMovementSnapshot } from '../../apps/server/src/movement-contract.ts';

const playerId = 'owner';
const command = {
    type: 'repair-club',
    kitId: workbench.kit.itemId,
    itemId: 'owner:club',
    sequence: 1,
    durability: 0,
    protocolVersion,
    inventoryVersion,
} as const;
const club = {
    type: 'container',
    playerId,
    cell: { column: 1, row: 1 },
    item: { kind: 'club', itemId: command.itemId, durability: 0 },
} as const;
const kit = {
    type: 'container',
    playerId,
    cell: { column: 2, row: 1 },
    item: copyItem(workbench.kit),
} as const;
const setup = () => {
    const repair = new LocalWorldRepair();
    const pickup = new LocalWorldPickup([club, kit]);
    const tick = (count = 1, meters = 0, health = 100) => {
        const position = { ...workbench.position, xMeters: workbench.position.xMeters + meters };
        const snapshot = createMovementSnapshot(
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
        );
        const sessions = new Map([['session', snapshot]]);
        let completed = 0;
        for (let i = 0; i < count; i++) if (repair.step(sessions, pickup, health)) completed++;
        return completed;
    };

    return { repair, pickup, tick };
};

test('a broken club and a kit stay unchanged until one atomic, confirmed repair', () => {
    const { repair, pickup, tick } = setup();
    expect(isRepairClubCommand(command)).toBe(true);
    expect(isRepairClubCommand({ ...command, sequence: 0 })).toBe(false);
    expect(isRepairClubCommand({ ...command, durability: -1 })).toBe(false);
    repair.request('session', command);
    tick(workbench.repairTicks - 1);
    expect(pickup.takePendingSave()).toBeNull();
    expect(repair.snapshot()).toEqual({ repairingClubId: command.itemId });
    repair.request('session', command);
    expect(tick()).toBe(1);
    const result = [
        { ...club, item: { ...club.item, durability: 4 } },
        { type: 'consumed', item: kit.item },
    ];
    expect(pickup.takePendingSave()).toEqual(result);
    pickup.confirmSave();
    repair.request('session', command);
    repair.request('session', { ...command, sequence: 2 });
    expect(tick(workbench.repairTicks)).toBe(0);
    expect(pickup.takePendingSave()).toBeNull();
    expect(pickup.stagedLocations()).toEqual(result);
});

test.each(['cancel', 'distance', 'death', 'leave'])(
    'repair stops on %s without spending the kit',
    reason => {
        const { repair, pickup, tick } = setup();
        repair.request('session', command);
        tick(workbench.repairTicks - 1);
        if (reason === 'distance') tick(1, 2);
        if (reason === 'death') tick(1, 0, 0);
        if (reason === 'cancel') repair.cancel('session');
        if (reason === 'leave') repair.leave('session');

        if (reason !== 'leave') repair.request('session', command);
        expect(tick(workbench.repairTicks)).toBe(0);
        expect(repair.snapshot()).toEqual({});
        expect(pickup.takePendingSave()).toBeNull();
        expect(pickup.stagedLocations()).toEqual([club, kit]);
    },
);

test('a stale target, an intact club and a kit moved out of the backpack all abort', () => {
    const { repair, pickup, tick } = setup();
    repair.request('session', { ...command, durability: 1 });
    tick();
    expect(repair.snapshot()).toEqual({});
    const intact = { ...club, item: { kind: 'club', itemId: command.itemId } } as const;
    pickup.stageLocations([intact, kit]);
    repair.request('session', { ...command, sequence: 2, durability: clubMaxDurability });
    expect(tick(workbench.repairTicks)).toBe(0);
    expect(pickup.stagedLocations()).toEqual([intact, kit]);

    pickup.stageLocations([club, kit]);
    repair.request('session', { ...command, sequence: 3 });
    tick(workbench.repairTicks - 1);
    const changed: ItemLocation[] = [club, { ...kit, playerId: 'somebody-else' }];
    pickup.stageLocations(changed);
    tick();
    expect(repair.snapshot()).toEqual({});
    expect(pickup.stagedLocations()).toEqual(changed);
});
