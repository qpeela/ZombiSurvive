import { combatSettings } from '@zombi-survive/content';
import { isHealthSnapshot } from '@zombi-survive/protocol';
import { expect, test } from 'vitest';

import { LocalWorldCombat } from '../../apps/server/src/local-world-combat.ts';
import { LocalWorldMovement } from '../../apps/server/src/local-world-movement.ts';

const setup = () => {
    const movement = new LocalWorldMovement('world', 'solo');
    movement.join('first');
    movement.join('tab');
    movement.join('friend', 'friend');
    const combat = new LocalWorldCombat(undefined, () => 0.99);
    const zombie = {
        zombieId: 'zombie',
        targetPlayerId: 'solo',
        position: { xMeters: -0.9, yMeters: 0 },
    };
    const snapshots = new Map(['first', 'tab', 'friend'].map(id => [id, movement.snapshot(id)]));
    const step = () => {
        combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    };

    return { movement, combat, zombie, snapshots, step };
};

test('tabs share health and cannot multiply hits; other players are unaffected', () => {
    const { movement, combat, step } = setup();
    for (let tick = 0; tick < 20; tick++) step();
    const snapshot = combat.snapshot(movement.snapshot('first'));
    expect(isHealthSnapshot(snapshot)).toBe(true);
    expect(snapshot.health).toBe(90);
    expect(combat.snapshot(movement.snapshot('tab'))).toEqual(snapshot);
    expect(combat.snapshot(movement.snapshot('friend')).health).toBe(100);
    Object.assign(snapshot, { health: 999 });
    expect(combat.snapshot(movement.snapshot('first')).health).toBe(90);
});

test('a confirmed attack starts combat, another extends it, and quiet steps clear it', () => {
    const { combat, movement, snapshots } = setup();
    combat.step({ zombies: [], snapshots, obstacles: [] });
    const quietStep = (): void => {
        combat.step({ zombies: [], snapshots: new Map(), obstacles: [] });
    };

    combat.markAttack('solo');
    expect(combat.snapshot(movement.snapshot('first')).combatTicks).toBe(
        combatSettings.combatDurationTicks,
    );
    for (let tick = 0; tick < 50; tick++) quietStep();
    combat.markAttack('solo');
    expect(combat.snapshot(movement.snapshot('tab')).combatTicks).toBe(
        combatSettings.combatDurationTicks,
    );
    for (let tick = 0; tick < combatSettings.combatDurationTicks - 1; tick++) quietStep();
    expect(combat.remainingCombatTicks('solo')).toBe(1);
    quietStep();
    expect(combat.remainingCombatTicks('solo')).toBe(0);
    expect(combat.snapshot(movement.snapshot('first')).combatTicks).toBe(0);
});

test('damage starts combat while rejected attacks and respawn do not carry old combat', () => {
    const { combat, movement, step } = setup();
    combat.markAttack('unknown');
    expect(combat.remainingCombatTicks('unknown')).toBe(0);
    for (let tick = 0; tick < combatSettings.attackIntervalTicks; tick++) step();
    expect(combat.remainingCombatTicks('solo')).toBe(combatSettings.combatDurationTicks);
    combat.respawnPlayer('solo');
    expect(combat.remainingCombatTicks('solo')).toBe(0);
    expect(combat.snapshot(movement.snapshot('first')).health).toBe(combatSettings.maxHealth);
});

test('disconnect cancels windup without healing and reconnect requires a full attack delay', () => {
    const { movement, combat, zombie, step } = setup();
    for (let tick = 0; tick < 39; tick++) step();
    combat.step({ zombies: [zombie], snapshots: new Map(), obstacles: [] });
    movement.leave('first');
    movement.leave('tab');
    movement.join('rejoined');
    const connected = new Map([['rejoined', movement.snapshot('rejoined')]]);
    expect(combat.snapshot(movement.snapshot('rejoined')).health).toBe(90);
    for (let tick = 0; tick < 19; tick++)
        combat.step({ zombies: [zombie], snapshots: connected, obstacles: [] });
    expect(combat.snapshot(movement.snapshot('rejoined')).health).toBe(90);
    combat.step({ zombies: [zombie], snapshots: connected, obstacles: [] });
    expect(combat.snapshot(movement.snapshot('rejoined')).health).toBe(80);
});

test('each zombie has an independent attack interval and damage accumulates without negative HP', () => {
    const { combat, movement, zombie, snapshots } = setup();
    const zombies = Array.from({ length: 12 }, (_, index) => ({
        ...zombie,
        zombieId: `z-${String(index)}`,
    }));
    for (let tick = 0; tick < 20; tick++) combat.step({ zombies, snapshots, obstacles: [] });
    expect(combat.snapshot(movement.snapshot('first')).health).toBe(0);
    combat.step({ zombies: [], snapshots, obstacles: [] });
    combat.step({ zombies, snapshots, obstacles: [] });
    expect(combat.snapshot(movement.snapshot('first')).health).toBe(0);
});

test.each([63, 0])('restored %s HP is shared across tabs and never healed on reconnect', health => {
    const { movement, snapshots } = setup();
    const initial = { playerId: 'solo', health, bleedingTicks: 0 };
    const combat = new LocalWorldCombat(initial);
    initial.health = 100;
    combat.step({ zombies: [], snapshots, obstacles: [] });
    expect(combat.snapshot(movement.snapshot('first')).health).toBe(health);
    expect(combat.snapshot(movement.snapshot('tab')).health).toBe(health);
    movement.leave('first');
    movement.join('rejoined');
    expect(combat.snapshot(movement.snapshot('rejoined')).health).toBe(health);
});

