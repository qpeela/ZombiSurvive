import { pickupSettings, restSettings, sleepingBag, workshopBench } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import type { RestCancellation, RestState } from '@zombi-survive/protocol';
import { resolveMovement } from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';

type RestPlayer = { readonly position: WorldPosition; readonly health: number };
type ActiveRest = RestPlayer & { readonly isSleep: boolean } & {
    readonly sessionId: string;
    readonly startedAtWorldMs: number;
};
type RestOutcome = { readonly sleep?: true } & (
    | { readonly state: 'completed' }
    | { readonly state: 'cancelled'; readonly reason: RestCancellation }
);

const distance = (from: WorldPosition, to: WorldPosition): number =>
    Math.hypot(from.xMeters - to.xMeters, from.yMeters - to.yMeters);

const isReachable = (position: WorldPosition, bench: WorldPosition): boolean => {
    if (distance(position, bench) > pickupSettings.rangeMeters) return false;

    const obstacles = loadWorldChunks({
        positions: [position, bench],
        previousChunks: [],
    }).flatMap(chunk => chunk.obstacles);
    return distance(resolveMovement(position, bench, obstacles), bench) < 1e-8;
};

export class LocalWorldRest {
    private requestedBy: { sessionId: string; isSleep: boolean } | null = null;
    private readonly sleepSequences = new Map<string, number>();
    private active: ActiveRest | null = null;
    private outcome: RestOutcome | null = null;
    private feedbackUntilMs = 0;

    request(sessionId: string, sleepSequence?: number): void {
        if (sleepSequence !== undefined) {
            if (sleepSequence <= (this.sleepSequences.get(sessionId) ?? 0)) return;

            this.sleepSequences.set(sessionId, sleepSequence);
        }

        if (this.active === null && this.requestedBy === null)
            this.requestedBy = { sessionId, isSleep: sleepSequence !== undefined };
    }

    leave(sessionId: string, worldTimeMs: number): void {
        this.sleepSequences.delete(sessionId);
        this.loseControl(sessionId, worldTimeMs);
    }

    get restedFatigueMs(): number {
        return this.outcome?.sleep === true
            ? restSettings.awakeFatigueMs
            : restSettings.restedFatigueMs;
    }

    loseControl(sessionId: string, worldTimeMs: number): void {
        if (sessionId === this.requestedBy?.sessionId) this.requestedBy = null;
        if (sessionId === this.active?.sessionId) this.cancel('control', worldTimeMs);
    }

    reset(): void {
        this.requestedBy = null;
        this.active = null;
        this.outcome = null;
    }

    step({
        worldTimeMs,
        fatigueMs,
        playerFor,
        isInCombat = false,
        didBreakDoor = false,
    }: {
        readonly isInCombat?: boolean;
        readonly didBreakDoor?: boolean;
        readonly worldTimeMs: number;
        readonly fatigueMs: number;
        readonly playerFor: (sessionId: string) => RestPlayer | undefined;
    }): boolean {
        const active = this.active;
        if (active === null) {
            const pending = this.requestedBy;
            this.requestedBy = null;
            if (pending === null) return false;

            const { sessionId, isSleep } = pending;
            const canRest = isSleep
                ? fatigueMs >= restSettings.sleepThresholdMs
                : fatigueMs > restSettings.restedFatigueMs;
            if (!canRest || (isSleep && (isInCombat || didBreakDoor))) return false;

            const player = playerFor(sessionId);
            const target = isSleep ? sleepingBag : workshopBench;
            if (
                player === undefined ||
                player.health <= 0 ||
                !isReachable(player.position, target.position)
            )
                return false;

            this.active = {
                ...player,
                isSleep,
                position: { ...player.position },
                sessionId,
                startedAtWorldMs: worldTimeMs,
            };
            this.outcome = null;
            return false;
        }

        const player = playerFor(active.sessionId);
        if (player === undefined) {
            this.cancel('control', worldTimeMs);
            return false;
        }
        if (player.health < active.health) {
            this.cancel('damage', worldTimeMs);
            return false;
        }
        if (distance(player.position, active.position) > 1e-6) {
            this.cancel('movement', worldTimeMs);
            return false;
        }
        if (active.isSleep && (didBreakDoor || isInCombat)) {
            this.cancel(didBreakDoor ? 'breach' : 'combat', worldTimeMs);
            return false;
        }

        const duration = active.isSleep
            ? restSettings.sleepDurationWorldMs
            : restSettings.durationWorldMs;
        if (worldTimeMs - active.startedAtWorldMs < duration) return false;

        this.active = null;
        this.outcome = { state: 'completed', ...(active.isSleep ? { sleep: true } : {}) };
        this.feedbackUntilMs = worldTimeMs + restSettings.feedbackWorldMs;
        return true;
    }

    snapshot(worldTimeMs: number): RestState {
        if (this.active !== null)
            return {
                state: 'resting',
                elapsedWorldMs: worldTimeMs - this.active.startedAtWorldMs,
                durationWorldMs: this.active.isSleep
                    ? restSettings.sleepDurationWorldMs
                    : restSettings.durationWorldMs,
                ...(this.active.isSleep ? { sleep: true } : {}),
            };
        return this.outcome !== null && worldTimeMs < this.feedbackUntilMs
            ? this.outcome
            : { state: 'idle' };
    }

    private cancel(reason: RestCancellation, worldTimeMs: number): void {
        this.outcome = {
            state: 'cancelled',
            reason,
            ...(this.active?.isSleep === true ? { sleep: true } : {}),
        };
        this.active = null;
        this.feedbackUntilMs = worldTimeMs + restSettings.feedbackWorldMs;
    }
}
