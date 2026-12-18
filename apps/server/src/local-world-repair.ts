import { workbench } from '@zombi-survive/content';
import type { MovementSnapshot, RepairClubCommand } from '@zombi-survive/protocol';
import { stepClubRepair } from '@zombi-survive/simulation';

import { canReachSource, type LocalWorldPickup } from './local-world-pickup.ts';

type Repair = {
    readonly sessionId: string;
    readonly command: RepairClubCommand;
    ticks: number;
};

export class LocalWorldRepair {
    private active: Repair | null = null;
    private readonly sequences = new Map<string, number>();

    request(sessionId: string, command: RepairClubCommand): void {
        if (command.sequence <= (this.sequences.get(sessionId) ?? 0)) return;

        this.sequences.set(sessionId, command.sequence);
        this.active ??= { sessionId, command, ticks: 0 };
    }

    cancel(sessionId: string): void {
        if (this.active?.sessionId === sessionId) this.active = null;
    }

    leave(sessionId: string): void {
        this.cancel(sessionId);
        this.sequences.delete(sessionId);
    }

    snapshot(): { readonly repairingClubId?: string } {
        return this.active === null ? {} : { repairingClubId: this.active.command.itemId };
    }

    step(
        snapshots: ReadonlyMap<string, MovementSnapshot>,
        pickup: LocalWorldPickup,
        health: number,
    ): void {
        const repair = this.active;
        if (repair === null) return;

        const snapshot = snapshots.get(repair.sessionId);
        if (
            health <= 0 ||
            snapshot === undefined ||
            !canReachSource(snapshot, workbench.position)
        ) {
            this.active = null;
            return;
        }

        const locations = pickup.stagedLocations();
        const next = stepClubRepair({
            ...repair.command,
            playerId: snapshot.player.playerId,
            locations,
            ticks: ++repair.ticks,
        });
        if (next === locations) return;

        this.active = null;
        if (next !== null) pickup.stageLocations(next);
    }
}