test('only actual zombie hits roll a wound; tabs share one interval, even when disconnected', () => {
    const { movement, zombie, snapshots } = setup();
    let rolls = 0;
    const combat = new LocalWorldCombat(undefined, () => {
        rolls++;
        return 0;
    });
    for (let tick = 0; tick < 19; tick++)
        combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    expect(rolls).toBe(0);
    combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    expect(rolls).toBe(3);
    expect(combat.snapshot(movement.snapshot('first')).bleedingTicks).toBe(100);
    for (let tick = 0; tick < 20; tick++)
        combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    expect(rolls).toBe(6);
    expect(combat.bleedingTicks('solo')).toBe(80);
    for (let tick = 0; tick < 80; tick++)
        combat.step({ zombies: [], snapshots: new Map(), obstacles: [] });
    expect(combat.snapshot(movement.snapshot('first'))).toMatchObject({
        health: 79,
        bleedingTicks: 100,
    });
    expect(combat.snapshot(movement.snapshot('tab'))).toEqual(
        combat.snapshot(movement.snapshot('first')),
    );
    expect(combat.health('friend')).toBe(100);
    expect(combat.bleedingTicks('friend')).toBe(0);
});

test('bleeding is processed before a same-step zombie hit, and zero HP cannot be hit again', () => {
    const { movement, zombie, snapshots } = setup();
    const combat = new LocalWorldCombat(
        { playerId: 'solo', health: 11, bleedingTicks: 20 },
        () => 0,
    );
    for (let tick = 0; tick < 20; tick++)
        combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    expect(combat.snapshot(movement.snapshot('first'))).toMatchObject({
        health: 0,
        bleedingTicks: 100,
    });
    for (let tick = 0; tick < 200; tick++)
        combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    expect(combat.health('solo')).toBe(0);
    expect(combat.bleedingTicks('solo')).toBe(100);
});

test('two rolled areas share the original timer and quick treatment selects the oldest open wound', () => {
    const { movement, zombie, snapshots } = setup();
    const rolls = [0.1, 0.5, 0.2, 0.2];
    const combat = new LocalWorldCombat(undefined, () => rolls.shift() ?? 0.9);
    for (let i = 0; i < 40; i++) combat.step({ zombies: [zombie], snapshots, obstacles: [] });
    const snapshot = movement.snapshot('first');
    const wounded = combat.snapshot(snapshot);
    expect(wounded).toMatchObject({
        health: 80,
        bleedingTicks: 80,
        wounds: [
            { id: 1, area: 'leg', status: 'bleeding' },
            { id: 2, area: 'arm', status: 'bleeding' },
        ],
    });
    expect(isHealthSnapshot(wounded)).toBe(true);
    expect(isHealthSnapshot({ ...wounded, bleedingTicks: 0 })).toBe(false);
    expect(
        isHealthSnapshot({ ...wounded, wounds: [wounded.wounds?.[0], wounded.wounds?.[0]] }),
    ).toBe(false);
    combat.useBandage({
        snapshot,
        itemId: 'b',
        locations: [
            {
                type: 'container',
                playerId: 'solo',
                cell: { row: 0, column: 0 },
                item: { kind: 'bandage', itemId: 'b' },
            },
        ],
    });
    expect(combat.snapshot(snapshot)).toMatchObject({
        bleedingTicks: 80,
        wounds: [
            { area: 'leg', status: 'bandaged' },
            { area: 'arm', status: 'bleeding' },
        ],
    });
    for (let i = 0; i < 80; i++) combat.step({ zombies: [], snapshots, obstacles: [] });
    expect(combat.health('solo')).toBe(79);
});

test.each([0.499, 0.5])(
    'bite infection roll %s persists independently of treatment and resets on respawn',
    infectionRoll => {
        const { movement, zombie, snapshots } = setup();
        const rolls = [0.05, 0.8, infectionRoll];
        const combat = new LocalWorldCombat(undefined, () => rolls.shift() ?? 0.95);
        for (let i = 0; i < 20; i++) combat.step({ zombies: [zombie], snapshots, obstacles: [] });
        const snapshot = movement.snapshot('first');
        const bitten = combat.snapshot(snapshot);
        expect(bitten.wounds).toEqual([{ id: 1, area: 'torso', status: 'bleeding', bite: true }]);
        expect(bitten.infectionMs).toBe(infectionRoll < 0.5 ? 0 : undefined);
        combat.useBandage({
            snapshot,
            itemId: 'b',
            locations: [
                {
                    type: 'container',
                    playerId: 'solo',
                    cell: { row: 0, column: 0 },
                    item: { kind: 'bandage', itemId: 'b' },
                },
            ],
        });
        combat.advanceInfection('solo', combatSettings.feverWorldMs);
        const treated = combat.snapshot(snapshot);
        expect(treated.firstAidXp).toBe(1);
        expect(isHealthSnapshot({ ...treated, firstAidXp: -1 })).toBe(false);
        expect(treated.bleedingTicks).toBe(0);
        expect(treated.wounds?.[0]).toMatchObject({ bite: true, status: 'bandaged' });
        expect(treated.infectionMs).toBe(
            infectionRoll < 0.5 ? combatSettings.feverWorldMs : undefined,
        );
        combat.finishRepair('solo');
        expect(combat.snapshot(snapshot).maintenanceXp).toBe(1);
        combat.respawnPlayer('solo');
        expect(combat.snapshot(snapshot).maintenanceXp).toBeUndefined();
        expect(combat.snapshot(snapshot).firstAidXp).toBeUndefined();
        expect(combat.snapshot(snapshot).infectionMs).toBeUndefined();
        expect(combat.snapshot(snapshot).wounds).toBeUndefined();
    },
);
