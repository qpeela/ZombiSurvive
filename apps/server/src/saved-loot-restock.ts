import { deadwood, farmstead, workshopCrate } from '@zombi-survive/content';
import {
    type GroundItem,
    isPotatoProduct,
    type ItemLocation,
    restockPointId,
} from '@zombi-survive/domain';
import { plankBundleId } from '@zombi-survive/simulation';

const gatheredSources = [deadwood, ...farmstead.rows];

const invalid = (): never => {
    throw new Error('Solo save contains invalid loot restock timers.');
};

export const readSavedRestocks = (
    value: unknown,
    points: readonly GroundItem[],
): ReadonlyMap<string, number> => {
    if (typeof value !== 'string') return invalid();
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return invalid();
    const known = new Set(
        points
            .filter(
                point =>
                    point.kind !== 'waterBottle' &&
                    point.kind !== 'apple' &&
                    point.kind !== 'ration' &&
                    point.kind !== 'seeds' &&
                    point.kind !== 'cloth' &&
                    point.kind !== 'repairKit' &&
                    point.kind !== 'waterTablet' &&
                    point.itemId !== workshopCrate.stock.itemId,
            )
            .map(point => point.itemId),
    );
    for (const source of gatheredSources) known.add(source.id);
    const timers = new Map<string, number>();
    for (const entry of parsed as unknown[]) {
        if (!Array.isArray(entry) || entry.length !== 2) return invalid();
        const [pointId, deadline] = entry as unknown[];
        const isKnownPoint = typeof pointId === 'string' && known.has(pointId);
        const isValidDeadline =
            typeof deadline === 'number' && Number.isSafeInteger(deadline) && deadline >= 0;
        if (!isKnownPoint || !isValidDeadline || timers.has(pointId)) return invalid();
        timers.set(pointId, deadline);
    }
    return timers;
};

/** Each harvested source keeps its latest instance ID even after corpse expiry. */
export const validateGatheredItems = ({
    locations,
    restocks,
}: {
    locations: readonly ItemLocation[];
    restocks: ReadonlyMap<string, number>;
}): void => {
    const latest = new Map<string, number>();
    for (const { item } of locations) {
        if (item.kind !== 'firewood' && item.kind !== 'plank' && !isPotatoProduct(item.kind))
            continue;

        const gatheredId = item.kind === 'plank' ? plankBundleId(item.itemId) : item.itemId;
        if (gatheredId === null) return invalid();

        const source = restockPointId(gatheredId);
        if (source === null) return invalid();
        const time = Number(gatheredId.split(':').at(-1));
        // The saved deadline survives later changes to the replenishment interval.
        if (time <= 0) invalid();

        latest.set(source, Math.max(latest.get(source) ?? 0, time));
    }

    for (const { id } of gatheredSources) {
        if (restocks.get(id) !== latest.get(id)) invalid();
    }
};

export const writeSavedRestocks = (
    timers: ReadonlyMap<string, number>,
    points: readonly GroundItem[],
): string => {
    const serialized = JSON.stringify([...timers].sort(([a], [b]) => a.localeCompare(b)));
    readSavedRestocks(serialized, points);
    return serialized;
};
