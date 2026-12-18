import {
    fridge,
    garden,
    hungerSettings,
    rainBarrel,
    thirstSettings,
    workshopTap,
} from '@zombi-survive/content';
import {
    advanceNeeds,
    initialPlayerNeeds,
    isTapRunning,
    rainStockAt,
    staminaEffectsFromNeeds,
} from '@zombi-survive/simulation';
import { expect, test } from 'vitest';

const hour = 3_600_000;

test('a drink covers a day and one ration covers thirty world hours, with distinct penalties', () => {
    const day = advanceNeeds(initialPlayerNeeds, 24 * hour);
    const firstMeal = advanceNeeds(initialPlayerNeeds, 30 * hour);
    expect(day.thirstMs).toBe(thirstSettings.servingReliefMs);
    expect(firstMeal.hungerMs).toBe(hungerSettings.rationReliefMs);
    const effectsAt = (hours: number) =>
        staminaEffectsFromNeeds(advanceNeeds(initialPlayerNeeds, hours * hour));
    expect(effectsAt(35)).toMatchObject({ isRecoverySlowed: false, isDrainIncreased: false });
    expect(effectsAt(36)).toMatchObject({ isRecoverySlowed: false, isDrainIncreased: true });
    expect(effectsAt(40)).toMatchObject({ isRecoverySlowed: true, isDrainIncreased: true });
});

test('the first rain supports planting before night and late watering leaves time before the third midnight', () => {
    const supply = { stockMs: 0, worldTimeMs: 0 };
    const first = 10 * hour;
    const second = 42 * hour;
    const stockMs = rainStockAt(supply, first);
    expect(stockMs).toBe(4 * rainBarrel.rainMsPerServing);
    expect(isTapRunning({ worldTimeMs: first, connectedAtMs: 0 })).toBe(true);
    expect(workshopTap.supplyDurationMs).toBe(24 * hour);
    expect(fridge.powerDurationMs).toBe(36 * hour);
    expect(
        rainStockAt({ worldTimeMs: first, stockMs: stockMs - rainBarrel.rainMsPerServing }, second),
    ).toBeGreaterThanOrEqual(2 * rainBarrel.rainMsPerServing);
    expect(first + garden.moistureMs).toBeLessThan(second);
    expect(second + garden.maturityMs - garden.moistureMs).toBe(60 * hour);
});
