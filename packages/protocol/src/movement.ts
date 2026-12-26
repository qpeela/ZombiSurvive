import type {
    BaseWalls,
    MovementDirection,
    PlayerMovementState,
    WorkshopAction,
    WorkshopState,
    WorldId,
    WorldPosition,
} from '@zombi-survive/domain';
import { isChestSlot, isCropGrowth, isWorkshopState, rackGeneration } from '@zombi-survive/domain';

export const protocolVersion = 5;
export const maxWorldPlayers = 8;

export type MovementInputCommand = {
    readonly type: 'movement-input';
    readonly protocolVersion: typeof protocolVersion;
    readonly sequence: number;
    readonly isSprinting: boolean;
    readonly isSneaking: boolean;
    readonly direction: MovementDirection;
};

export type MovementTargetCommand = {
    readonly type: 'movement-target';
    readonly protocolVersion: typeof protocolVersion;
    readonly sequence: number;
    readonly isSprinting: boolean;
    readonly isSneaking: boolean;
    readonly target: WorldPosition;
};

export const isMovementTargetCommand = (value: unknown): value is MovementTargetCommand => {
    if (!isRecord(value)) {
        return false;
    }

    const isSupportedType = value['type'] === 'movement-target';
    const isSupportedVersion = value['protocolVersion'] === protocolVersion;
    const isValidSequence = isPositiveInteger(value['sequence']);
    const isValidSprint = typeof value['isSprinting'] === 'boolean';
    const isValidSneak = typeof value['isSneaking'] === 'boolean';
    const target = value['target'];

    if (
        !isSupportedType ||
        !isSupportedVersion ||
        !isValidSequence ||
        !isValidSprint ||
        !isValidSneak ||
        !isRecord(target)
    ) {
        return false;
    }

    const isTargetCoordinate = (coordinate: unknown): boolean =>
        typeof coordinate === 'number' &&
        Number.isFinite(coordinate) &&
        Math.abs(coordinate) <= 1_000_000;

    return isTargetCoordinate(target['xMeters']) && isTargetCoordinate(target['yMeters']);
};

