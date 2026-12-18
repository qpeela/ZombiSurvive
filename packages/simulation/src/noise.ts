import { pistolSettings, workshopDoor } from '@zombi-survive/content';
import type { WorldObstacle, WorldPosition, ZombieState } from '@zombi-survive/domain';

import { doorFace } from './door-attack.ts';
import { movementStepSeconds } from './movement.ts';
import { moveZombieToward } from './zombie-movement.ts';
import { distanceBetween } from './zombie-navigation.ts';

export type NoiseSource =
    { readonly kind: 'gunshot'; readonly origin: WorldPosition } | { readonly kind: 'door' };

export type HeardNoise = {
    readonly position: WorldPosition;
    readonly expiresAtTick: number;
    readonly atDoor?: true;
};

type Hearing = {
    readonly position: WorldPosition;
    readonly tick: number;
};

export const hearNoise = ({
    position,
    source,
    noiseTick,
    tick,
}: Hearing & {
    readonly source: NoiseSource;
    readonly noiseTick: number;
}): HeardNoise | null => {
    const settings = source.kind === 'door' ? workshopDoor : pistolSettings;
    const origin = source.kind === 'door' ? workshopDoor.position : source.origin;
    const expiresAtTick = noiseTick + settings.noiseInterestTicks;
    const current = noiseTick <= tick && expiresAtTick > tick;
    const inRange = distanceBetween(position, origin) <= settings.noiseRadiusMeters;
    if (!current || !inRange) return null;

    return {
        position: { ...origin },
        expiresAtTick,
        ...(source.kind === 'door' ? { atDoor: true } : {}),
    };
};

export const hearGunshot = ({
    position,
    origin,
    shotTick,
    tick,
}: Hearing & {
    readonly origin: WorldPosition;
    readonly shotTick: number;
}): HeardNoise | null =>
    hearNoise({ position, source: { kind: 'gunshot', origin }, noiseTick: shotTick, tick });

// The origin of a door sound lies inside the obstacle. Route to its accessible face.
const doorApproach = (position: WorldPosition): WorldPosition => {
    const { position: center } = workshopDoor;
    const outside = position.yMeters < center.yMeters;

    return { xMeters: center.xMeters, yMeters: doorFace(outside) };
};

export const stepNoiseInvestigation = ({
    zombie,
    heard,
    tick,
    obstacles,
    stepSeconds,
}: {
    zombie: ZombieState;
    heard: HeardNoise;
    tick: number;
    obstacles: readonly WorldObstacle[];
    stepSeconds: number;
}): ZombieState => {
    if (stepSeconds !== movementStepSeconds)
        throw new RangeError('Zombie requires the fixed movement step.');
    if (tick >= heard.expiresAtTick) return { ...zombie, targetPlayerId: null };

    const atDoor = heard.atDoor === true;
    return {
        ...zombie,
        targetPlayerId: null,
        position: moveZombieToward({
            position: zombie.position,
            target: atDoor ? doorApproach(zombie.position) : heard.position,
            ...(atDoor ? { stopRangeMeters: 0 } : {}),
            obstacles,
            stepSeconds,
        }),
    };
};
