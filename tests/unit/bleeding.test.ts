import { combatSettings } from '@zombi-survive/content';
import { infectionStage, stepBleeding, woundFromZombieHit } from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

const arm = [{ id: 1, area: 'arm', status: 'bleeding' }];
const healthy = { playerId: 'solo', health: 90, bleedingTicks: 0 };

test('wound chance has an explicit boundary and a new wound starts with a full interval', () => {
    expect(woundFromZombieHit(healthy, 0.1)).toEqual({
        ...healthy,
        wounds: arm,
        bleedingTicks: 100,
    });
    expect(woundFromZombieHit(healthy, 0.249)).toEqual({
        ...healthy,
        wounds: arm,
        bleedingTicks: 100,
    });
    expect(woundFromZombieHit(healthy, combatSettings.bleedingChance)).toEqual({
        ...healthy,
        wounds: [{ id: 1, area: 'arm', status: 'bruise' }],
    });
    expect(healthy.bleedingTicks).toBe(0);
    expect(woundFromZombieHit({ ...healthy, health: 0 }, 0).bleedingTicks).toBe(0);
});

test('repeat wounds neither stack nor reset the remaining interval', () => {
    const state = { ...healthy, bleedingTicks: 3 };
    expect(woundFromZombieHit(state, 0.15, { areaRoll: 0.9 })).toBe(state);
    expect(stepBleeding(woundFromZombieHit(state, 0.15, { areaRoll: 0.9 }))).toEqual({
        ...state,
        bleedingTicks: 2,
    });
});

test('only the exact fixed-step boundary loses HP and starts the next interval', () => {
    let state = woundFromZombieHit(healthy, 0.1);
    for (let tick = 0; tick < 99; tick++) state = stepBleeding(state);
    expect(state).toEqual({ ...healthy, wounds: arm, bleedingTicks: 1 });
    state = stepBleeding(state);
    expect(state).toEqual({ ...healthy, wounds: arm, health: 89, bleedingTicks: 100 });
    for (let tick = 0; tick < 100; tick++) state = stepBleeding(state);
    expect(state.health).toBe(88);
});

test('unwounded health is stable; the last HP reaches zero once and freezes the wound', () => {
    expect(stepBleeding(healthy)).toBe(healthy);
    const state = stepBleeding({ ...healthy, health: 1, bleedingTicks: 1 });
    expect(state).toEqual({ ...healthy, health: 0, bleedingTicks: 100 });
    expect(stepBleeding(state)).toBe(state);
});

test('render frame grouping cannot change the result of the same fixed world steps', () => {
    const simulate = (frames: number, ticksPerFrame: number) => {
        let state = { ...healthy, bleedingTicks: 41 };
        for (let frame = 0; frame < frames; frame++)
            for (let tick = 0; tick < ticksPerFrame; tick++) state = stepBleeding(state);
        return state;
    };
    expect(simulate(240, 1)).toEqual(simulate(60, 4));
    expect(simulate(240, 1)).toEqual({ ...healthy, health: 88, bleedingTicks: 1 });
});

test('symptoms appear at exact game-clock boundaries and repeat bites cannot postpone them', () => {
    expect(infectionStage(undefined)).toBeNull();
    expect(infectionStage(combatSettings.chillsWorldMs - 1)).toBeNull();
    expect(infectionStage(combatSettings.chillsWorldMs)).toBe('chills');
    expect(infectionStage(combatSettings.feverWorldMs)).toBe('fever');
    expect(infectionStage(combatSettings.deliriumWorldMs)).toBe('delirium');
    const infected = { ...healthy, infectionMs: combatSettings.feverWorldMs };
    expect(woundFromZombieHit(infected, 0, { areaRoll: 0.1, infectionRoll: 0 }).infectionMs).toBe(
        infected.infectionMs,
    );
});
