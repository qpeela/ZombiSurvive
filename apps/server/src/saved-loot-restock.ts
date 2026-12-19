import { deadwood, workshopCrate } from '@zombi-survive/content';
import type { GroundItem, ItemLocation } from '@zombi-survive/domain';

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
    known.add(deadwood.id);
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

/** A bundle keeps its canonical instance ID even after corpse expiry. */
export const validateDeadwoodSave = ({
    locations,
    restocks,
}: {
    locations: readonly ItemLocation[];
    restocks: ReadonlyMap<string, number>;
}): void => {
    const deadline = restocks.get(deadwood.id);
    let latest: number | undefined;
    for (const { item } of locations) {
        if (item.kind !== 'firewood') continue;

        const time = Number(item.itemId.split(':').at(-1));
        // The saved deadline survives later changes to the replenishment interval.
        if (time <= 0) invalid();

        latest = Math.max(latest ?? 0, time);
    }

    if (deadline !== latest) invalid();
};

export const writeSavedRestocks = (
    timers: ReadonlyMap<string, number>,
    points: readonly GroundItem[],
): string => {
    const serialized = JSON.stringify([...timers].sort(([a], [b]) => a.localeCompare(b)));
    readSavedRestocks(serialized, points);
    return serialized;
};
