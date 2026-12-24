import { fenceSettings, rainBarrel, supplyChest } from '@zombi-survive/content';
import type { MovementDirection, MovementModifiers, WorldPosition } from '@zombi-survive/domain';
import {
    copyMovementPlayer,
    isMovementInputCommand,
    isMovementSnapshot,
    isMovementTargetCommand,
    type MovementInputCommand,
    type MovementSnapshot,
    type MovementTargetCommand,
    protocolVersion,
} from '@zombi-survive/protocol';

export const createMovementTarget = (
    sequence: number,
    target: WorldPosition,
    { isSprinting = false, isSneaking = false }: MovementModifiers = {},
): MovementTargetCommand => {
    const command: MovementTargetCommand = {
        type: 'movement-target',
        protocolVersion,
        sequence,
        isSprinting,
        isSneaking,
        target: { xMeters: target.xMeters, yMeters: target.yMeters },
    };

    if (!isMovementTargetCommand(command)) {
        throw new Error('Invalid movement target.');
    }

    return command;
};

export const createMovementInput = (
    sequence: number,
    direction: MovementDirection,
    { isSprinting = false, isSneaking = false }: MovementModifiers = {},
): MovementInputCommand => {
    const command: MovementInputCommand = {
        type: 'movement-input',
        protocolVersion,
        sequence,
        isSprinting,
        isSneaking,
        direction: { x: direction.x, y: direction.y },
    };

    if (!isMovementInputCommand(command)) {
        throw new Error('Invalid movement input.');
    }

    return command;
};

export const readMovementSnapshot = (value: unknown): MovementSnapshot | null => {
    if (!isMovementSnapshot(value)) {
        return null;
    }

    const rain = value.baseWalls?.roofRain;
    if (rain) {
        if (value.worldTimeMs === undefined || rain.worldTimeMs > value.worldTimeMs) return null;
        if (rain.stockMs > rainBarrel.capacity * rainBarrel.rainMsPerServing) return null;
    }

    const bed = value.baseWalls?.potatoBed;
    const hasCrop = bed !== undefined && bed !== null && bed !== 'empty';
    if (hasCrop) {
        const lastChange = bed.wateredAtWorldMs ?? bed.plantedAtWorldMs;
        if (value.worldTimeMs === undefined || lastChange > value.worldTimeMs) return null;
    }

    const potatoBed = hasCrop ? { ...bed } : bed;
    const gate = value.baseWalls?.gate;
    const gateState = gate === null || gate === undefined ? gate : { ...gate };
    const health = value.baseWalls?.health;
    const constructionNoiseRadiusMeters = value.baseWalls?.constructionNoiseRadiusMeters;
    const chest = value.baseWalls?.chest;
    if (chest && chest.count > supplyChest.capacity) return null;
    const chestState = chest === undefined || chest === null ? chest : { ...chest };

    if (health !== undefined && Object.values(health).some(hp => hp > fenceSettings.maxHealth))
        return null;

    const damagedPlanks = value.baseWalls?.damagedPlanks;
    if (damagedPlanks !== undefined && health !== undefined) {
        for (const [key, hp] of Object.entries(health)) {
            const isDamaged = hp < fenceSettings.maxHealth;
            if (isDamaged !== Object.hasOwn(damagedPlanks, key)) return null;
        }
    }

    return {
        type: value.type,
        protocolVersion: value.protocolVersion,
        worldId: value.worldId,
        tick: value.tick,
        ...(value.baseWalls === undefined
            ? {}
            : {
                  baseWalls: {
                      siteId: value.baseWalls.siteId,
                      sectionIds: [...value.baseWalls.sectionIds],
                      ...(potatoBed === undefined ? {} : { potatoBed }),
                      ...(rain === undefined ? {} : { roofRain: rain && { ...rain } }),
                      ...(value.baseWalls.yard === undefined
                          ? {}
                          : { yard: { ...value.baseWalls.yard } }),
                      ...(chestState === undefined ? {} : { chest: chestState }),
                      ...(value.baseWalls.hasBed === undefined
                          ? {}
                          : { hasBed: value.baseWalls.hasBed }),
                      ...(value.baseWalls.hasRoof === undefined
                          ? {}
                          : { hasRoof: value.baseWalls.hasRoof }),
                      ...(health === undefined ? {} : { health: { ...health } }),
                      ...(constructionNoiseRadiusMeters === undefined
                          ? {}
                          : { constructionNoiseRadiusMeters }),
                      ...(damagedPlanks === undefined
                          ? {}
                          : { damagedPlanks: { ...damagedPlanks } }),
                      ...(gateState === undefined ? {} : { gate: gateState }),
                  },
              }),
        ...(value.workshop === undefined ? {} : { workshop: { ...value.workshop } }),
        ...(value.climb === undefined ? {} : { climb: value.climb }),
        ...(value.doorOccupied === undefined ? {} : { doorOccupied: value.doorOccupied }),
        ...(value.worldTimeMs === undefined ? {} : { worldTimeMs: value.worldTimeMs }),
        player: copyMovementPlayer(value.player),
        otherPlayers: value.otherPlayers.map(copyMovementPlayer),
        lastProcessedInputSequence: value.lastProcessedInputSequence,
    };
};
