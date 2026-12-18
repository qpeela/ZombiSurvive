import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { expect, test } from '@playwright/test';

import { activateStartingZombie, distanceToStartingZombie } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, clickGameAction, openInventory } from '../fixtures/game-panels.mjs';

const origin = 'http://127.0.0.1:3114';
const zombies = page =>
    page.locator('canvas').evaluate(canvas => JSON.parse(canvas.dataset.zombies ?? '[]'));
const hasStarter = async page =>
    (await zombies(page)).some(zombie => zombie.zombieId === 'slow-zombie-1');

test('equip club, kill with three swings, reconnect and meet zombies in a new map area', async ({
    page,
    context,
}) => {
    test.setTimeout(40000);
    const host = spawn(process.execPath, ['tests/fixtures/solo-host.mjs'], {
        env: { ...process.env, PORT: '3114', CLIENT_ORIGIN: origin },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = once(host, 'exit');
    let output = '';
    for (const stream of [host.stdout, host.stderr])
        stream.on('data', chunk => {
            output += chunk.toString();
        });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
        await expect.poll(() => output).toContain('Local world ready');
        await page.goto(origin);
        const status = page.getByRole('status');
        const attack = page.locator('#melee-attack');
        await expect(status).toHaveAttribute('data-status', 'connected');
        await expect(attack).toBeDisabled();
        await clickEquipmentAction(page, 'Экипировать дубинку');
        await expect(page.locator('#weapon-label')).toHaveText('Оружие: дубинка');
        await activateStartingZombie(page);
        // Wait for authoritative reach rather than a guessed wall-clock pursuit delay.
        await expect
            .poll(() => distanceToStartingZombie(page), { timeout: 10000 })
            .toBeLessThanOrEqual(1.8);
        await clickGameAction(page, attack);
        expect(await hasStarter(page)).toBe(true);
        const tick = Number(await status.getAttribute('data-tick'));
        await expect
            .poll(async () => Number(await status.getAttribute('data-tick')))
            .toBeGreaterThanOrEqual(tick + 13);
        await page.keyboard.press('f');
        expect(await hasStarter(page)).toBe(true);
        const secondTick = Number(await status.getAttribute('data-tick'));
        await expect
            .poll(async () => Number(await status.getAttribute('data-tick')))
            .toBeGreaterThanOrEqual(secondTick + 13);
        await clickGameAction(page, attack);
        await expect.poll(() => hasStarter(page)).toBe(false);
        await page.screenshot({ path: '.cache/t019-melee-kill.png', fullPage: true });
        await context.setOffline(true);
        await expect(status).toHaveAttribute('data-status', 'disconnected');
        await expect(attack).toBeDisabled();
        await expect(page.locator('#weapon-label')).toHaveText('Оружие: —');
        await context.setOffline(false);
        await page.getByRole('button', { name: 'Подключиться снова' }).click();
        await expect(page.locator('#weapon-label')).toHaveText('Оружие: дубинка');
        await page.reload();
        await expect(page.locator('#weapon-label')).toHaveText('Оружие: дубинка');
        expect(await hasStarter(page)).toBe(false);
        await expect(page.locator('#weapon-stats')).toContainText('Прочность 9/12');
        await clickEquipmentAction(page, 'Убрать оружие в сетку');
        await openInventory(page);
        await page.locator('#inventory-items button[data-item-id$=":club"]').first().focus();
        await expect(page.locator('#item-details')).toContainText('Прочность 9/12');
        await page.locator('#toggle-inventory').click();
        await expect(page.locator('#inventory-panel')).toBeHidden();
        await page.locator('#game').focus();
        // North corridor crosses into the next 64 m chunk without intersecting authored ruins.
        await page.locator('canvas').scrollIntoViewIfNeeded();
        await page.keyboard.down('Shift');
        await page.keyboard.down('w');
        try {
            await expect
                .poll(async () => Number(await status.getAttribute('data-y-meters')), {
                    timeout: 15000,
                })
                .toBeLessThan(-35);
        } finally {
            await page.keyboard.up('w');
            await page.keyboard.up('Shift');
        }
        await expect
            .poll(async () =>
                (await zombies(page)).some(zombie => zombie.zombieId.startsWith('slow:0,-1:')),
            )
            .toBe(true);
        await expect.poll(async () => (await zombies(page)).length).toBeGreaterThan(1);
        await page.screenshot({ path: '.cache/t019-new-area-zombies.png', fullPage: true });
        expect(errors).toEqual([]);
    } finally {
        if (host.exitCode === null && host.signalCode === null) host.kill('SIGTERM');
        await exited;
    }
});
