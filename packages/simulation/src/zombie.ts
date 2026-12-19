import { zombieSettings } from '@zombi-survive/content';
import type { PlayerMovementState, WorldObstacle } from '@zombi-survive/domain';

import { doorContact } from './door-attack.ts';
import { fenceContact } from './fence-attack.ts';
import { movementStepSeconds } from './movement.ts';
import { moveZombieToward, type Pursuer } from './zombie-movement.ts';
import { distanceBetween, isSegmentClear } from './zombie-navigation.ts';

/** Only connected players participate. Inputs are server-owned, validated world state. */
export const stepZombie = ({
    zombie,
    players,
    obstacles,
    stepSeconds,
}: {
    zombie: Pursuer;
    players: readonly PlayerMovementState[];
    obstacles: readonly WorldObstacle[];
    stepSeconds: number;
}): Pursuer => {
    if (stepSeconds !== movementStepSeconds) {
        throw new RangeError('Zombie requires the fixed movement step.');
    }

    const opaque = obstacles.filter(wall => wall.isTransparent !== true);
    const inSight = (player: PlayerMovementState) =>
        isSegmentClear({ start: zombie.position, end: player.position, obstacles: opaque });

    let target = players.find(player => {
        const isCurrentTarget = player.playerId === zombie.targetPlayerId;
        const isInRange =
            distanceBetween(zombie.position, player.position) <= zombieSettings.pursuitRangeMeters;

        return isCurrentTarget && isInRange && inSight(player);
    });

    if (target === undefined) {
        const visible = players.filter(player => {
            const isInSight =
                distanceBetween(zombie.position, player.position) <=
                zombieSettings.sightRangeMeters;

            return isInSight && inSight(player);
        });
        visible.sort((first, second) => {
            const difference =
                distanceBetween(zombie.position, first.position) -
                distanceBetween(zombie.position, second.position);

            if (difference !== 0) {
                return difference;
            }

            return first.playerId < second.playerId ? -1 : Number(first.playerId > second.playerId);
        });
        target = visible[0];
    }

    const { lastSeen, position, zombieId } = zombie;
    const memory =
        target === undefined
            ? lastSeen
            : {
                  playerId: target.playerId,
                  position: { ...target.position },
                  remainingTicks: zombieSettings.searchTicks,
              };

    if (
        memory === undefined ||
        memory.remainingTicks === 0 ||
        !players.some(player => player.playerId === memory.playerId)
    ) {
        return { zombieId, position, targetPlayerId: null };
    }

    const path = { start: position, end: memory.position, obstacles };
    const fence = target === undefined ? fenceContact(path) : null;
    const contact = fence?.position ?? doorContact(path);
    const destination = moveZombieToward({
        position,
        target: contact ?? memory.position,
        ...(contact === null ? {} : { stopRangeMeters: 0 }),
        obstacles,
        stepSeconds,
    });

    return {
        zombieId,
        position: destination,
        ...(fence !== null && distanceBetween(destination, fence.position) <= 1e-8
            ? { fenceContact: fence.id }
            : {}),
        targetPlayerId: target?.playerId ?? null,
        lastSeen:
            target === undefined
                ? { ...memory, remainingTicks: memory.remainingTicks - 1 }
                : memory,
    };
};
