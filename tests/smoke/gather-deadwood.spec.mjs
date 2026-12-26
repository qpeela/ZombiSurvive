import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { deadwood } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const interact = async page => {
    await aimWorld({ page, position: deadwood.position });
    await page.locator('#game').press('e');
    await expect(page.locator('#world-context-target')).toHaveText('Валежник');
};

const travel = async (page, key, destination) => {
    const status = page.locator('#connection-status');
    await page.locator('#game').focus();
    await page.keyboard.down(key);
    try {
        const coordinate = expect.poll(
            async () => Number(await status.getAttribute('data-y-meters')),
            { timeout: 35000 },
        );
        if (key === 's') await coordinate.toBeGreaterThan(destination);
        else await coordinate.toBeLessThan(destination);
    } finally {
        await page.keyboard.up(key);
    }
    await expect(status).toHaveAttribute('data-noise-radius', '0');
};

test('deadwood needs a held axe, persists one bundle and refills outside the active area', async ({
    page,
}, testInfo) => {
    test.setTimeout(145_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-deadwood-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const { xMeters, yMeters } = deadwood.position;
    seed.savePosition({ xMeters, yMeters: yMeters - 5 }, 13 * hour);
    seed.close();
    const canvas = page.locator('#game canvas');
    const status = page.locator('#deadwood-status');
    const chop = page.getByRole('button', { name: 'Заготовить дрова' });
    const bundles = page.getByRole('button', { name: /^Переместить: Связка дров/ });
    const startChopping = async () => {
        await interact(page);
        await chop.click();
        await expect(status).toContainText('Заготовка дров…');
    };
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-deadwood-visible', 'false');
        await expect(page.locator('#map-landmarks')).not.toContainText('Валежник');
        await aimWorld({ page, position: deadwood.position });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-deadwood-visible', 'true');
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-deadwood-visible', 'false');

        await walk(page, [xMeters, yMeters - 1]);
        await expect(canvas).toHaveAttribute('data-deadwood-visible', 'true');
        await interact(page);
        await expect(chop).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toHaveText('Возьмите топор в руки.');
        await page.keyboard.press('Escape');
        await clickEquipmentAction(page, 'Экипировать топор');
        await expect(status).toContainText('E — заготовить дрова');
        await page.screenshot({ path: testInfo.outputPath('clearing.png') });

        await startChopping();
        await host.hold(true);
        await interact(page);
        await page.getByRole('button', { name: 'Прервать заготовку' }).click();
        await host.hold(false);
        await expect(status).toContainText('E — заготовить дрова');
        await startChopping();
        await host.hold(true);
        await clickEquipmentAction(page, 'Экипировать нож');
        await host.hold(false);
        await expect(status).toHaveText('Возьмите топор в руки.');
        await clickEquipmentAction(page, 'Экипировать топор');
        await startChopping();
        await walk(page, [xMeters, yMeters - 4]);
        await expect(status).toBeHidden();
        await walk(page, [xMeters, yMeters - 1]);
        await expect(status).toContainText('E — заготовить дрова');

        await startChopping();
        await expect(status).toHaveText(/^Следующая заготовка · День 2 · \d\d:\d\d$/);
        const deadline = await status.innerText();
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        const readyAt = saved.initialLootRestocks.get(deadwood.id);
        try {
            expect(readyAt).toBeGreaterThan(saved.initialWorldTimeMs);
            expect(readyAt).toBeLessThanOrEqual(saved.initialWorldTimeMs + deadwood.restockMs);
            expect(
                saved.initialItemLocations.filter(({ item }) => item.kind === 'firewood'),
            ).toMatchObject([{ type: 'container' }]);
        } finally {
            saved.close();
        }

        host = await startSurvival(page, path);
        await expect(status).toHaveText(deadline);
        await interact(page);
        await expect(chop).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toHaveText(deadline);
        await page.keyboard.press('Escape');
        await page.locator('#game').press('m');
        await expect(page.locator('#map-landmarks')).toContainText('Валежник');
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(bundles).toHaveCount(1);
        await expect(page.locator('#equipment-weight')).toContainText('2500 г');
        await page.locator('#toggle-inventory').click();

        await travel(page, 's', 97);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":0/);
        await host.until(Math.ceil(readyAt / hour) + 1);
        await travel(page, 'w', 35);
        await walk(page, [xMeters, yMeters + 1]);
        await interact(page);
        await expect(chop).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toHaveText(
            'Освободите место в рюкзаке · 2 × 1 · 600 г',
        );
        await page.screenshot({ path: testInfo.outputPath('full-pack.png') });
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(bundles).toHaveCount(1);
        await page.locator('#toggle-inventory').click();

        // Make room using the workshop crate. The refused attempt did not start a timer.
        await walk(page, [xMeters, 21], [xMeters, 12], [xMeters, 4], [-60, 4], [-60, 0]);
        await useSupply(page, 'Связка дров', 'Положить в ящик');
        await expect(page.getByRole('button', { name: 'Взять: Связка дров' })).toBeVisible();
        await page.locator('#toggle-inventory').click();
        await walk(
            page,
            [-60, 4],
            [xMeters, 4],
            [xMeters, 12],
            [xMeters, 21],
            [xMeters, yMeters - 1],
        );
        await startChopping();
        await expect(status).toContainText('Следующая заготовка');
        await host.stop();
        const restored = new SoloWorldStore(path);
        try {
            const wood = restored.initialItemLocations.filter(
                ({ item }) => item.kind === 'firewood',
            );
            expect(wood).toMatchObject([
                { type: 'storage', storageId: 'workshop-crate' },
                { type: 'container' },
            ]);
            expect(restored.initialLootRestocks.get(deadwood.id)).toBeGreaterThan(readyAt);
        } finally {
            restored.close();
        }
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
