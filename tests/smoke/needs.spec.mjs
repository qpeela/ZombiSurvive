import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import {
    burner,
    coldSettings,
    fatigueSettings,
    fridge,
    garden,
    groceryApple,
    hungerSettings,
    movementSettings,
    rainBarrel,
    rationLoot,
    restSettings,
    sleepingBag,
    thirstSettings,
    weatherSettings,
    wetnessSettings,
    workbench,
    workshopBench,
    workshopCanopy,
    workshopCrate,
    workshopDoor,
    workshopTap,
    workshopWater,
    workshopWindow,
} from '@zombi-survive/content';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld, clickWorld, movePlayerTo } from '../fixtures/game-controls.mjs';
import { clickGameAction, openInventory } from '../fixtures/game-panels.mjs';

const origin = 'http://127.0.0.1:3159';
const startHost = path => {
    const env = { ...process.env, PORT: '3159', CLIENT_ORIGIN: origin, WORLD_SAVE_PATH: path };
    delete env.COOP_HOST;
    delete env.COOP_NETWORK;
    const host = spawn(process.execPath, ['apps/server/dist/main.js'], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stopped = new Promise(resolve => host.once('exit', resolve));
    let output = '';
    for (const stream of [host.stdout, host.stderr])
        stream.on('data', chunk => {
            output += chunk.toString();
        });
    return {
        output: () => output,
        stop: async signal => {
            if (host.exitCode === null && host.signalCode === null) host.kill(signal);
            await stopped;
        },
    };
};

test('drinking workshop water from inventory clears the thirst warning and survives a host restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-water-smoke-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workshopWater.item.position, 0, {
        thirstMs: 5 * 3_600_000,
        hungerMs: 0,
        fatigueMs: 0,
    });
    store.close();
    let host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        const thirst = page.locator('#thirst-status');
        await expect(thirst).toHaveText(/^Жажда: 6[0-9]%$/);
        await expect(thirst).toBeVisible();
        const pickUp = page.getByRole('button', { name: 'Взять: Бутылка воды', exact: true });
        await expect(pickUp).toBeEnabled();
        await pickUp.click();
        await openInventory(page);
        const water = page.getByRole('button', { name: /^Переместить: Бутылка воды/ });
        await expect(water).toBeVisible();
        await water.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Пить', exact: true }).click();
        const empty = page.getByRole('button', { name: /^Переместить: Пустая бутылка/ });
        await expect(empty).toBeVisible();
        await expect(thirst).toBeHidden();

        // Acknowledging the drink implies a durable write, even before the periodic checkpoint.
        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await openInventory(page);
        await expect(empty).toBeVisible();
        await expect(thirst).toBeHidden();
        await empty.press('Shift+F10');
        await expect(page.getByRole('menuitem', { name: 'Пить', exact: true })).toBeDisabled();
        const refill = page.getByRole('menuitem', { name: 'Наполнить из крана', exact: true });
        await refill.click();
        await expect(water).toBeVisible();

        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await openInventory(page);
        await expect(water).toBeVisible();
        await water.press('Shift+F10');
        await expect(refill).toBeDisabled();
        await page.getByRole('menuitem', { name: 'Пить', exact: true }).click();
        await expect(empty).toBeVisible();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('stored drinking water remains usable after shutoff and the empty bottle explains the refusal after restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-water-shutoff-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workshopWater.item.position, workshopTap.supplyDurationMs);
    store.close();
    let host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await page.getByRole('button', { name: 'Взять: Бутылка воды', exact: true }).click();
        await openInventory(page);
        await page.getByRole('button', { name: /^Переместить: Бутылка воды/ }).press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Пить', exact: true }).click();
        const empty = page.getByRole('button', { name: /^Переместить: Пустая бутылка/ });
        await expect(empty).toBeVisible();
        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await openInventory(page);
        await empty.press('Shift+F10');
        const refill = page.getByRole('menuitem', { name: 'Наполнить из крана' });
        await expect(refill).toBeDisabled();
        await expect(refill).toHaveAccessibleDescription('Водопровод отключён.');
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('the barrel spends one rain serving with the bottle and rejects drinking after a hard restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-rain-smoke-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workshopWater.item.position, weatherSettings.rainEndsAtWorldMs);
    store.close();
    let host = startHost(path);
    const nearBarrel = async () => {
        await expect(page.locator('canvas')).toHaveAttribute('data-player-visible', 'true');
        await movePlayerTo({ page, position: rainBarrel.position });
        await openInventory(page);
    };

    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await page.getByRole('button', { name: 'Взять: Бутылка воды', exact: true }).click();
        await nearBarrel();
        await page.getByRole('button', { name: /^Переместить: Бутылка воды/ }).press('Shift+F10');
        const drink = page.getByRole('menuitem', { name: 'Пить', exact: true });
        await drink.click();
        await page.getByRole('button', { name: /^Переместить: Пустая бутылка/ }).press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Набрать из бочки · 4/4' }).click();
        const rain = page.getByRole('button', { name: /^Переместить: Техническая вода/ });
        await expect(rain).toBeVisible();

        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await nearBarrel();
        await rain.press('Shift+F10');
        await expect(page.getByRole('menuitem', { name: 'Набрать из бочки · 3/4' })).toBeDisabled();
        await expect(drink).toBeDisabled();
        await expect(drink).toHaveAccessibleDescription(
            'Воду нужно вскипятить или обработать таблеткой.',
        );
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('a water tablet stays on cancellation and treats one rain bottle across a hard restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-tablet-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    const workshop = chunkLootForKey('-1,0').map(item => {
        if (item.kind !== 'waterBottle') return initialChunkLootLocation(item);

        return {
            type: 'container',
            playerId: store.initialWorld.playerId,
            cell: { column: 0, row: 0 },
            item: {
                kind: item.kind,
                itemId: item.itemId,
                servings: 1,
                isRainwater: true,
                revision: 1,
            },
        };
    });
    store.saveItemLocations([...store.initialItemLocations, ...workshop]);
    store.savePosition({ xMeters: workshopCrate.position.xMeters - 0.8, yMeters: 0 });
    store.close();
    let host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await openInventory(page);
        const rain = page.getByRole('button', { name: /^Переместить: Техническая вода/ });
        const prepare = page.getByRole('menuitem', { name: 'Подготовить воду' });
        const confirm = page.getByRole('menuitem', { name: 'Потратить одну таблетку' });
        const tablet = page.getByRole('button', { name: /^Переместить: Таблетка для воды/ });
        const take = page.getByRole('button', { name: 'Взять: Таблетка для воды', exact: true });
        await rain.press('Shift+F10');
        await expect(prepare).toBeDisabled();
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: /^Переместить: Лом/ }).press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Взять в руки' }).click();
        await take.click();
        await expect(tablet).toBeVisible();

        await rain.press('Shift+F10');
        await prepare.click();
        await expect(confirm).toBeVisible();
        await page.getByRole('menuitem', { name: 'Отмена' }).click();
        await expect(tablet).toBeVisible();
        await rain.press('Shift+F10');
        await prepare.click();
        await confirm.click();
        const clean = page.getByRole('button', { name: /^Переместить: Бутылка воды/ });
        await expect(clean).toBeVisible();
        await expect(tablet).toHaveCount(0);

        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await openInventory(page);
        await clean.press('Shift+F10');
        await expect(tablet).toHaveCount(0);
        await expect(take).toHaveCount(0);
        await page.getByRole('menuitem', { name: 'Пить', exact: true }).click();
        await expect(
            page.getByRole('button', { name: /^Переместить: Пустая бутылка/ }),
        ).toBeVisible();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('one ready ration reduces hunger independently of thirst and stays consumed after reconnect', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-ration-smoke-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(rationLoot.item.position, 0, {
        thirstMs: 5 * 3_600_000,
        hungerMs: 8 * 3_600_000,
        fatigueMs: 0,
    });
    store.close();
    const host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        const hunger = page.locator('#hunger-status');
        const thirst = page.locator('#thirst-status');
        await expect(hunger).toBeVisible();
        await expect(thirst).toBeVisible();
        const pickUp = page.getByRole('button', { name: 'Взять: Готовый паёк', exact: true });
        await expect(pickUp).toBeEnabled();
        await pickUp.click();
        await openInventory(page);
        const ration = page.getByRole('button', { name: /^Переместить: Готовый паёк/ });
        await expect(ration).toBeVisible();
        const itemCount = page.locator('#inventory');
        await expect(itemCount).toHaveText('Контейнер: предметов 5');
        await ration.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Съесть', exact: true }).click();
        await expect(itemCount).toHaveText('Контейнер: предметов 4');
        await expect(ration).toHaveCount(0);
        await expect(hunger).toBeHidden();
        await expect(thirst).toBeVisible();
        await page.reload();
        await expect(thirst).toBeVisible();
        await openInventory(page);
        await expect(itemCount).toHaveText('Контейнер: предметов 4');
        await expect(pickUp).toHaveCount(0);
        await expect(hunger).toBeHidden();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

for (const { supply, pickUpName, selector, action, affected, other } of [
    {
        supply: workshopWater,
        pickUpName: 'Бутылка воды',
        selector: /^Переместить: Бутылка воды/,
        action: 'Пить',
        affected: 'thirst',
        other: 'hunger',
    },
    {
        supply: rationLoot,
        pickUpName: 'Готовый паёк',
        selector: /^Переместить: Готовый паёк/,
        action: 'Съесть',
        affected: 'hunger',
        other: 'thirst',
    },
]) {
    test(`${action} removes only its own stamina penalty`, async ({ page }) => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-stamina-smoke-'));
        const path = join(directory, 'world.sqlite');
        const store = new SoloWorldStore(path);
        store.savePosition(supply.item.position, 0, {
            thirstMs: thirstSettings.maximumMs,
            hungerMs: hungerSettings.maximumMs,
            fatigueMs: 0,
        });
        store.close();
        const host = startHost(path);
        try {
            await expect.poll(host.output).toContain('Local world ready');
            await page.goto(origin);
            const hints = {
                thirst: 'Спринт быстрее тратит выносливость',
                hunger: 'Выносливость восстанавливается медленнее',
            };
            const affectedLabel = page.locator(`#${affected}-status`);
            const otherLabel = page.locator(`#${other}-status`);
            await expect(affectedLabel).toContainText(hints[affected]);
            await expect(otherLabel).toContainText(hints[other]);
            await page.getByRole('button', { name: `Взять: ${pickUpName}`, exact: true }).click();
            await openInventory(page);
            const item = page.getByRole('button', { name: selector });
            await expect(item).toBeVisible();
            await item.press('Shift+F10');
            await page.getByRole('menuitem', { name: action, exact: true }).click();
            await expect(affectedLabel).not.toContainText(hints[affected]);
            await expect(affectedLabel).toBeVisible();
            await expect(otherLabel).toContainText(hints[other]);
        } finally {
            await host.stop('SIGTERM');
            rmSync(directory, { recursive: true, force: true });
        }
    });
}

