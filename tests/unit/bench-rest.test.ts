import { baseSites, restSettings, sleepingBag, workshopBench } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import {
    isRestCommand,
    isRestState,
    protocolVersion,
    type RestCancellation,
} from '@zombi-survive/protocol';
import { expect, test } from 'vitest';

import { LocalWorldRest } from '../../apps/server/src/local-world-rest.ts';

const startedAtWorldMs = 6000;
const finishedAtWorldMs = startedAtWorldMs + restSettings.durationWorldMs;
const atBench: { readonly position: WorldPosition; readonly health: number } = {
    position: workshopBench.position,
    health: 100,
};
const sessionId = 'first-tab';

const begin = (rest: LocalWorldRest) => {
    rest.request(sessionId);
    expect(
        rest.step({
            worldTimeMs: startedAtWorldMs,
            fatigueMs: restSettings.restedFatigueMs + 1,
            playerFor: () => atBench,
        }),
    ).toBe(false);
    expect(rest.snapshot(startedAtWorldMs)).toEqual({
        state: 'resting',
        elapsedWorldMs: 0,
        durationWorldMs: restSettings.durationWorldMs,
    });
};

test('rest finishes once at its world-time deadline and ignores duplicate requests', () => {
    const rest = new LocalWorldRest();
    begin(rest);
    rest.request(sessionId);
    rest.request('second-tab');
    const stepAt = (worldTimeMs: number) =>
        rest.step({
            worldTimeMs,
            fatigueMs: restSettings.restedFatigueMs + 1,
            playerFor: () => atBench,
        });

    expect(stepAt(finishedAtWorldMs - 1)).toBe(false);
    expect(rest.snapshot(finishedAtWorldMs - 1)).toMatchObject({
        state: 'resting',
        elapsedWorldMs: restSettings.durationWorldMs - 1,
    });
    expect(stepAt(finishedAtWorldMs)).toBe(true);
    expect(stepAt(finishedAtWorldMs + 1)).toBe(false);
    expect(rest.snapshot(finishedAtWorldMs)).toEqual({ state: 'completed' });
    expect(rest.snapshot(finishedAtWorldMs + restSettings.feedbackWorldMs)).toEqual({
        state: 'idle',
    });
});

test.each([
    ['movement', { ...atBench, position: { xMeters: -62.8, yMeters: -8 } }],
    ['damage', { ...atBench, health: 99 }],
    ['control', undefined],
] satisfies readonly [RestCancellation, typeof atBench | undefined][])(
    '%s cancels at the deadline before any fatigue reduction',
    (reason, player) => {
        const rest = new LocalWorldRest();
        begin(rest);

        expect(
            rest.step({
                worldTimeMs: finishedAtWorldMs,
                fatigueMs: restSettings.restedFatigueMs + 1,
                playerFor: () => player,
            }),
        ).toBe(false);
        expect(rest.snapshot(finishedAtWorldMs)).toEqual({ state: 'cancelled', reason });
    },
);

test('out-of-range, dead and insufficiently tired players cannot start a rest', () => {
    for (const [player, fatigueMs] of [
        [{ ...atBench, position: { xMeters: -30, yMeters: 1 } }, restSettings.restedFatigueMs + 1],
        [{ ...atBench, health: 0 }, restSettings.restedFatigueMs + 1],
        [atBench, restSettings.restedFatigueMs],
    ] as const) {
        const rest = new LocalWorldRest();
        rest.request(sessionId);
        expect(
            rest.step({ worldTimeMs: startedAtWorldMs, fatigueMs, playerFor: () => player }),
        ).toBe(false);
        expect(rest.snapshot(startedAtWorldMs)).toEqual({ state: 'idle' });
    }
});

test('only the controlling tab can cancel and losing it before validation clears the request', () => {
    const rest = new LocalWorldRest();
    rest.request(sessionId);
    rest.loseControl(sessionId, 0);
    rest.step({
        worldTimeMs: startedAtWorldMs,
        fatigueMs: restSettings.restedFatigueMs + 1,
        playerFor: () => atBench,
    });
    expect(rest.snapshot(startedAtWorldMs)).toEqual({ state: 'idle' });

    begin(rest);
    rest.loseControl('other-tab', startedAtWorldMs);
    expect(rest.snapshot(startedAtWorldMs).state).toBe('resting');
    rest.loseControl(sessionId, startedAtWorldMs);
    expect(rest.snapshot(startedAtWorldMs)).toEqual({ state: 'cancelled', reason: 'control' });
    rest.reset();
    expect(rest.snapshot(startedAtWorldMs)).toEqual({ state: 'idle' });
});

