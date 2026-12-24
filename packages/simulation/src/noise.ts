import {
    type BaseSite,
    fenceSettings,
    freightStation,
    pistolSettings,
    workshopDoor,
} from '@zombi-survive/content';
import type { WorldObstacle, WorldPosition, ZombieState } from '@zombi-survive/domain';

import { doorFace } from './door-attack.ts';
import { fenceApproach } from './fence-attack.ts';
import { movementStepSeconds } from './movement.ts';
import { moveZombieToward } from './zombie-movement.ts';
import { distanceBetween } from './zombie-navigation.ts';

type Section = BaseSite['sections'][number];

export type NoiseSource =
    | { readonly kind: 'gunshot'; readonly origin: WorldPosition }
    | { readonly kind: 'door' }
    | { readonly kind: 'station-alarm' }
    | { readonly kind: 'construction'; readonly section: Section };

const noiseSettings = {
    gunshot: pistolSettings,
    door: workshopDoor,
    construction: fenceSettings,
    'station-alarm': freightStation.alarm,
};

const noiseOrigin = (source: NoiseSource): WorldPosition => {
    if (source.kind === 'door') return workshopDoor.position;

    if (source.kind === 'station-alarm') return freightStation.alarm.position;

    return source.kind === 'construction' ? source.section.position : source.origin;
};

export type HeardNoise = {
    readonly position: WorldPosition;
    readonly expiresAtTick: number;
    readonly atDoor?: true;
    readonly fenceSection?: Section;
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
    const settings = noiseSettings[source.kind];
    const origin = noiseOrigin(source);
    const expiresAtTick = noiseTick + settings.noiseInterestTicks;
    const current = noiseTick <= tick && expiresAtTick > tick;
    const inRange = distanceBetween(position, origin) <= settings.noiseRadiusMeters;
    if (!current || !inRange) return null;

    return {
        position: { ...origin },
        expiresAtTick,
        ...(source.kind === 'door' ? { atDoor: true } : {}),
        ...(source.kind === 'construction' ? { fenceSection: source.section } : {}),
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

    const { position, zombieId } = zombie;
    const listener = { zombieId, targetPlayerId: null, position };
    if (tick >= heard.expiresAtTick) return listener;

    const movement = { position, obstacles, stepSeconds };
    const approach = (target: WorldPosition) =>
        moveZombieToward({ ...movement, target, stopRangeMeters: 0 });
    if (heard.atDoor === true) return { ...listener, position: approach(doorApproach(position)) };

    const section = heard.fenceSection;
    const isStanding =
        section !== undefined && obstacles.some(wall => wall.fenceSection?.id === section.id);
    if (!isStanding)
        return { ...listener, position: moveZombieToward({ ...movement, target: heard.position }) };

    const face = fenceApproach(position, section);
    const next = approach(face);
    const isAtFace = distanceBetween(position, face) <= 1e-8;
    const isMoving = distanceBetween(position, next) > 0;
    if (isAtFace || isMoving) return { ...listener, position: next };

    // The nearer face can be inside a sealed perimeter. Try the other side.
    const opposite = {
        xMeters: 2 * heard.position.xMeters - face.xMeters,
        yMeters: 2 * heard.position.yMeters - face.yMeters,
    };

    return { ...listener, position: approach(opposite) };
};