test('high awake fatigue limits stamina after reconnect and host restart', async ({ page }) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-fatigue-smoke-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(store.initialWorld.position, 0, {
        thirstMs: 0,
        hungerMs: 0,
        fatigueMs: 18 * 3_600_000,
    });
    store.close();
    let host = startHost(path);
    const fatigue = page.locator('#fatigue-status');
    const meter = page.locator('#stamina');
    const checkCap = async () => {
        await expect(fatigue).toHaveText(/^Усталость: 7[5-9]% · Максимум выносливости 65%$/);
        await expect(fatigue).toBeVisible();
        await expect(meter).toHaveJSProperty('value', fatigueSettings.maximumStamina);
    };
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await checkCap();
        await page.reload();
        await checkCap();
        await host.stop('SIGTERM');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await checkCap();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

const startBenchRest = async page => {
    await page.goto(origin);
    await expect(page.locator('#fatigue-status')).toContainText('Максимум выносливости 65%');
    await expect(page.locator('canvas')).toHaveAttribute('data-player-visible', 'true');
    await page.locator('#game').press('e');
    const menu = page.locator('#world-context');
    await expect(menu).toContainText('Скамья у мастерской');
    await menu.getByRole('button', { name: 'Передохнуть', exact: true }).click();
    await expect(page.getByRole('progressbar', { name: 'Передышка' })).toBeVisible();
};

test('bench rest runs on the game clock, lowers fatigue and survives immediate host restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-bench-smoke-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workshopBench.position, 0, {
        fatigueMs: 18 * 3_600_000,
        hungerMs: 0,
        thirstMs: 0,
    });
    store.close();
    let host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await startBenchRest(page);
        const meter = page.getByRole('progressbar', { name: 'Передышка' });
        await expect(meter).toHaveJSProperty('max', restSettings.durationWorldMs);
        await expect.poll(() => meter.evaluate(progress => progress.value)).toBeGreaterThan(0);
        const status = page.locator('#rest-status');
        const fatigue = page.locator('#fatigue-status');
        await expect(status).toHaveText('Передышка завершена.', { timeout: 12000 });
        await expect(fatigue).toHaveText(/^Усталость: 58%$/);
        await expect(meter).toBeHidden();
        await expect
            .poll(() => page.locator('#stamina').evaluate(progress => progress.value))
            .toBeGreaterThan(fatigueSettings.maximumStamina);

        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(fatigue).toHaveText(/^Усталость: 58%$/);
        await expect(status).toBeHidden();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('bench rest reports movement and control loss without reducing fatigue', async ({ page }) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-bench-cancel-smoke-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workshopBench.position, 0, {
        fatigueMs: 18 * 3_600_000,
        hungerMs: 0,
        thirstMs: 0,
    });
    store.close();
    const host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await startBenchRest(page);
        await page.evaluate(() => globalThis.dispatchEvent(new Event('blur')));
        const status = page.locator('#rest-status');
        await expect(status).toHaveText('Передышка прервана из-за потери управления.');
        const fatigue = page.locator('#fatigue-status');
        await expect(fatigue).toContainText('Максимум выносливости 65%');

        await startBenchRest(page);
        try {
            await page.keyboard.down('d');
            await expect(status).toHaveText('Передышка прервана из-за движения.');
        } finally {
            await page.keyboard.up('d');
        }
        await expect(fatigue).toContainText('Максимум выносливости 65%');
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('the player wets in the rain and dries under the canopy across reconnect and restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-wetness-smoke-'));
    const path = join(directory, 'world.sqlite');
    const outside = {
        xMeters: workshopCanopy.maxXMeters + 0.75,
        yMeters: workshopBench.position.yMeters,
    };
    const store = new SoloWorldStore(path);
    store.savePosition(outside, weatherSettings.rainStartsAtWorldMs, {
        thirstMs: 0,
        hungerMs: 0,
        fatigueMs: 0,
        coldMs: 0,
        wetnessMs: wetnessSettings.maximumMs / 2,
    });
    store.close();
    let host = startHost(path);
    const wetness = page.locator('#wetness-status');
    const percentage = () =>
        wetness.evaluate(element => {
            if (element.hidden) return 0;

            return Number(element.textContent?.match(/[0-9]+/)?.[0]);
        });
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        const canvas = page.locator('canvas');
        await expect(canvas).toHaveAttribute('data-player-visible', 'true');
        await expect.poll(percentage).toBeGreaterThan(51);
        await movePlayerTo({ page, position: workshopBench.position });
        await expect(canvas).toHaveAttribute('data-target-visible', 'false');
        const enteredWetness = await percentage();
        await expect.poll(percentage).toBeLessThan(enteredWetness - 2);
        await expect(wetness).toBeVisible();

        await page.reload();
        await expect(wetness).toBeVisible();
        await expect.poll(percentage).toBeLessThan(enteredWetness);
        await host.stop('SIGTERM');

        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(wetness).toBeVisible();
        await expect.poll(percentage).toBeLessThan(enteredWetness);
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('cold slows confirmed walking and daylight removes the penalty while the cold warning remains', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-cold-smoke-'));
    const path = join(directory, 'world.sqlite');
    const position = { xMeters: 0, yMeters: -10 };
    const store = new SoloWorldStore(path);
    store.savePosition(position, 0, {
        thirstMs: 0,
        hungerMs: 0,
        fatigueMs: 0,
        wetnessMs: 0,
        coldMs: coldSettings.walkPenaltyAtMs + 8 * 60_000,
    });
    store.close();
    const host = startHost(path);
    const cold = page.locator('#cold-status');
    const connection = page.getByRole('status');
    const canvas = page.locator('canvas');
    const readMotion = () =>
        connection.evaluate(element => ({
            tick: Number(element.dataset.tick),
            x: Number(element.dataset.xMeters),
        }));
    const walk = async (key, multiplier) => {
        await page.locator('#game').focus();
        const idle = await readMotion();
        await page.keyboard.down(key);
        try {
            await expect
                .poll(async () => Math.abs((await readMotion()).x - idle.x))
                .toBeGreaterThan(0);
            const start = await readMotion();
            await expect
                .poll(async () => (await readMotion()).tick)
                .toBeGreaterThanOrEqual(start.tick + 4);
            const end = await readMotion();
            const speed =
                (Math.abs(end.x - start.x) * movementSettings.ticksPerSecond) /
                (end.tick - start.tick);
            expect(speed).toBeCloseTo(movementSettings.walkSpeedMetersPerSecond * multiplier, 2);
            await expect
                .poll(async () => {
                    const renderedX =
                        (Number(await canvas.getAttribute('data-player-x')) - 480) / 24;
                    return Math.abs(renderedX - (await readMotion()).x);
                })
                .toBeLessThan(0.5);
        } finally {
            await page.keyboard.up(key);
        }
    };

    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(canvas).toHaveAttribute('data-player-visible', 'true');
        await expect(cold).toContainText('Ходьба медленнее');
        await walk('a', coldSettings.walkSpeedMultiplier);
        await expect(cold).toHaveText(/^Холод: \d+%$/, { timeout: 15000 });
        await walk('d', 1);
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

for (const spoiled of [false, true]) {
    test(`an apple can only be ${spoiled ? 'discarded after expiry' : 'eaten while fresh'} and stays gone on restart`, async ({
        page,
    }) => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-apple-'));
        const path = join(directory, 'world.sqlite');
        const store = new SoloWorldStore(path);
        store.savePosition(groceryApple.position, 0, {
            thirstMs: 0,
            hungerMs: 4 * 3_600_000,
            fatigueMs: 0,
        });
        store.close();
        let host = startHost(path);
        const load = async () => {
            await expect.poll(host.output).toContain('Local world ready');
            await page.goto(origin);
            await expect(page.locator('canvas')).toHaveAttribute('data-player-visible', 'true');
        };
        try {
            await load();
            const take = page.getByRole('button', { name: 'Взять: Яблоко', exact: true });
            await take.click();
            await openInventory(page);
            const apple = page.getByRole('button', { name: /^Переместить: Яблоко/ });
            await apple.focus();
            await expect(page.locator('#item-details')).toContainText('Свежее');
            if (spoiled) {
                await host.stop('SIGKILL');
                const saved = new SoloWorldStore(path);
                saved.savePosition(
                    groceryApple.position,
                    saved.initialWorldTimeMs + hungerSettings.appleShelfLifeMs,
                );
                saved.close();
                host = startHost(path);
                await load();
                await openInventory(page);
                await apple.focus();
                await expect(page.locator('#item-details')).toContainText('Испорчено');
            }
            await apple.press('Shift+F10');
            const eat = page.getByRole('menuitem', { name: 'Съесть', exact: true });
            const discard = page.getByRole('menuitem', { name: 'Выбросить', exact: true });
            if (spoiled) {
                await expect(eat).toBeDisabled();
                await discard.click();
            } else {
                await expect(discard).toHaveCount(0);
                await eat.click();
            }
            await expect(apple).toHaveCount(0);
            await host.stop('SIGKILL');
            host = startHost(path);
            await load();
            await openInventory(page);
            await expect(page.locator('#inventory')).toHaveText('Контейнер: предметов 4');
            await expect(apple).toHaveCount(0);
            await expect(take).toHaveCount(0);
            await expect(page.locator('#hunger-status')).toBeVisible({ visible: spoiled });
        } finally {
            await host.stop('SIGTERM');
            rmSync(directory, { recursive: true, force: true });
        }
    });
}

