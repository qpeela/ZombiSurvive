import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';

import type { Client } from '@colyseus/core';
import { freightStation } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import { isPickupSnapshot, protocolVersion } from '@zombi-survive/protocol';
import { crossesStationAlarm, hearNoise } from '@zombi-survive/simulation';
import { afterEach, expect, test, vi } from 'vitest';

import { LocalWorldRoom } from '../../apps/server/src/local-world-room.ts';
import { LocalWorldZombie } from '../../apps/server/src/local-world-zombie.ts';
import { SoloWorldStore } from '../../apps/server/src/solo-world-store.ts';
import { WorldAccess } from '../../apps/server/src/world-access.ts';

const { alarm, yardEntrance, gutter, tracksEntrance } = freightStation;
const point = (xMeters: number, yMeters: number) => ({ xMeters, yMeters });
const outside = point(-316.5, -60.96);
const inside = point(-316.5, -61.04);

test('the finite cord catches either direction and exact contact, not parallel or stationary steps', () => {
    const crosses = (from: WorldPosition, to: WorldPosition) => crossesStationAlarm({ from, to });
    expect(crosses(tracksEntrance, gutter)).toBe(true);
    expect(crosses(gutter, tracksEntrance)).toBe(true);
    expect(crosses(outside, alarm.position)).toBe(true);
    expect(crosses(alarm.position, inside)).toBe(true);
    expect(crosses(alarm.position, alarm.position)).toBe(false);
    expect(crosses(point(-318, -61), point(-317.8, -61))).toBe(false);
    expect(crosses(point(-318.1, -60.9), point(-317.9, -61.1))).toBe(true);
    expect(crosses(point(-318.2, -60.9), point(-317.99, -61.1))).toBe(false);
    expect(crosses(point(-314.9, -60.9), point(-314.9, -61.1))).toBe(false);
    expect(crosses(point(-313.5, -60), tracksEntrance)).toBe(false);
    expect(crosses(point(-313.5, -60), point(-313.5, -68))).toBe(false);
    expect(crosses(yardEntrance, gutter)).toBe(false);
});

test('the alarm is heard up to 14 m from the cord for 200 ticks', () => {
    const source = { kind: 'station-alarm' } as const;
    const input = { source, noiseTick: 10, tick: 11, position: point(-330.5, -61) };
    expect(hearNoise(input)).toEqual({ position: alarm.position, expiresAtTick: 210 });
    expect(hearNoise({ ...input, position: point(-330.501, -61) })).toBeNull();
    expect(hearNoise({ ...input, tick: 210 })).toBeNull();
    expect(hearNoise({ ...input, tick: 9 })).toBeNull();
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

test.each([false, true])(
    'a v40 world commits the first crossing once for both tabs (write failure %s)',
    async fail => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        const directory = mkdtempSync(join(tmpdir(), 'zombi-alarm-'));
        const path = join(directory, 'solo.sqlite');
        const seed = new SoloWorldStore(path);
        const { playerId, worldId } = seed.initialWorld;
        seed.savePosition(outside);
        seed.close();
        const legacy = new DatabaseSync(path);
        legacy.exec(
            'ALTER TABLE solo_world DROP COLUMN station_alarm_tripped; PRAGMA user_version=40',
        );
        legacy.close();

        let store = new SoloWorldStore(path);
        expect(store.initialWorld).toMatchObject({ playerId, worldId, position: outside });
        expect(store.initialStationAlarmTripped).toBe(false);
        if (fail) {
            store.close();
            const database = new DatabaseSync(path);
            database.exec(`CREATE TRIGGER reject_alarm BEFORE UPDATE OF station_alarm_tripped ON solo_world
            BEGIN SELECT RAISE(ABORT, 'alarm write failed'); END`);
            database.close();
            store = new SoloWorldStore(path);
        }

        const room = new LocalWorldRoom();
        let step = () => {};
        vi.spyOn(room, 'setTimestep').mockImplementation(callback => {
            step = () => callback?.(50);
        });
        let move: (client: Client, value: unknown) => void = () => {};
        vi.spyOn(room, 'onMessage').mockImplementation((type, handler: unknown) => {
            if (type === 'movement-target') move = handler as typeof move;

            return () => {};
        });
        const onSaveError = vi.fn();
        const hear = vi.spyOn(LocalWorldZombie.prototype, 'hearStationAlarm');
        const save = vi.spyOn(store, 'saveCombat');
        const send = vi.fn<(type: string, value: unknown) => void>();
        const alarms = () =>
            send.mock.calls.flatMap(([type, value]) => {
                if (type !== 'pickup-state') return [];
                if (!isPickupSnapshot(value)) throw new Error('Invalid alarm snapshot');

                return [value.stationAlarm];
            });
        try {
            room.onCreate({
                access: new WorldAccess(false, 4000, 0, playerId),
                soloStore: store,
                onSaveError,
            });
            const clients = ['first', 'second'].map(
                sessionId => ({ sessionId, auth: playerId, send }) as unknown as Client,
            );
            for (const client of clients) {
                room.clients.push(client);
                room.onJoin(client);
            }
            const walk = (target: WorldPosition, sequence: number) => {
                for (const client of clients)
                    move(client, {
                        type: 'movement-target',
                        protocolVersion,
                        sequence,
                        target,
                        isSprinting: false,
                        isSneaking: true,
                    });
                step();
            };

            step();
            await setImmediate();
            expect(alarms()).toEqual(['armed', 'armed']);
            const snapshot = send.mock.calls.find(([type]) => type === 'pickup-state')?.[1];
            if (!isPickupSnapshot(snapshot)) throw new Error('Missing alarm snapshot');
            expect(isPickupSnapshot({ ...snapshot, stationAlarm: true })).toBe(false);
            expect(isPickupSnapshot({ ...snapshot, stationAlarm: 'unknown' })).toBe(false);
            send.mockClear();
            save.mockClear();
            walk(inside, 1);
            expect(send).not.toHaveBeenCalled();
            expect(hear).not.toHaveBeenCalled();
            // Force the checkpoint timer to run before the deferred commit on the next turn.
            vi.advanceTimersByTime(1000);
            await setImmediate();

            if (fail) {
                expect(onSaveError).toHaveBeenCalledOnce();
                expect(send).not.toHaveBeenCalled();
                expect(hear).not.toHaveBeenCalled();
            } else {
                expect(onSaveError).not.toHaveBeenCalled();
                expect(save).toHaveBeenCalledOnce();
                expect(save.mock.calls[0]?.[2]).toEqual(inside);
                expect(save.mock.calls[0]?.[6]).toMatchObject({ stationAlarmTripped: true });
                expect(hear).toHaveBeenCalledAfter(save);
                expect(alarms()).toEqual(['ringing', 'ringing']);
                expect(send).toHaveBeenCalledWith(
                    'health-state',
                    expect.objectContaining({ health: 100, bleedingTicks: 0 }),
                );
                walk(outside, 2);
                await setImmediate();
                walk(inside, 3);
                await setImmediate();
                expect(hear).toHaveBeenCalledOnce();
                expect(alarms().slice(2)).toEqual(['tripped', 'tripped', 'tripped', 'tripped']);
            }

            // Reopen without a shutdown checkpoint, as after a process crash.
            store.close();
            store = new SoloWorldStore(path);
            expect(store.initialStationAlarmTripped).toBe(!fail);
            expect(store.initialWorld.position).toEqual(fail ? outside : inside);
            expect(store.initialCombat.health).toBe(100);
        } finally {
            room.onDispose();
            store.close();
            rmSync(directory, { recursive: true, force: true });
        }
    },
);
