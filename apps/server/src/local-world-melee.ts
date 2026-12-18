import { clubDurability, meleeWeapons } from '@zombi-survive/content';
import { isMeleeWeaponId, type WorldObstacle, type ZombieState } from '@zombi-survive/domain';
import {
    isMeleeCommand,
    type MeleeAction,
    type MeleeCommand,
    type MeleeImpact,
    type MeleeSnapshot,
    meleeVersion,
    type MovementSnapshot,
    protocolVersion,
} from '@zombi-survive/protocol';
import { findMeleeTarget } from '@zombi-survive/simulation';

import type { LocalWorldPickup } from './local-world-pickup.ts';

type Equipment = Pick<LocalWorldPickup, 'hands' | 'weapon' | 'stageItem'>;

export class LocalWorldMelee {
    private readonly actions = new Map<string, MeleeAction>();
    private readonly nextAttackTick = new Map<string, number>();
    private readonly pending = new Map<string, MeleeCommand>();
    private tick = 0;

    private readonly equipment: Equipment;

    constructor(
        equipment: Equipment,
        initialCooldown?: { readonly playerId: string; readonly cooldownTicks: number },
    ) {
        this.equipment = equipment;
        if (initialCooldown !== undefined)
            this.nextAttackTick.set(initialCooldown.playerId, initialCooldown.cooldownTicks);
    }

    respawnPlayer(playerId: string): void {
        this.nextAttackTick.delete(playerId);
        this.actions.delete(playerId);
    }

    reserveAttack(input: { playerId: string; tick: number; cooldownTicks: number }): boolean {
        if (input.tick < (this.nextAttackTick.get(input.playerId) ?? 0)) return false;
        this.nextAttackTick.set(input.playerId, input.tick + input.cooldownTicks);
        return true;
    }

    remainingCooldown(playerId: string): number {
        return Math.max(0, (this.nextAttackTick.get(playerId) ?? 0) - this.tick);
    }

    receive(sessionId: string, value: unknown): void {
        if (isMeleeCommand(value) && value.type === 'melee-attack')
            this.pending.set(sessionId, value);
    }
    leave(sessionId: string): void {
        this.pending.delete(sessionId);
    }
    step({
        snapshots,
        zombies,
        obstacles,
        damage,
        health,
    }: {
        snapshots: ReadonlyMap<string, MovementSnapshot>;
        zombies: readonly ZombieState[];
        obstacles: readonly WorldObstacle[];
        damage: (id: string, amount: number) => { damage: number; isKilled: boolean } | null;
        health: (snapshot: MovementSnapshot) => number;
    }): void {
        this.tick++;
        this.actions.clear();

        for (const sessionId of this.pending.keys()) {
            const snapshot = snapshots.get(sessionId);
            if (snapshot === undefined || health(snapshot) <= 0) continue;

            const { player, tick } = snapshot;
            const equipped = this.equipment.hands(player.playerId);
            const weapon = equipped?.kind;
            if (equipped?.kind === 'club' && clubDurability(equipped) === 0) continue;
            const isReady = tick >= (this.nextAttackTick.get(player.playerId) ?? 0);
            if (!isMeleeWeaponId(weapon) || !isReady) continue;

            // A miss also consumes a swing; tabs share this cooldown.
            const definition = meleeWeapons[weapon];
            this.reserveAttack({
                playerId: player.playerId,
                tick,
                cooldownTicks: definition.cooldownTicks,
            });
            const target = findMeleeTarget({
                position: player.position,
                zombies,
                obstacles,
                weapon,
            });
            const applied =
                target === undefined ? null : damage(target.zombieId, definition.damage);
            let impact: MeleeImpact = { outcome: 'miss', position: { ...player.position } };

            if (target !== undefined && applied !== null) {
                if (equipped?.kind === 'club' && applied.damage > 0) {
                    this.equipment.stageItem({
                        ...equipped,
                        durability: clubDurability(equipped) - 1,
                    });
                }

                impact = {
                    outcome: applied.isKilled ? 'kill' : 'hit',
                    zombieId: target.zombieId,
                    position: { ...target.position },
                    damage: applied.damage,
                };
            }

            this.actions.set(player.playerId, {
                type: 'melee-action',
                protocolVersion,
                meleeVersion,
                worldId: snapshot.worldId,
                playerId: player.playerId,
                tick,
                weapon,
                impact,
            });
        }
        this.pending.clear();
    }
    action(movement: MovementSnapshot): MeleeAction | null {
        return this.actions.get(movement.player.playerId) ?? null;
    }
    snapshot(movement: MovementSnapshot): MeleeSnapshot {
        return {
            type: 'melee-state',
            protocolVersion,
            meleeVersion,
            worldId: movement.worldId,
            playerId: movement.player.playerId,
            tick: movement.tick,
            weapon: this.equipment.weapon(movement),
        };
    }
}
