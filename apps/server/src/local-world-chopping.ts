import { deadwood } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import type { ChopFirewoodCommand, MovementSnapshot } from '@zombi-survive/protocol';
import { stepChopping } from '@zombi-survive/simulation';

import type { LocalWorldLootTimers } from './local-world-loot-timers.ts';
import { canReachSource, type LocalWorldPickup } from './local-world-pickup.ts';

type Chopping = {
    readonly sessionId: string;
    readonly command: ChopFirewoodCommand;
    readonly origin: WorldPosition;
    ticks: number;
};

export class LocalWorldChopping {
    private active: Chopping | null = null;
    private readonly sequences = new Map<string, number>();

    request(input: Omit<Chopping, 'ticks'>): void {
        const { sessionId, command } = input;
        if (command.sequence <= (this.sequences.get(sessionId) ?? 0)) return;

        this.sequences.set(sessionId, command.sequence);
        this.active ??= { ...input, ticks: 0 };
    }

    cancel(sessionId?: string): void {
        if (sessionId === undefined || this.active?.sessionId === sessionId) this.active = null;
    }

    leave(sessionId: string): void {
        this.cancel(sessionId);
        this.sequences.delete(sessionId);
    }

    isChopping(): boolean {
        return (this.active?.ticks ?? 0) > 0;
    }

    step({
        snapshots,
        pickup,
        timers,
        interrupted,
        worldTimeMs,
    }: {
        snapshots: ReadonlyMap<string, MovementSnapshot>;
        pickup: LocalWorldPickup;
        timers: LocalWorldLootTimers;
        interrupted: boolean;
        worldTimeMs: number;
    }): void {
        const active = this.active;
        if (active === null) return;

        const snapshot = snapshots.get(active.sessionId);
        if (snapshot === undefined || interrupted) {
            this.active = null;
            return;
        }

        const { playerId, position } = snapshot.player;
        const moved =
            position.xMeters !== active.origin.xMeters ||
            position.yMeters !== active.origin.yMeters;
        // The clearing has static v1 geometry. Any movement cancels the action.
        if (moved || (active.ticks === 0 && !canReachSource(snapshot, deadwood.position))) {
            this.active = null;
            return;
        }

        const result = stepChopping({
            locations: pickup.stagedLocations(),
            playerId,
            axeId: active.command.itemId,
            expectedReadyAtWorldMs: active.command.readyAtWorldMs,
            readyAtWorldMs: timers.deadwoodReadyAt(),
            worldTimeMs,
            ticks: ++active.ticks,
        });
        if (result.state === 'chopping') return;

        this.active = null;
        if (result.state !== 'finished') return;

        pickup.stageLocations(result.locations);
        timers.stageDeadwood(result.readyAtWorldMs);
    }
}
