import { baseSites, burner, workshopHearth } from '@zombi-survive/content';
import type { WorkshopState, WorldChunk, WorldPosition } from '@zombi-survive/domain';
import type {
    BoilWaterCommand,
    CookCommand,
    DryTomatoCommand,
    MovementSnapshot,
} from '@zombi-survive/protocol';
import { stepBoiling, stepCooking, stepTomatoDrying } from '@zombi-survive/simulation';

import { canReachSource, type LocalWorldPickup } from './local-world-pickup.ts';

type Cooking = {
    readonly sessionId: string;
    readonly command: CookCommand | BoilWaterCommand | DryTomatoCommand;
    readonly origin: WorldPosition;
    ticks: number;
};

export class LocalWorldCooking {
    private active: Cooking | null = null;
    private readonly sequences = new Map<string, number>();

    request(sessionId: string, command: Cooking['command'], origin: WorldPosition): void {
        if (command.sequence <= (this.sequences.get(sessionId) ?? 0)) return;

        this.sequences.set(sessionId, command.sequence);
        this.active ??= { sessionId, command, origin: { ...origin }, ticks: 0 };
    }

    cancel(sessionId?: string): void {
        if (sessionId === undefined || this.active?.sessionId === sessionId) this.active = null;
    }

    leave(sessionId: string): void {
        this.cancel(sessionId);
        this.sequences.delete(sessionId);
    }

    snapshot(): { readonly cookingId?: string } {
        const active = this.active;

        return active === null || active.ticks === 0 ? {} : { cookingId: active.command.itemId };
    }

    step({
        snapshots,
        chunks,
        pickup,
        workshop,
        interrupted,
        worldTimeMs,
    }: {
        snapshots: ReadonlyMap<string, MovementSnapshot>;
        chunks: readonly WorldChunk[];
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

        const { command } = active;
        const workshopSource = command.hearthUntilWorldMs === undefined ? burner : workshopHearth;
        const source =
            command.hearthSiteId === undefined
                ? workshopSource
                : baseSites.find(site => site.id === command.hearthSiteId)?.yardHearth;
        const { playerId, position } = snapshot.player;
        const moved =
            position.xMeters !== active.origin.xMeters ||
            position.yMeters !== active.origin.yMeters;
        if (moved || source === undefined || !canReachSource(snapshot, source.position, chunks)) {
            this.active = null;
            return workshop;
        }

        const input = {
            ticks: ++active.ticks,
            locations: pickup.stagedLocations(),
            playerId,
            workshop,
            worldTimeMs,
        };
        const advance = () => {
            switch (command.type) {
                case 'boil-water':
                    return stepBoiling({ ...command, ...input });
                case 'dry-tomato':
                    return stepTomatoDrying({ ...command, ...input });
                case 'cook-stew':
                    return stepCooking({ ...command, ...input });
            }
        };
        const result = advance();
        if (result?.locations === input.locations) return workshop;

        this.active = null;
        if (result === null) return workshop;

        pickup.stageLocations(result.locations);

        return result.workshop;
    }
}
