import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { expect, test } from '@playwright/test';
import { meleeWeapons } from '@zombi-survive/content';

import { activateStartingZombie, distanceToStartingZombie } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, clickGameAction } from '../fixtures/game-panels.mjs';

const effects = page =>
    page.locator('canvas').evaluate(canvas => JSON.parse(canvas.dataset.meleeEffects ?? '[]'));
// Capture the first rendered effect, even when the runner resumes after it has expired.
const swing = async (page, attack) => {
    const observation = await page.locator('canvas').evaluateHandle(canvas => {
        const observed = { effect: null };
        const observer = new globalThis.MutationObserver(() => {
            const effect = JSON.parse(canvas.dataset.meleeEffects ?? '[]').at(-1);
            if (effect === undefined) return;

            observed.effect = effect;
            observer.disconnect();
        });
        observer.observe(canvas, { attributeFilter: ['data-melee-effects'] });
        return observed;
    });
    try {
        await clickGameAction(page, attack);
        await expect.poll(() => observation.evaluate(value => value.effect)).not.toBeNull();

        return await observation.evaluate(value => value.effect);
    } finally {
        await observation.dispose();
    }
};

test('confirmed miss, damage and kill are distinct, expire and clear on disconnect', async ({
    page,
    context,
}) => {
    const origin = 'http://127.0.0.1:3120';
    const host = spawn(process.execPath, ['tests/fixtures/solo-host.mjs'], {
        env: { ...process.env, PORT: '3120', CLIENT_ORIGIN: origin },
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
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        const canvas = page.locator('canvas');
        const attack = page.locator('#melee-attack');
        await clickEquipmentAction(page, 'Экипировать дубинку');
        await expect(canvas).toHaveAttribute('data-weapon', 'club');
        expect((await swing(page, attack)).impact).toEqual({
            outcome: 'miss',
            position: { xMeters: 0, yMeters: 0 },
        });
        await canvas.screenshot({ path: '.cache/t025-miss.png' });
        await expect.poll(() => effects(page)).toEqual([]);
        await activateStartingZombie(page);
        await expect
            .poll(() => distanceToStartingZombie(page), { timeout: 10000 })
            .toBeLessThanOrEqual(1.8);
        for (let index = 0; index < 3; index++) {
            const { tick: attackTick, impact } = await swing(page, attack);
            expect(impact).toMatchObject({
                outcome: index === 2 ? 'kill' : 'hit',
                zombieId: 'slow-zombie-1',
                damage: index === 2 ? 32 : 34,
            });
            if (index === 2) await canvas.screenshot({ path: '.cache/t025-kill.png' });
            // The visual effect expires on the client. The host can still be on cooldown.
            await expect(canvas).toHaveAttribute('data-weapon-attack-tick', String(attackTick));
            expect(attackTick).toBeGreaterThan(0);
            await expect.poll(() => effects(page)).toEqual([]);
            await expect
                .poll(async () => Number(await page.getByRole('status').getAttribute('data-tick')))
                .toBeGreaterThanOrEqual(attackTick + meleeWeapons.club.cooldownTicks);
        }
        // A new miss creates an effect which must disappear on connection loss.
        expect((await swing(page, attack)).impact).toMatchObject({ outcome: 'miss' });
        await context.setOffline(true);
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'disconnected');
        await expect.poll(() => effects(page)).toEqual([]);
        await context.setOffline(false);
        await page.getByRole('button', { name: 'Подключиться снова' }).click();
        await expect(canvas).toHaveAttribute('data-weapon', 'club');
        await expect.poll(() => effects(page)).toEqual([]);
        await page.reload();
        await expect(canvas).toHaveAttribute('data-weapon', 'club');
        await expect.poll(() => effects(page)).toEqual([]);
        expect(errors).toEqual([]);
    } finally {
        if (host.exitCode === null && host.signalCode === null) host.kill('SIGTERM');
        await exited;
    }
});