test('rest protocol rejects inappropriate commands, cancellation reasons and elapsed time', () => {
    expect(isRestCommand({ type: 'rest-at-bench', protocolVersion })).toBe(true);
    expect(isRestCommand({ type: 'rest-at-bench', protocolVersion: 0 })).toBe(false);
    expect(isRestCommand({ type: 'advance-rest', protocolVersion })).toBe(false);
    expect(isRestState({ state: 'cancelled', reason: 'control' })).toBe(true);
    expect(isRestState({ state: 'cancelled', reason: 'other' })).toBe(false);
    expect(isRestState({ state: 'resting', elapsedWorldMs: 0, durationWorldMs: 6000 })).toBe(true);
    expect(isRestState({ state: 'resting', elapsedWorldMs: 6000, durationWorldMs: 6000 })).toBe(
        false,
    );
});

const sleepInput = {
    playerFor: () => ({ ...atBench, position: sleepingBag.position }),
    worldTimeMs: 0,
    fatigueMs: restSettings.restedFatigueMs,
};
test('sleep refuses combat and stale requests, restarts on a new session and uses ordinary world time', () => {
    const rest = new LocalWorldRest();
    expect(isRestCommand({ type: 'sleep', protocolVersion, sequence: 1 })).toBe(true);
    expect(isRestCommand({ type: 'sleep', protocolVersion, sequence: 0 })).toBe(false);
    rest.request(sessionId, 1);
    rest.step({ ...sleepInput, isInCombat: true });
    rest.request(sessionId, 1);
    rest.step(sleepInput);
    expect(rest.snapshot(0).state).toBe('idle');
    rest.request(sessionId, 2);
    rest.step({ ...sleepInput, playerFor: () => atBench });
    expect(rest.snapshot(0).state).toBe('idle');
    rest.request(sessionId, 3);
    rest.step(sleepInput);
    expect(rest.snapshot(0)).toMatchObject({ state: 'resting', sleep: true });
    rest.leave(sessionId, 1);
    expect(rest.snapshot(1)).toMatchObject({ state: 'cancelled', reason: 'control' });
    rest.request('new', 1);
    rest.step(sleepInput);
    rest.request('new', 2);
    const worldTimeMs = restSettings.sleepDurationWorldMs;
    expect(rest.step({ ...sleepInput, worldTimeMs: worldTimeMs - 1 })).toBe(false);
    expect(rest.step({ ...sleepInput, worldTimeMs })).toBe(true);
    expect(rest.restedFatigueMs).toBeLessThan(restSettings.restedFatigueMs);
    expect(rest.step({ ...sleepInput, worldTimeMs })).toBe(false);
});
test.each(['damage', 'combat', 'breach'])('sleep loses to %s on the final tick', reason => {
    const rest = new LocalWorldRest();
    rest.request(sessionId, 1);
    rest.step(sleepInput);
    const worldTimeMs = restSettings.sleepDurationWorldMs;
    const player = sleepInput.playerFor();
    expect(
        rest.step({
            ...sleepInput,
            worldTimeMs,
            didBreakDoor: reason === 'breach',
            isInCombat: reason === 'combat',
            playerFor: () => ({ ...player, health: reason === 'damage' ? 99 : 100 }),
        }),
    ).toBe(false);
    expect(rest.snapshot(worldTimeMs)).toEqual({ state: 'cancelled', reason, sleep: true });
});

const site = baseSites[0];
const base = { siteId: site.id, baseRevision: 42 };
const gate = { itemId: 'gate-plank', revision: 1, isOpen: false };
const walls = {
    siteId: site.id,
    hasRoof: true,
    hasBed: true,
    gate,
    sectionIds: site.sections.filter(section => !section.isEntrance).map(section => section.id),
};
const sleeper = { health: 100, position: site.bedPosition };
const atHome = {
    walls,
    baseRevision: base.baseRevision,
    playerFor: () => sleeper,
    worldTimeMs: startedAtWorldMs,
    fatigueMs: restSettings.sleepThresholdMs,
};

