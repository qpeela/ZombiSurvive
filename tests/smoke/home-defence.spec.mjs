import { expect, test } from '@playwright/test';

import { zombieStep } from '../fixtures/base-controls.mjs';
import {
    enter,
    gate,
    installGate,
    leave,
    mill,
    playAtBase,
    sawFourBoards,
    toHome,
    toWood,
} from '../fixtures/base-journey.mjs';
import { hour } from '../fixtures/survival-route.mjs';

const sleepInRain = async route => {
    const { host, walk, act, page, canvas } = route;
    await leave(route, mill);
    await toWood(route, mill);
    await sawFourBoards(route, 124);
    await toHome(route, mill);
    await enter(route, mill);
    await walk([-61, 50]);
    await act({ position: mill.bedPosition, name: /Собрать лежанку/, after: 'build-bed' });
    await host.until(136.25);
    await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
    await expect(canvas).toHaveAttribute('data-weather', 'rain');
    await act({ position: mill.bedPosition, name: 'Спать', after: 'sleep' });
    await expect(page.getByRole('progressbar', { name: 'Сон' })).toBeVisible();
    await host.advance({ ticks: 320 });
    await expect(page.locator('#rest-status')).toHaveText('Вы выспались.');
    const { needs } = await host.hold(true);
    expect(needs.fatigueMs).toBe(4 * hour);
    expect(needs.wetnessMs).toBe(0);
};

const defend = async route => {
    const { walk, host, canvas, inspect, page, zombies, fight } = route;
    const id = 'slow:-1,1:0,0';
    await walk([-61, 51]);
    await gate(route, mill, true);
    await walk([-61, 55], [-70, 57], [-70, 59]);
    await host.advance({ ticks: 34 });
    await walk([-70, 57], [-65, 56], [-61, 55]);
    const chaser = (await zombies()).find(row => row.zombieId === id);
    expect(chaser.targetPlayerId).toBeTruthy();
    const distance = Math.hypot(chaser.position.xMeters + 61, chaser.position.yMeters - 55);
    if (distance > 2.5) await host.advance({ ticks: Math.ceil((distance - 2.5) / zombieStep) });
    await walk([-61, 50.7]);
    await gate(route, mill, false);
    await inspect(mill.position);
    await host.advance({ ticks: 70 });
    await expect(page.locator('#world-context-target')).toHaveText(
        /Калитка · закрыта · Прочность [1-3]\/4/,
    );
    await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
    for (let i = 0; i < 18; i++) {
        await host.advance({ ticks: 5 });
        if ((await canvas.getAttribute('data-base-roof')) === 'breached') break;
    }
    await expect(canvas).toHaveAttribute('data-base-roof', 'breached');
    await expect(canvas).toHaveAttribute('data-weather', 'rain');
    const before = await host.hold(true);
    await host.advance({ ticks: 4 });
    await fight({ id, retreat: [-61, 49.5] });
    await walk([-61, 51]);
    const wet = await host.hold(true);
    expect(wet.needs.wetnessMs - before.needs.wetnessMs).toBe(wet.worldTimeMs - before.worldTimeMs);
    await installGate(route, mill);
    await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
    const repaired = await host.hold(true);
    await host.advance({ ticks: 40 });
    expect((await host.hold(true)).needs.wetnessMs).toBe(repaired.needs.wetnessMs - 40 * 6000);
    await host.advance({ ticks: 80 });
    await expect(canvas).toHaveAttribute('data-weather', 'rain');
    expect((await host.hold(true)).needs.wetnessMs).toBe(0);
    await inspect(mill.position);
    await expect(page.locator('#world-context-target')).toHaveText(
        'Калитка · закрыта · Прочность 4/4',
    );
    await page.keyboard.press('Escape');
    await host.until(144);
};

test('sawmill: sleep in rain and restore a breached gate', async ({ page }, testInfo) => {
    // Includes 144 hours of fixed steps and both host launches.
    test.setTimeout(720_000);
    await playAtBase({ page, testInfo, site: mill }, async route => {
        await test.step('Sleep through sixteen minutes of rain', () => sleepInRain(route));
        await test.step('Defend the house and replace the gate', () => defend(route));
    });
});
