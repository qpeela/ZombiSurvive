import { weatherSettings, type WorldWeather } from '@zombi-survive/content';

/** No browser timer or random state: an empty running host already advances this clock. */
export const getWorldWeather = (worldTimeMs: number): WorldWeather => {
    const isValidTime = Number.isSafeInteger(worldTimeMs) && worldTimeMs >= 0;
    if (!isValidTime) throw new RangeError('Invalid weather world time.');

    const cycleTimeMs = worldTimeMs % weatherSettings.cycleWorldMs;
    const isFoggy =
        cycleTimeMs >= weatherSettings.fogStartsAtWorldMs &&
        cycleTimeMs < weatherSettings.fogEndsAtWorldMs;
    if (isFoggy) return 'fog';

    const rainTimeMs = cycleTimeMs % weatherSettings.rainCycleWorldMs;
    const isRaining =
        rainTimeMs >= weatherSettings.rainStartsAtWorldMs &&
        rainTimeMs < weatherSettings.rainEndsAtWorldMs;

    return isRaining ? 'rain' : 'clear';
};

// Integrate the scheduled rain windows, excluding the part replaced by fog.
const rainInCycle = (untilMs: number): number => {
    const {
        rainCycleWorldMs,
        rainStartsAtWorldMs,
        rainEndsAtWorldMs,
        fogStartsAtWorldMs,
        fogEndsAtWorldMs,
    } = weatherSettings;
    let rainMs = 0;
    for (let start = rainStartsAtWorldMs; start < untilMs; start += rainCycleWorldMs) {
        const end = Math.min(untilMs, start + (rainEndsAtWorldMs - rainStartsAtWorldMs));
        const fogOverlap = Math.max(
            0,
            Math.min(end, fogEndsAtWorldMs) - Math.max(start, fogStartsAtWorldMs),
        );
        rainMs += end - start - fogOverlap;
    }

    return rainMs;
};
const rainPerCycleMs = rainInCycle(weatherSettings.cycleWorldMs);

export const rainfallUntil = (worldTimeMs: number): number => {
    const { cycleWorldMs } = weatherSettings;

    return (
        Math.floor(worldTimeMs / cycleWorldMs) * rainPerCycleMs +
        rainInCycle(worldTimeMs % cycleWorldMs)
    );
};