export type MovementSnapshot = {
    readonly type: 'movement-snapshot';
    /** Present on hosts supporting construction once a deck is installed. */
    readonly baseWalls?: BaseWalls;
    readonly workshop?: WorkshopState;
    readonly doorOccupied?: boolean;
    readonly climb?: 'climb-in' | 'climb-out';
    readonly worldTimeMs?: number;
    readonly protocolVersion: typeof protocolVersion;
    readonly worldId: WorldId;
    readonly tick: number;
    readonly player: PlayerMovementState;
    readonly otherPlayers: readonly PlayerMovementState[];
    readonly lastProcessedInputSequence: number | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> => {
    const isObject = typeof value === 'object' && value !== null;

    return isObject && !Array.isArray(value);
};

const isAxis = (value: unknown): boolean => value === -1 || value === 0 || value === 1;

const isPositiveInteger = (value: unknown): boolean => {
    if (typeof value !== 'number') {
        return false;
    }

    const isSafeInteger = Number.isSafeInteger(value);
    const isPositive = value > 0;

    return isSafeInteger && isPositive;
};

const isId = (value: unknown): value is string => {
    if (typeof value !== 'string') {
        return false;
    }

    const isValidLength = value.length > 0 && value.length <= 128;
    const isTrimmed = value.trim() === value;

    return isValidLength && isTrimmed;
};

const isTick = (value: unknown): boolean => {
    if (typeof value !== 'number') {
        return false;
    }

    const isSafeInteger = Number.isSafeInteger(value);
    const isNonNegative = value >= 0;

    return isSafeInteger && isNonNegative;
};

const isCoordinate = (value: unknown): boolean => {
    if (typeof value !== 'number') {
        return false;
    }

    return Number.isFinite(value);
};

export const isMovementInputCommand = (value: unknown): value is MovementInputCommand => {
    if (!isRecord(value)) {
        return false;
    }

    const isSupportedType = value['type'] === 'movement-input';
    const isSupportedVersion = value['protocolVersion'] === protocolVersion;
    const isValidSequence = isPositiveInteger(value['sequence']);
    const isValidSprint = typeof value['isSprinting'] === 'boolean';
    const isValidSneak = typeof value['isSneaking'] === 'boolean';
    const direction = value['direction'];

    if (
        !isSupportedType ||
        !isSupportedVersion ||
        !isValidSequence ||
        !isValidSprint ||
        !isValidSneak ||
        !isRecord(direction)
    ) {
        return false;
    }

    const isValidX = isAxis(direction['x']);
    const isValidY = isAxis(direction['y']);

    return isValidX && isValidY;
};

const isPlayer = (value: unknown): value is PlayerMovementState => {
    if (!isRecord(value)) {
        return false;
    }

    if (!isId(value['playerId'])) {
        return false;
    }

    const stamina = value['stamina'];
    const isValidStamina =
        typeof stamina === 'number' && Number.isFinite(stamina) && stamina >= 0 && stamina <= 1;
    const isValidExhaustion = typeof value['isExhausted'] === 'boolean';

    const isValidSneak = typeof value['isSneaking'] === 'boolean';
    const noise = value['noiseRadiusMeters'];
    const isValidNoise = typeof noise === 'number' && Number.isFinite(noise) && noise >= 0;

    if (!isValidStamina || !isValidExhaustion || !isValidSneak || !isValidNoise) {
        return false;
    }

    const carriedWeight = value['carriedWeightGrams'];
    const isValidWeight =
        carriedWeight === undefined ||
        (typeof carriedWeight === 'number' &&
            Number.isSafeInteger(carriedWeight) &&
            carriedWeight >= 0);
    if (!isValidWeight) return false;

    const isWalkSlowedByCold = value['isWalkSlowedByCold'];
    if (isWalkSlowedByCold !== undefined && typeof isWalkSlowedByCold !== 'boolean') return false;

    const effects = value['staminaEffects'];
    const maximum = isRecord(effects) ? effects['maximumStamina'] : undefined;
    const isValidMaximum =
        maximum === undefined ||
        (typeof maximum === 'number' && Number.isFinite(maximum) && maximum > 0 && maximum <= 1);
    const isValidEffects =
        effects === undefined ||
        (isRecord(effects) &&
            typeof effects['isRecoverySlowed'] === 'boolean' &&
            typeof effects['isDrainIncreased'] === 'boolean' &&
            isValidMaximum);
    if (!isValidEffects) return false;

    const position = value['position'];

    if (!isRecord(position)) {
        return false;
    }

    const isValidX = isCoordinate(position['xMeters']);
    const isValidY = isCoordinate(position['yMeters']);

    return isValidX && isValidY;
};

export const isMovementSnapshot = (value: unknown): value is MovementSnapshot => {
    if (!isRecord(value)) {
        return false;
    }

    const isSupportedType = value['type'] === 'movement-snapshot';
    const isSupportedVersion = value['protocolVersion'] === protocolVersion;
    const isValidTick = isTick(value['tick']);
    const isValidWorldId = isId(value['worldId']);
    const sequence = value['lastProcessedInputSequence'];
    const isValidAcknowledgement = sequence === null || isPositiveInteger(sequence);
    const walls = value['baseWalls'];
    if (walls !== undefined) {
        if (!isRecord(walls) || !isId(walls['siteId'])) return false;
        const noiseRadius = walls['constructionNoiseRadiusMeters'];
        if (noiseRadius !== undefined && !isPositiveInteger(noiseRadius)) return false;

        if ('hasRoof' in walls && typeof walls['hasRoof'] !== 'boolean') return false;
        if ('hasBed' in walls && typeof walls['hasBed'] !== 'boolean') return false;
        const rain = walls['roofRain'];
        if (rain !== undefined && walls['hasRoof'] !== true) return false;
        if (rain !== undefined && rain !== null) {
            if (!isRecord(rain) || !isTick(rain['stockMs']) || !isTick(rain['worldTimeMs']))
                return false;
        }

        const bed = walls['potatoBed'];
        if (bed !== undefined && bed !== null && bed !== 'empty' && !isCropGrowth(bed))
            return false;

        const yard = walls['yard'];
        if (yard !== undefined) {
            if (!isRecord(yard)) return false;
            const deadline = yard['hearthUntilWorldMs'];
            if (deadline !== null && !isTick(deadline)) return false;

            const rackId = yard['rackId'];
            if (rackId !== undefined && deadline === null) return false;
            if (rackId !== undefined && rackId !== null && rackGeneration(rackId) === null)
                return false;

            const stones = yard['stones'];
            const isSource =
                stones === 'pile' ||
                stones === 'pack' ||
                stones === 'corpse' ||
                stones === 'chest' ||
                stones === 'crate';
            if (deadline === null ? !isSource : stones !== 'hearth') return false;
        }

        const chest = walls['chest'];
        if (chest !== undefined && chest !== null) {
            if (!isRecord(chest) || !isChestSlot(chest['slot']) || !isTick(chest['count']))
                return false;
        }

        const ids = walls['sectionIds'];
        if (!Array.isArray(ids) || ids.length > 9 || !ids.every(isId)) return false;
        if (new Set(ids).size !== ids.length) return false;

        const gate = walls['gate'];
        const hasGate = gate !== undefined && gate !== null;
        if (hasGate) {
            if (!isRecord(gate) || !isId(gate['itemId'])) return false;
            if (typeof gate['isOpen'] !== 'boolean' || !isTick(gate['revision'])) return false;
        }

        const health = walls['health'];
        if (health !== undefined) {
            if (!isRecord(health) || ids.includes('gate')) return false;
            const parts = hasGate ? [...ids, 'gate'] : ids;
            if (Object.keys(health).length !== parts.length) return false;
            if (!parts.every(id => Object.hasOwn(health, id) && isPositiveInteger(health[id])))
                return false;
        }

        const damaged = walls['damagedPlanks'];
        if (damaged !== undefined) {
            if (!isRecord(damaged) || health === undefined) return false;

            const plankIds = new Set<string>();
            for (const [part, id] of Object.entries(damaged)) {
                if (!Object.hasOwn(health, part) || !isId(id) || plankIds.has(id)) return false;
                if (part === 'gate' && (!hasGate || gate['itemId'] !== id)) return false;

                plankIds.add(id);
            }
        }
    }

    if (value['workshop'] !== undefined && !isWorkshopState(value['workshop'])) return false;
    if (value['doorOccupied'] !== undefined && typeof value['doorOccupied'] !== 'boolean')
        return false;
    const climb = value['climb'];
    if (climb !== undefined && climb !== 'climb-in' && climb !== 'climb-out') return false;
    const worldTime = value['worldTimeMs'];
    const isValidWorldTime =
        worldTime === undefined ||
        (typeof worldTime === 'number' && Number.isSafeInteger(worldTime) && worldTime >= 0);
    if (!isValidWorldTime) return false;

    const player = value['player'];

    if (
        !isSupportedType ||
        !isSupportedVersion ||
        !isValidTick ||
        !isValidWorldId ||
        !isValidAcknowledgement ||
        !isPlayer(player)
    ) {
        return false;
    }

    const others = value['otherPlayers'];

    if (!Array.isArray(others) || others.length >= maxWorldPlayers) {
        return false;
    }

    const ids = new Set([player.playerId]);

    for (const other of others) {
        if (!isPlayer(other)) {
            return false;
        }

        if (ids.has(other.playerId)) {
            return false;
        }

        ids.add(other.playerId);
    }

    return true;
};

/** Copy the player fields carried by snapshots, detaching mutable nested input values. */
export const copyMovementPlayer = (player: PlayerMovementState): PlayerMovementState => ({
    playerId: player.playerId,
    stamina: player.stamina,
    ...(player.carriedWeightGrams === undefined
        ? {}
        : { carriedWeightGrams: player.carriedWeightGrams }),
    ...(player.staminaEffects === undefined
        ? {}
        : {
              staminaEffects: {
                  isRecoverySlowed: player.staminaEffects.isRecoverySlowed,
                  isDrainIncreased: player.staminaEffects.isDrainIncreased,
                  ...(player.staminaEffects.maximumStamina === undefined
                      ? {}
                      : { maximumStamina: player.staminaEffects.maximumStamina }),
              },
          }),
    ...(player.isWalkSlowedByCold === undefined
        ? {}
        : { isWalkSlowedByCold: player.isWalkSlowedByCold }),
    isExhausted: player.isExhausted,
    isSneaking: player.isSneaking,
    noiseRadiusMeters: player.noiseRadiusMeters,
    position: { xMeters: player.position.xMeters, yMeters: player.position.yMeters },
});

export const isWorkshopCommand = (
    value: unknown,
): value is WorkshopAction & {
    readonly type: 'workshop-action';
    readonly protocolVersion: typeof protocolVersion;
} => {
    if (
        !isRecord(value) ||
        value['type'] !== 'workshop-action' ||
        value['protocolVersion'] !== protocolVersion
    )
        return false;
    const isAction =
        value['action'] === 'install-barricade' ||
        value['action'] === 'remove-barricade' ||
        value['action'] === 'open-door' ||
        value['action'] === 'close-door' ||
        value['action'] === 'open-curtain' ||
        value['action'] === 'close-curtain' ||
        value['action'] === 'open-window' ||
        value['action'] === 'close-window' ||
        value['action'] === 'climb-in' ||
        value['action'] === 'climb-out';
    const revision = value['revision'];

    return (
        isAction && typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0
    );
};