test('only a current safe base bed accepts sleep, independently of the workshop door', () => {
    const command = { type: 'sleep', protocolVersion, sequence: 1, base };
    expect(isRestCommand(command)).toBe(true);
    for (const invalid of [null, {}, { ...base, siteId: '' }, { ...base, baseRevision: -1 }])
        expect(isRestCommand({ ...command, base: invalid })).toBe(false);

    const rest = new LocalWorldRest();
    let sequence = 0;
    for (const conditions of [
        { isInCombat: true },
        { fatigueMs: restSettings.sleepThresholdMs - 1 },
        { baseRevision: base.baseRevision + 1 },
        { playerFor: () => ({ ...sleeper, position: site.position }) },
        { walls: { ...walls, siteId: baseSites[1].id } },
        { walls: { ...walls, hasBed: false } },
        { walls: { ...walls, hasRoof: false } },
        { walls: { ...walls, sectionIds: walls.sectionIds.slice(1) } },
        { walls: { ...walls, gate: null } },
        { walls: { ...walls, gate: { ...gate, isOpen: true } } },
    ]) {
        rest.request(sessionId, ++sequence, base);
        rest.step({ ...atHome, ...conditions });
        expect(rest.snapshot(startedAtWorldMs).state).toBe('idle');
    }

    rest.request(sessionId, sequence, base);
    rest.step(atHome);
    expect(rest.isBedOccupied).toBe(false);
    rest.request(sessionId, sequence + 1, base);
    rest.step({ ...atHome, didBreakDoor: true });
    expect(rest.isBedOccupied).toBe(true);
    rest.leave(sessionId, startedAtWorldMs);
    expect(rest.isBedOccupied).toBe(false);
    expect(rest.snapshot(startedAtWorldMs)).toMatchObject({
        state: 'cancelled',
        reason: 'control',
    });
});

test.each([
    { reason: 'damage', change: { playerFor: () => ({ ...sleeper, health: 99 }) } },
    { reason: 'combat', change: { isInCombat: true } },
    { reason: 'movement', change: { playerFor: () => ({ ...sleeper, position: site.position }) } },
    { reason: 'breach', baseThreat: 'roof', change: { walls: { ...walls, hasRoof: false } } },
    { reason: 'breach', baseThreat: 'perimeter', change: { walls: { ...walls, gate: null } } },
    {
        reason: 'breach',
        baseThreat: 'perimeter',
        change: { walls: { ...walls, sectionIds: walls.sectionIds.slice(1) } },
    },
    {
        reason: 'breach',
        baseThreat: 'gate',
        change: { walls: { ...walls, gate: { ...gate, isOpen: true } } },
    },
    {
        reason: 'breach',
        baseThreat: 'gate',
        change: { walls: { ...walls, gate: { ...gate, revision: 3 } } },
    },
])(
    'base sleep loses the last tick to $reason ($baseThreat) and can restart',
    ({ change, ...expected }) => {
        const rest = new LocalWorldRest();
        const end = startedAtWorldMs + restSettings.sleepDurationWorldMs;
        rest.request(sessionId, 1, base);
        rest.step(atHome);
        expect(rest.isBedOccupied).toBe(true);
        expect(rest.step({ ...atHome, ...change, worldTimeMs: end })).toBe(false);
        expect(rest.isBedOccupied).toBe(false);
        const cancelled = rest.snapshot(end);
        expect(isRestState(cancelled)).toBe(true);
        expect(cancelled).toEqual({ state: 'cancelled', sleep: true, ...expected });

        rest.request(sessionId, 2, base);
        rest.step({ ...atHome, worldTimeMs: end });
        const nextEnd = end + restSettings.sleepDurationWorldMs;
        expect(rest.step({ ...atHome, worldTimeMs: nextEnd - 1 })).toBe(false);
        expect(
            rest.step({ ...atHome, worldTimeMs: nextEnd, didBreakDoor: true, baseRevision: 43 }),
        ).toBe(true);
        expect(rest.restedFatigueMs).toBe(restSettings.awakeFatigueMs);
        expect(rest.isBedOccupied).toBe(false);
    },
);