test('workshop door refuses an occupied threshold and blocks a walk and sight until reopened after restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-door-'));
    const path = join(directory, 'world.sqlite');
    const door = workshopDoor.position;
    const outside = { ...door, yMeters: door.yMeters - 1.25 };
    const inside = { ...door, yMeters: door.yMeters + 1 };
    const store = new SoloWorldStore(path);
    store.savePosition(door);
    store.close();
    let host = startHost(path);
    const canvas = page.locator('canvas');
    const load = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(canvas).toHaveAttribute('data-player-visible', 'true');
    };
    const menu = async () => {
        await aimWorld({ page, position: door });
        await page.locator('#game').press('e');
    };
    const close = page.getByRole('button', { name: 'Закрыть дверь', exact: true });
    const wall = /workshop-door/;
    const water = page.getByRole('button', { name: 'Взять: Бутылка воды', exact: true });
    try {
        await load();
        await menu();
        await expect(close).toBeDisabled();
        await expect(page.locator('#world-context')).toContainText('Проём занят');
        await page.keyboard.press('Escape');
        await movePlayerTo({ page, position: outside });
        await expect(water).toBeVisible();
        await menu();
        await close.click();
        await expect(canvas).toHaveAttribute('data-obstacles', wall);
        await expect(water).toHaveCount(0);
        await host.stop('SIGKILL');
        host = startHost(path);
        await load();
        await expect(canvas).toHaveAttribute('data-obstacles', wall);
        await clickWorld({ page, position: inside });
        const y = async () => Number(await page.getByRole('status').getAttribute('data-y-meters'));
        await expect.poll(y).toBeCloseTo(-4.55, 2);
        await menu();
        await page.getByRole('button', { name: 'Открыть дверь', exact: true }).click();
        await expect(canvas).not.toHaveAttribute('data-obstacles', wall);
        await movePlayerTo({ page, position: inside });
        await expect(water).toBeEnabled();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('workshop glass shows the crate, walking stops at the sill and an explicit climb persists in both directions', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-window-'));
    const path = join(directory, 'world.sqlite');
    const center = workshopWindow.position;
    const outside = { ...center, yMeters: 6.25 };
    const inside = { ...center, yMeters: 4.25 };
    const store = new SoloWorldStore(path);
    store.savePosition(outside);
    store.close();
    let host = startHost(path);
    const canvas = page.locator('canvas');
    const load = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(canvas).toHaveAttribute('data-player-visible', 'true');
    };
    const menu = async () => {
        await aimWorld({ page, position: center });
        await page.locator('#game').press('e');
    };
    const y = async () => Number(await page.getByRole('status').getAttribute('data-y-meters'));
    const button = name => page.getByRole('button', { name, exact: true });
    try {
        await load();
        await expect(page.getByRole('region', { name: workshopCrate.name })).toBeVisible();
        await menu();
        await expect(button('Перелезть внутрь')).toHaveCount(0);
        await button('Открыть окно').click();
        await expect(canvas).toHaveAttribute('data-obstacles', /passesShots/);
        await clickWorld({ page, position: inside });
        await expect.poll(y).toBeCloseTo(5.8, 2);
        await menu();
        await button('Закрыть штору').click();
        await expect(page.getByRole('region', { name: workshopCrate.name })).toBeHidden();
        await expect(canvas).toHaveAttribute('data-obstacles', /passesShots/);
        await menu();
        await button('Перелезть внутрь').click();
        await expect.poll(y).toBeCloseTo(inside.yMeters, 2);
        await host.stop('SIGKILL');
        host = startHost(path);
        await load();
        await expect.poll(y).toBeCloseTo(inside.yMeters, 2);
        await menu();
        await expect(button('Закрыть окно')).toBeEnabled();
        await expect(button('Открыть штору')).toBeEnabled();
        await button('Перелезть наружу').click();
        await expect.poll(y).toBeCloseTo(outside.yMeters, 2);
        await menu();
        await button('Открыть штору').click();
        await expect(page.getByRole('region', { name: workshopCrate.name })).toBeVisible();
        await menu();
        await button('Закрыть окно').click();
        await expect(canvas).not.toHaveAttribute('data-obstacles', /passesShots/);
        await clickWorld({ page, position: inside });
        await expect.poll(y).toBeCloseTo(5.8, 2);
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('a pursuing zombie breaks a closed workshop door and the passage stays open after a crash', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-breach-'));
    const path = join(directory, 'world.sqlite');
    const door = workshopDoor.position;
    const store = new SoloWorldStore(path);
    const zombieId = 'slow:-1,0:0,0';
    store.saveCombat(
        store.initialCombat,
        undefined,
        { ...door, yMeters: -2.75 },
        undefined,
        undefined,
        new Map([[zombieId, { ...door, yMeters: -8.65 }]]),
    );
    store.close();
    let host = startHost(path);
    const canvas = page.locator('canvas');
    const load = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(canvas).toHaveAttribute('data-player-visible', 'true');
    };
    const menu = async () => {
        await aimWorld({ page, position: door });
        await page.locator('#game').press('e');
    };
    const wall = /workshop-door/;
    const label = page.locator('#world-context-target');
    try {
        await load();
        await menu();
        await page.getByRole('button', { name: 'Закрыть дверь', exact: true }).click();
        await expect(canvas).toHaveAttribute('data-obstacles', wall);
        await menu();
        await expect(label).toHaveText(/Прочность [1-3]\/4/, { timeout: 10000 });
        await expect(canvas).not.toHaveAttribute('data-obstacles', wall, { timeout: 10000 });
        await expect
            .poll(() =>
                canvas.evaluate(
                    (element, id) =>
                        JSON.parse(element.dataset.zombies).find(zombie => zombie.zombieId === id)
                            ?.position.yMeters,
                    zombieId,
                ),
            )
            .toBeGreaterThan(door.yMeters);
        await host.stop('SIGKILL');
        host = startHost(path);
        await load();
        await menu();
        await expect(label).toHaveText('Дверь разрушена');
        await expect(
            page.getByRole('button', { name: 'Закрыть дверь', exact: true }),
        ).toBeDisabled();
        await page.keyboard.press('Escape');
        await movePlayerTo({ page, position: { ...door, yMeters: -5 } });
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('the inside barricade survives restart and removal spends the only kit', async ({ page }) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-barricade-'));
    const path = join(directory, 'world.sqlite');
    const door = workshopDoor.position;
    const store = new SoloWorldStore(path);
    store.savePosition({ ...door, yMeters: -3 });
    store.close();
    let host = startHost(path);
    const menu = async () => {
        await aimWorld({ page, position: door });
        await page.locator('#game').press('e');
    };
    const load = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(page.locator('canvas')).toHaveAttribute('data-player-visible', 'true');
    };
    const button = name => page.getByRole('button', { name });
    try {
        await load();
        await menu();
        await button('Закрыть дверь').click();
        await expect(page.locator('canvas')).toHaveAttribute('data-obstacles', /workshop-door/);
        await menu();
        await button(/Установить баррикаду/).click();
        await expect(page.locator('#world-context')).toBeHidden();
        await menu();
        await expect(button('Открыть дверь')).toBeDisabled();
        await host.stop('SIGKILL');
        host = startHost(path);
        await load();
        await menu();
        await expect(page.locator('#world-context')).toContainText('Баррикада 6/6');
        await button(/Снять баррикаду/).click();
        await expect(page.locator('#world-context')).toBeHidden();
        await menu();
        await expect(button(/Установить баррикаду/)).toHaveCount(0);
        await button('Открыть дверь').click();
        await expect(page.locator('canvas')).not.toHaveAttribute('data-obstacles', /workshop-door/);
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('sleep in the workshop restarts from confirmed fatigue and commits only after completion', async ({
    page,
}) => {
    test.setTimeout(60000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-sleep-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(sleepingBag.position, 0, {
        fatigueMs: 18 * 3600000,
        thirstMs: 0,
        hungerMs: 0,
    });
    store.close();
    const host = startHost(path);
    const start = async () => {
        await page.goto(origin);
        await expect(page.locator('#fatigue-status')).toContainText('Максимум выносливости');
        await aimWorld({ page, position: sleepingBag.position });
        await page.locator('#game').press('e');
        await page.getByRole('button', { name: 'Спать', exact: true }).click();
        await expect(page.getByRole('progressbar', { name: 'Сон' })).toHaveJSProperty(
            'max',
            restSettings.sleepDurationWorldMs,
        );
    };
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await start();
        await page.goto('about:blank');
        await start();
        await expect(page.locator('#rest-status')).toHaveText('Вы выспались.', { timeout: 35000 });
        await host.stop('SIGKILL');
        const restored = new SoloWorldStore(path);
        expect(restored.initialNeeds.fatigueMs).toBeLessThan(restSettings.restedFatigueMs);
        expect(restored.initialNeeds.thirstMs).toBeGreaterThanOrEqual(
            restSettings.sleepDurationWorldMs / thirstSettings.growthDivisor,
        );
        restored.close();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('workbench repair can be cancelled, then restores one broken club across a hard restart', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-repair-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workbench.position);
    store.saveItemLocations(
        store.initialItemLocations.map(location =>
            location.type === 'container' && location.item.kind === 'club'
                ? { ...location, item: { ...location.item, durability: 0 } }
                : location,
        ),
    );
    store.close();
    let host = startHost(path);
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        const take = page.getByRole('button', { name: 'Взять: Ремкомплект', exact: true });
        await expect(take).toHaveAttribute('data-item-id', workbench.kit.itemId);
        await take.click();
        await openInventory(page);
        const kit = page.getByRole('button', { name: /^Переместить: Ремкомплект/ });
        const club = page.locator('#inventory-items button[data-item-id$=":club"]').first();
        const details = page.locator('#item-details');
        const cancel = page.locator('#cancel-repair');
        const start = async () => {
            await club.press('Shift+F10');
            await page.getByRole('menuitem', { name: 'Починить у верстака' }).click();
            await page.getByRole('menuitem', { name: 'Потратить ремкомплект и починить' }).click();
        };
        await expect(kit).toBeVisible();
        await club.focus();
        await expect(details).toContainText('Сломана');
        await start();
        await cancel.click();
        await expect(cancel).toBeHidden();
        await expect(kit).toBeVisible();
        await club.focus();
        await expect(page.locator('#panel-skills')).toContainText('Обслуживание · ур. 0 · опыт 0');
        await expect(details).toContainText('Прочность 0/12');
        await start();
        await expect(kit).toHaveCount(0);

        await host.stop('SIGKILL');
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await openInventory(page);
        await club.focus();
        await expect(details).toContainText('Прочность 4/12');
        await expect(page.locator('#panel-skills')).toContainText('Обслуживание · ур. 1 · опыт 1');
        await expect(kit).toHaveCount(0);
        await expect(take).toHaveAttribute('data-item-id', workbench.spare.itemId);
        await take.click();
        await expect(kit).toBeVisible();
        await start();
        await expect(kit).toHaveCount(0);
        await club.focus();
        await expect(details).toContainText('Прочность 12/12');
        await expect(page.locator('#panel-skills')).toContainText('Обслуживание · ур. 1 · опыт 2');
        await expect(take).toHaveCount(0);
        await club.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Взять в руки' }).click();
        const canvas = page.locator('canvas');
        await expect(canvas).toHaveAttribute('data-weapon', 'club');
        await clickGameAction(page, page.locator('#melee-attack'));
        await expect
            .poll(async () => Number(await canvas.getAttribute('data-weapon-attack-tick')))
            .toBeGreaterThan(0);
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('kitchen fridge keeps a returned apple fresh through a restart and an unloaded day', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-fridge-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(fridge.position);
    store.close();
    let host = startHost(path);
    const open = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
    };
    const kitchen = page.getByRole('region', { name: fridge.name });
    const take = kitchen.getByRole('button', { name: 'Взять: Яблоко' });
    const apple = page.getByRole('button', { name: /^Переместить: Яблоко/ });
    try {
        await open();
        await expect(kitchen).toContainText('Охлаждение');
        await take.click();
        await openInventory(page);
        await apple.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Положить в холодильник' }).click();
        await expect(take).toBeVisible();
        await host.stop('SIGKILL');
        const away = new SoloWorldStore(path);
        away.savePosition({ xMeters: 128, yMeters: -128 }, away.initialWorldTimeMs + 24 * 3600000);
        away.close();
        host = startHost(path);
        await open();
        await expect(kitchen).toHaveCount(0);
        await host.stop('SIGTERM');
        const back = new SoloWorldStore(path);
        back.savePosition(fridge.position, back.initialWorldTimeMs);
        back.close();
        host = startHost(path);
        await open();
        await expect(kitchen).toContainText('Яблоко · свежее');
        await take.click();
        await openInventory(page);
        await apple.focus();
        await expect(page.locator('#item-details')).toContainText('Свежее');
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('power cutoff is visible and durable before a fridge apple spoils at ambient speed', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-power-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    store.saveItemLocations([
        ...store.initialItemLocations,
        ...chunkLootForKey('-1,1').map(initialChunkLootLocation),
    ]);
    const cutoff = store.powerCutoffMs;
    store.savePosition(fridge.position, cutoff - 4 * 60000);
    store.close();
    let host = startHost(path);
    const kitchen = page.getByRole('region', { name: fridge.name });
    try {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(kitchen).toContainText('Охлаждение');
        await expect(kitchen).toContainText('Нет питания', { timeout: 10000 });
        await expect(kitchen).toContainText('Яблоко · свежее');
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        expect(saved.powerCutoffMs).toBe(cutoff);
        expect(saved.initialWorldTimeMs).toBeGreaterThanOrEqual(cutoff);
        saved.savePosition(fridge.position, cutoff + 3 * 3600000);
        saved.close();
        host = startHost(path);
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(kitchen).toContainText('Нет питания');
        await expect(kitchen).toContainText('Яблоко · испорчено');
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('cooking after power loss cancels safely and commits the meal, empty bottle and fuel together', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-meal-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    const playerId = store.initialWorld.playerId;
    const time = store.powerCutoffMs + 60000;
    const items = store.initialItemLocations.map(location =>
        location.item.kind === 'axe' && location.type === 'container'
            ? { type: 'hands', item: location.item, playerId }
            : location,
    );
    const supplies = [...chunkLootForKey('-1,0'), ...chunkLootForKey('1,1')].map(item => {
        if (item.itemId === groceryApple.itemId)
            return {
                type: 'container',
                playerId,
                cell: { column: 0, row: 0 },
                item: { kind: 'apple', itemId: item.itemId, harvestedAtWorldMs: time },
            };
        if (item.itemId === workshopWater.item.itemId)
            return {
                type: 'container',
                playerId,
                cell: { column: 1, row: 0 },
                item: { kind: 'waterBottle', itemId: item.itemId, servings: 1 },
            };

        return initialChunkLootLocation(item);
    });
    // Within reach of the burner but outside the western zombie's six-metre sight radius.
    const cookPosition = { ...burner.position, xMeters: burner.position.xMeters + 1 };
    store.savePosition(cookPosition, time, { ...store.initialNeeds, hungerMs: 7 * 3600000 });
    store.saveItemLocations([...items, ...supplies]);
    store.close();
    let host = startHost(path);
    const open = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await openInventory(page);
    };
    try {
        await open();
        const apple = page.getByRole('button', { name: /^Переместить: Яблоко/ });
        const meal = page.getByRole('button', { name: /^Переместить: Яблочная похлёбка/ });
        const cook = async () => {
            await apple.press('Shift+F10');
            await page.getByRole('menuitem', { name: 'Сварить яблочную похлёбку' }).click();
            await page
                .getByRole('menuitem', { name: 'Потратить яблоко, воду и заряд горелки' })
                .click();
        };
        await cook();
        await page.locator('#cancel-cooking').click();
        await expect(page.locator('#cancel-cooking')).toBeHidden();
        await expect(apple).toBeVisible();
        await expect(
            page.getByRole('button', { name: /^Переместить: Бутылка воды/ }),
        ).toBeVisible();
        await cook();
        await expect(meal).toBeVisible();
        await host.stop('SIGKILL');
        const restored = new SoloWorldStore(path);
        expect(restored.initialCombat.health).toBe(100);
        expect(restored.initialWorkshop.burnerFuel).toBe(0);
        restored.close();
        host = startHost(path);
        await open();
        await expect(
            page.getByRole('button', { name: /^Переместить: Пустая бутылка/ }),
        ).toBeVisible();
        await expect(apple).toHaveCount(0);
        await meal.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Съесть', exact: true }).click();
        await expect(meal).toHaveCount(0);
        await expect(page.locator('#hunger-status')).toBeHidden();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('garden planting and rain watering each survive hard restarts without replacing supplies', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-garden-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    const playerId = store.initialWorld.playerId;
    const items = store.initialItemLocations.map(location =>
        location.item.kind === 'axe' && location.type === 'container'
            ? { type: 'hands', item: location.item, playerId }
            : location,
    );
    const supplies = chunkLootForKey('-1,0').map(item => {
        if (item.itemId === workshopWater.item.itemId)
            return {
                type: 'container',
                playerId,
                cell: { column: 1, row: 0 },
                item: {
                    kind: 'waterBottle',
                    itemId: item.itemId,
                    servings: 1,
                    isRainwater: true,
                    revision: 2,
                },
            };

        return initialChunkLootLocation(item);
    });
    store.saveItemLocations([...items, ...supplies]);
    store.savePosition(garden.position);
    store.close();
    let host = startHost(path);
    const open = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await openInventory(page);
    };
    try {
        await open();
        const take = page.getByRole('button', { name: 'Взять: Семена томата' });
        const seeds = page.getByRole('button', { name: /^Переместить: Семена томата/ });
        const rain = page.getByRole('button', { name: /^Переместить: Техническая вода/ });
        const status = page.locator('#garden-status');
        await take.click();
        await seeds.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Посадить томат' }).click();
        await expect(status).toContainText('нужна вода из бочки или родника');
        await host.stop('SIGKILL');
        host = startHost(path);
        await open();
        await expect(status).toContainText('нужна вода из бочки или родника');
        await expect(seeds).toHaveCount(0);
        await rain.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Полить грядку' }).click();
        await expect(status).toContainText('почва влажная');
        await host.stop('SIGKILL');
        host = startHost(path);
        await open();
        await expect(status).toContainText('почва влажная');
        await expect(take).toHaveCount(0);
        await expect(rain).toHaveCount(0);
        await expect(
            page.getByRole('button', { name: /^Переместить: Пустая бутылка/ }),
        ).toBeVisible();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});

test('a dry garden resumes after watering, grows away from the player and gives one tomato across restarts', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-harvest-'));
    const path = join(directory, 'world.sqlite');
    const store = new SoloWorldStore(path);
    const playerId = store.initialWorld.playerId;
    const items = store.initialItemLocations.map(location =>
        location.item.kind === 'axe' && location.type === 'container'
            ? { type: 'hands', item: location.item, playerId }
            : location,
    );
    const supplies = [...chunkLootForKey('-1,0'), ...chunkLootForKey('-1,1')].map(item => {
        if (item.kind === 'seeds')
            return {
                type: 'planted',
                item: { kind: 'seeds', itemId: item.itemId },
                plantedAtWorldMs: 0,
                wateredAtWorldMs: 0,
            };
        if (item.itemId === workshopWater.item.itemId)
            return {
                type: 'container',
                playerId,
                cell: { column: 1, row: 0 },
                item: {
                    kind: 'waterBottle',
                    itemId: item.itemId,
                    servings: 1,
                    isRainwater: true,
                    revision: 2,
                },
            };
        return initialChunkLootLocation(item);
    });
    store.savePosition(garden.position, 40 * 3_600_000);
    store.saveItemLocations([...items, ...supplies]);
    store.close();
    let host = startHost(path);
    const open = async () => {
        await expect.poll(host.output).toContain('Local world ready');
        await page.goto(origin);
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await openInventory(page);
    };
    try {
        await open();
        const status = page.locator('#garden-status');
        const take = page.getByRole('button', { name: 'Собрать томат' });
        const tomato = page.getByRole('button', { name: /^Переместить: Томат/ });
        await expect(status).toContainText('нужна вода из бочки или родника');
        await page
            .getByRole('button', { name: /^Переместить: Техническая вода/ })
            .press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Полить грядку' }).click();
        await expect(status).toContainText('почва влажная');
        await host.stop('SIGKILL');
        const away = new SoloWorldStore(path);
        const plot = away.initialItemLocations.find(location => location.type === 'planted');
        expect(plot.grownMs).toBe(30 * 3_600_000);
        const readyAt = plot.wateredAtWorldMs + 18 * 3_600_000;
        away.savePosition({ xMeters: 128, yMeters: 0 }, readyAt - 3_600_000);
        away.close();
        host = startHost(path);
        await open();
        await expect(status).toBeHidden();
        await host.stop('SIGTERM');
        const back = new SoloWorldStore(path);
        back.savePosition(garden.position, readyAt);
        back.close();
        host = startHost(path);
        await open();
        await take.click();
        await expect(status).toContainText('полейте куст для нового урожая');
        await expect(tomato).toHaveCount(1);
        await host.stop('SIGKILL');
        host = startHost(path);
        await open();
        await expect(take).toBeHidden();
        await expect(status).toContainText('полейте куст для нового урожая');
        await tomato.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Съесть', exact: true }).click();
        await expect(tomato).toHaveCount(0);
        await host.stop('SIGKILL');
        const after = new SoloWorldStore(path);
        expect(
            after.initialItemLocations.filter(
                location => location.item.itemId === garden.seeds.itemId,
            ),
        ).toMatchObject([{ type: 'consumed', item: { kind: 'tomato' } }]);
        after.close();
    } finally {
        await host.stop('SIGTERM');
        rmSync(directory, { recursive: true, force: true });
    }
});
