import { coldSettings } from '@zombi-survive/content';
import type {
    MovementDirection,
    PlayerMovementState,
    PlayerNeeds,
    WorldChunk,
    WorldId,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';
import {
    maxWorldPlayers,
    type MovementInputCommand,
    type MovementSnapshot,
    type MovementTargetCommand,
} from '@zombi-survive/protocol';
import {
    movementStepSeconds,
    resolveMovement,
    staminaEffectsFromNeeds,
    stepPlayerMovement,
    stepPlayerToward,
    worldObstacles,
} from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';

import {
    createMovementSnapshot,
    readMovementInput,
    readMovementTarget,
} from './movement-contract.ts';

type SessionInput = {
    playerId: string;
    lastReceivedSequence: number;
    lastProcessedSequence: number | null;
    pending: { command: MovementInputCommand | MovementTargetCommand; order: number } | null;
};

type PlayerInput = {
    player: PlayerMovementState;
    controllerId: string | null;
    direction: MovementDirection;
    target: WorldPosition | null;
    lastInputTick: number;
    isSprinting: boolean;
    isSneaking: boolean;
};

// Transport callbacks only stage intentions. Position and acknowledgements change on step().
export class LocalWorldMovement {
    private readonly sessions = new Map<string, SessionInput>();
    private tick = 0;
    private inputOrder = 0;
    private readonly players = new Map<string, PlayerInput>();
    private hiddenSoloPlayer: PlayerInput | null = null;
    private readonly soloPlayerId: string;
    private readonly worldId: WorldId;
    private chunks: readonly WorldChunk[] = [];
    private soloReturnPosition: WorldPosition;

    constructor(
        worldId: WorldId,
        playerId: string,
        position: WorldPosition = { xMeters: 0, yMeters: 0 },
    ) {
        this.worldId = worldId;
        this.soloPlayerId = playerId;
        this.soloReturnPosition = { ...position };
    }

    soloPosition(): WorldPosition {
        return {
            ...(this.players.get(this.soloPlayerId)?.player.position ?? this.soloReturnPosition),
        };
    }

    join(sessionId: string, playerId = this.soloPlayerId): void {
        if (!this.players.has(playerId)) {
            if (this.players.size >= maxWorldPlayers) {
                throw new Error('World player limit reached.');
            }

            const hidden = playerId === this.soloPlayerId ? this.hiddenSoloPlayer : null;
            this.players.set(
                playerId,
                hidden ?? {
                    player: {
                        playerId,
                        stamina: 1,
                        isExhausted: false,
                        isSneaking: false,
                        noiseRadiusMeters: 0,
                        position:
                            playerId === this.soloPlayerId
                                ? { ...this.soloReturnPosition }
                                : { xMeters: this.players.size * 2, yMeters: 0 },
                    },
                    controllerId: null,
                    isSprinting: false,
                    isSneaking: false,
                    direction: { x: 0, y: 0 },
                    target: null,
                    lastInputTick: this.tick,
                },
            );
            if (hidden !== null) this.hiddenSoloPlayer = null;
        }

        this.sessions.set(sessionId, {
            playerId,
            lastReceivedSequence: 0,
            lastProcessedSequence: null,
            pending: null,
        });
    }

    setCarriedWeight(playerId: string, weightGrams: number): void {
        const input = this.players.get(playerId);
        if (input === undefined) throw new Error('Cannot weigh an unknown player.');

        input.player = { ...input.player, carriedWeightGrams: weightGrams };
    }

    setNeedsEffects(playerId: string, needs: PlayerNeeds): void {
        const input = this.players.get(playerId);
        if (input === undefined)
            throw new Error('Cannot update needs effects for an unknown player.');

        const effects = staminaEffectsFromNeeds(needs);
        input.player = {
            ...input.player,
            stamina: Math.min(input.player.stamina, effects.maximumStamina ?? 1),
            staminaEffects: effects,
            isWalkSlowedByCold: needs.coldMs >= coldSettings.walkPenaltyAtMs,
        };
    }

    leave(sessionId: string): void {
        this.sessions.delete(sessionId);
    }

    isPlayerConnected(playerId: string): boolean {
        return [...this.sessions.values()].some(session => session.playerId === playerId);
    }

    disconnectedSoloSnapshot(): MovementSnapshot | null {
        if (this.isPlayerConnected(this.soloPlayerId)) return null;

        const input = this.players.get(this.soloPlayerId);
        if (input === undefined) return null;

        return createMovementSnapshot(this.worldId, this.tick, input.player, null);
    }

    hideDisconnectedSoloPlayer(): boolean {
        if (this.isPlayerConnected(this.soloPlayerId)) return false;

        const input = this.players.get(this.soloPlayerId);
        if (input === undefined) return false;

        this.stopPlayer(this.soloPlayerId);
        this.soloReturnPosition = { ...input.player.position };
        this.hiddenSoloPlayer = input;
        this.players.delete(this.soloPlayerId);

        return true;
    }

    receive(sessionId: string, value: unknown): void {
        const session = this.sessions.get(sessionId);
        const command = readMovementInput(value) ?? readMovementTarget(value);

        if (session === undefined || command === null) {
            return;
        }

        if (command.sequence <= session.lastReceivedSequence) {
            return;
        }

        session.lastReceivedSequence = command.sequence;
        session.pending = { command, order: ++this.inputOrder };
    }

    stopPlayer(playerId: string): void {
        const input = this.players.get(playerId);

        if (input === undefined) return;

        input.controllerId = null;
        input.direction = { x: 0, y: 0 };
        input.target = null;
        input.isSprinting = false;
        input.isSneaking = false;
        input.player = { ...input.player, isSneaking: false, noiseRadiusMeters: 0 };
    }

    loadedChunks(): readonly WorldChunk[] {
        return this.chunks;
    }

    obstaclesFor(
        workshop?: MovementSnapshot['workshop'],
        baseWalls?: MovementSnapshot['baseWalls'],
    ): readonly WorldObstacle[] {
        return worldObstacles(this.chunks, workshop, baseWalls);
    }

    climbWindow(position: WorldPosition): void {
        const input = this.players.get(this.soloPlayerId);
        if (input === undefined) return;

        this.stopPlayer(this.soloPlayerId);
        input.player = { ...input.player, position };
    }

    respawnPlayer(playerId: string, position: WorldPosition): void {
        this.stopPlayer(playerId);
        const input = this.players.get(playerId);
        if (input !== undefined) {
            input.player = {
                ...input.player,
                position: { ...position },
                stamina: 1,
                isExhausted: false,
            };
        }
        for (const session of this.sessions.values()) {
            if (session.playerId === playerId) session.pending = null;
        }
    }

    step(
        health: (playerId: string) => number = () => 100,
        carriedWeight?: (playerId: string) => number,
        workshop?: MovementSnapshot['workshop'],
        baseWalls?: MovementSnapshot['baseWalls'],
    ): void {
        this.tick++;
        const pending = [...this.sessions.entries()]
            .filter(([, session]) => session.pending !== null)
            .sort(
                ([, first], [, second]) =>
                    (first.pending?.order ?? 0) - (second.pending?.order ?? 0),
            );

        for (const [sessionId, session] of pending) {
            const input = session.pending;

            if (input === null) {
                continue;
            }

            const { command } = input;
            const player = this.players.get(session.playerId);

            if (player === undefined) {
                throw new Error('Session player is missing.');
            }

            session.lastProcessedSequence = command.sequence;
            session.pending = null;

            if (health(session.playerId) <= 0) continue;

            const isMoving =
                command.type === 'movement-target' ||
                command.direction.x !== 0 ||
                command.direction.y !== 0;
            const isController = player.controllerId === sessionId;

            const isActive = isMoving || command.isSneaking;

            if (isActive || isController) {
                player.controllerId = isActive ? sessionId : null;
                player.direction =
                    command.type === 'movement-input' ? command.direction : { x: 0, y: 0 };
                player.target = command.type === 'movement-target' ? command.target : null;
                player.lastInputTick = this.tick;
                player.isSprinting = command.isSprinting;
                player.isSneaking = command.isSneaking;
            }

            session.lastProcessedSequence = command.sequence;
            session.pending = null;
        }

        this.chunks = loadWorldChunks({
            positions: [...this.players.values()].map(input => input.player.position),
            previousChunks: this.chunks,
        });
        const obstacles = this.obstaclesFor(workshop, baseWalls);

        for (const player of this.players.values()) {
            if (carriedWeight !== undefined)
                player.player = {
                    ...player.player,
                    carriedWeightGrams: carriedWeight(player.player.playerId),
                };
            if (health(player.player.playerId) <= 0) {
                this.stopPlayer(player.player.playerId);

                continue;
            }

            const previousPosition = player.player.position;
            const isControllerPresent =
                player.controllerId !== null && this.sessions.has(player.controllerId);
            // Ten fixed steps = 0.5 seconds. An unreachable browser cannot keep walking.
            const isInputExpired = this.tick - player.lastInputTick >= 10;

            if (!isControllerPresent || isInputExpired) {
                player.controllerId = null;
                player.isSprinting = false;
                player.isSneaking = false;
                player.direction = { x: 0, y: 0 };
                player.target = null;
            }

            if (player.target !== null) {
                player.player = stepPlayerToward(
                    player.player,
                    player.target,
                    movementStepSeconds,
                    player,
                );
            } else {
                player.player = stepPlayerMovement(
                    player.player,
                    player.direction,
                    movementStepSeconds,
                    player,
                );
            }

            const position = resolveMovement(previousPosition, player.player.position, obstacles);
            const hasMoved =
                Math.hypot(
                    position.xMeters - previousPosition.xMeters,
                    position.yMeters - previousPosition.yMeters,
                ) > 0.000001;
            player.player = {
                ...player.player,
                position,
                noiseRadiusMeters: hasMoved ? player.player.noiseRadiusMeters : 0,
            };
        }
    }

    snapshot(sessionId: string): MovementSnapshot {
        const session = this.sessions.get(sessionId);
        const player = session === undefined ? undefined : this.players.get(session.playerId);

        if (player === undefined) {
            throw new Error('Cannot snapshot an unknown session.');
        }

        return createMovementSnapshot(
            this.worldId,
            this.tick,
            player.player,
            this.sessions.get(sessionId)?.lastProcessedSequence ?? null,
            [...this.players.values()].filter(other => other !== player).map(other => other.player),
        );
    }
}
