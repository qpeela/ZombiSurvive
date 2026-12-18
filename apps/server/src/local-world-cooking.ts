import { burner } from '@zombi-survive/content';
import type { WorkshopState, WorldPosition } from '@zombi-survive/domain';
import type { CookCommand, MovementSnapshot } from '@zombi-survive/protocol';
import { stepCooking } from '@zombi-survive/simulation';

import { canReachSource, type LocalWorldPickup } from './local-world-pickup.ts';

type Cooking = {
    readonly sessionId: string;
    readonly command: CookCommand;
    readonly origin: WorldPosition;
    ticks: number;
};

export class LocalWorldCooking {
    private active: Cooking | null = null;
    private readonly sequences = new Map<string, number>();

    request(sessionId: string, command: CookCommand, origin: WorldPosition): void {
        if (command.sequence <= (this.sequences.get(sessionId) ?? 0)) return;

        this.sequences.set(sessionId, command.sequence);
        this.active ??= { sessionId, command, origin: { ...origin }, ticks: 0 };
    }

    cancel(sessionId: string): void {
        if (this.active?.sessionId === sessionId) this.active = null;
    }

    leave(sessionId: string): void {
        this.cancel(sessionId);
        this.sequences.delete(sessionId);
    }

    snapshot(): { readonly cookingId?: string } {
        return this.active === null ? {} : { cookingId: this.active.command.itemId };
    }

    step({
        snapshots,
        pickup,
        workshop,
        interrupted,
        worldTimeMs,
    }: {
        snapshots: ReadonlyMap<string, MovementSnapshot>;
        pickup: LocalWorldPickup;
        workshop: WorkshopState;
        interrupted: boolean;
        worldTimeMs: number;
    }): WorkshopState {
        const active = this.active;
        if (active === null) return workshop;

        const snapshot = snapshots.get(active.sessionId);
        if (snapshot === undefined || interrupted) {
            this.active = null;
            return workshop;
        }

        const { playerId, position } = snapshot.player;
        const moved =
            position.xMeters !== active.origin.xMeters ||
            position.yMeters !== active.origin.yMeters;
        if (moved || !canReachSource(snapshot, burner.position)) {
            this.active = null;
            return workshop;
        }

        const result = stepCooking({
            ...active.command,
            ticks: ++active.ticks,
            locations: pickup.stagedLocations(),
            playerId,
            workshop,
            worldTimeMs,
        });
        if (result?.workshop === workshop) return workshop;

        this.active = null;
        if (result === null) return workshop;

        pickup.stageLocations(result.locations);

        return result.workshop;
    }
}
