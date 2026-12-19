import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { deadwood, sawmill, workshopCrate, workshopWater } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

test('use the hand saw after the blackout and take both boards back to the workshop', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-sawmill-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const start = 61 * hour;
    seed.savePosition(workshopWater.item.position, start);
    seed.close();
    expect(seed.powerCutoffMs).toBeLessThan(start);

    const game = page.locator('#game');
    const canvas = game.locator('canvas');
    const map = page.getByRole('region', { name: 'Карта посещений' });
    const landmarks = page.locator('#map-landmarks');
    const saw = page.getByRole('button', { name: 'Распилить 1 связку дров' });
    const planks = page.getByRole('button', { name: /^Переместить: Доска · 2 × 1 · 250 г/ });
    const bundle = page.getByRole('button', { name: /^Переместить: Связка дров/ });
    const mass = page.locator('#inventory-message');
    const take = async name => {
        await page.getByRole('button', { name: `Взять: ${name}`, exact: true }).click();
        await expect(page.getByRole('button', { name: 'Переместить: ' + name })).toBeVisible();
    };
    const moveClub = async cell => {
        await openInventory(page);
        await page.getByRole('button', { name: /^Переместить: Дубинка/ }).click();
        const target = page.getByRole('button', { name: 'Ячейка ' + cell, exact: true });
        await target.click();
        await expect(target).toHaveAccessibleDescription(/^Дубинка/);
        await page.locator('#toggle-inventory').click();
    };
    const menu = async () => {
        await aimWorld({ page, position: sawmill.position });
        await game.press('e');
        await expect(page.locator('#world-context-target')).toHaveText(
            'Ручная пила · 2 доски по 250 г (500 г)',
        );
    };
    const road = [4, 12, 21, 29].map(y => [-54, y]);
    const besideSaw = [-51, 43];
    let host;
    try {
        host = await startSurvival(page, path, { fast: true });
        await clickEquipmentAction(page, 'Экипировать топор');
        await openInventory(page);
        await take('Бутылка воды');
        await walk(page, [-61.5, -2]);
        await take('Ремкомплект');
        await walk(page, [-60, 0]);
        await take('Ткань');
        await page.locator('#toggle-inventory').click();
        await walk(page, [-60, 4], ...road);
        await aimWorld({ page, position: deadwood.position });
        await game.press('e');
        await page.getByRole('button', { name: 'Заготовить дрова' }).click();
        await expect(page.locator('#deadwood-status')).toContainText('Следующая заготовка');
        await openInventory(page);
        await expect(mass).toContainText('2000 / 2000 г');
        const bundleId = await bundle.getAttribute('data-item-id');
        // Leave only isolated spaces outside the bundle's own two cells.
        await moveClub('3, 3');
        await walk(page, [-52, 36], [-51, 39]);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-sawmill-visible', 'false');
        await aimWorld({ page, position: sawmill.position });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-sawmill-visible', 'true');
        await expect(landmarks).not.toContainText(sawmill.name);
        await page.screenshot({ path: testInfo.outputPath('saw-at-night.png') });
        await game.press('l');
        await walk(page, besideSaw);
        await expect(landmarks).toContainText(sawmill.name);
        await menu();
        await expect(saw).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('Место связки учтено');
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(bundle).toHaveAttribute('data-item-id', bundleId);
        await expect(planks).toHaveCount(0);
        await moveClub('1, 2');
        await menu();
        await saw.click();
        await expect(page.locator('#sawmill-status')).toContainText('Досок в рюкзаке: 2');
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        const ids = saved.initialItemLocations
            .filter(({ item }) => item.kind === 'plank')
            .map(({ item }) => item.itemId);
        const deadline = saved.initialLootRestocks.get(deadwood.id);
        const stoppedAt = saved.initialWorldTimeMs;
        saved.close();
        expect(new Set(ids).size).toBe(2);
        expect(deadline).toBeGreaterThan(stoppedAt);
        expect(saved.initialItemLocations.some(({ item }) => item.itemId === bundleId)).toBe(false);

        host = await startSurvival(page, path, { held: true, fast: true });
        expect((await host.hold(false)).worldTimeMs).toBe(stoppedAt);
        await host.until(71);
        // A crash can restore the last position checkpoint from before the item commit.
        await walk(page, besideSaw);
        await expect(page.locator('#sawmill-status')).toContainText('Досок в рюкзаке: 2');
        await menu();
        await expect(saw).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('нужна связка дров');
        await page.screenshot({ path: testInfo.outputPath('sawmill.png') });
        await page.keyboard.press('Escape');
        await game.press('m');
        await map.getByLabel('Название метки').fill('Вернуться за досками');
        await map.getByRole('button', { name: 'Поставить метку' }).click();
        await expect(map.getByText('Метка поставлена.')).toBeVisible();
        await page.keyboard.press('Escape');

        await walk(
            page,
            [-52, 36],
            ...road.toReversed(),
            [-54, -5],
            [-54, -14],
            [-54, -23],
            [-54, -32],
            [-54, -35],
        );
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await game.press('m');
        await expect(landmarks).toContainText(sawmill.name);
        await expect(map.getByLabel('Личные метки').locator('option')).toHaveText([
            'Новая метка',
            'Вернуться за досками',
        ]);
        await page.keyboard.press('Escape');
        await walk(page, [-54, -26], [-54, -17], [-54, -8], [-54, 0], [-54, 4], [-60, 4], [-60, 0]);
        await openInventory(page);
        await expect(mass).toContainText('1900 / 2000 г');
        await expect(page.locator('#equipment-weight')).toContainText('2700 г');
        await expect(planks).toHaveCount(2);
        await useSupply(page, 'Доска', 'Положить в ящик');
        await useSupply(page, 'Доска', 'Положить в ящик');
        await expect(page.getByRole('button', { name: /^Взять: Доска/ })).toHaveCount(2);
        await expect(mass).toContainText('1400 / 2000 г');
        await host.stop('SIGKILL');
        const restored = new SoloWorldStore(path);
        restored.close();
        const stored = restored.initialItemLocations.filter(({ item }) => item.kind === 'plank');
        expect(stored).toEqual(
            ids.map(itemId => ({
                type: 'storage',
                storageId: workshopCrate.id,
                item: { kind: 'plank', itemId },
            })),
        );
        expect(restored.initialLootRestocks.get(deadwood.id)).toBe(deadline);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
