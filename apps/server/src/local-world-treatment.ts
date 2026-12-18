import { combatSettings } from '@zombi-survive/content';
import type { ItemLocation, WorldPosition } from '@zombi-survive/domain';
import type { MovementSnapshot, TreatWoundCommand } from '@zombi-survive/protocol';
import { firstAidLevel } from '@zombi-survive/simulation';

import type { LocalWorldCombat } from './local-world-combat.ts';
import type { LocalWorldPickup } from './local-world-pickup.ts';

type Treatment = {
    readonly sessionId: string;
    readonly command: TreatWoundCommand;
    readonly origin: WorldPosition;
    ticks: number;
};

export class LocalWorldTreatment {
    private active: Treatment | null = null;
    private readonly sequences = new Map<string, number>();

    request(sessionId: string, command: TreatWoundCommand, origin: WorldPosition): void {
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

    snapshot(): { readonly treatingId?: number } {
        return this.active === null ? {} : { treatingId: this.active.command.woundId };
    }

    step({
        snapshots,
        combat,
        pickup,
        wasHit,
    }: {
        snapshots: ReadonlyMap<string, MovementSnapshot>;
        combat: LocalWorldCombat;
        pickup: LocalWorldPickup;
        wasHit: boolean;
    }): void {
        const active = this.active;
        if (active === null) return;

        const { origin, sessionId, command } = active;
        const snapshot = snapshots.get(sessionId);
        if (snapshot === undefined || wasHit) {
            this.active = null;
            return;
        }

        const { playerId, position } = snapshot.player;
        const { woundId, itemId } = command;
        const moved = position.xMeters !== origin.xMeters || position.yMeters !== origin.yMeters;
        const health = combat.snapshot(snapshot);
        const open =
            health.wounds?.some(wound => wound.id === woundId && wound.status === 'bleeding') ===
            true;
        const locations = pickup.stagedLocations();
        const owned = locations.some((location: ItemLocation) => {
            const carried = location.type === 'container' && location.playerId === playerId;
            const bandage = location.item.kind === 'bandage' && location.item.itemId === itemId;

            return carried && bandage;
        });
        if (moved || !open || !owned || health.health === 0) {
            this.active = null;
            return;
        }

        active.ticks++;
        const duration =
            firstAidLevel(health.firstAidXp) === 1
                ? combatSettings.trainedBandageTicks
                : combatSettings.bandageTicks;
        if (active.ticks < duration) return;

        this.active = null;
        const next = combat.useBandage({ snapshot, locations, itemId, woundId });
        if (next !== locations) pickup.stageLocations(next);
    }
}
