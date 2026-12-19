import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood, sawmill } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

const inspect = async (page, site) => {
    await aimWorld({ page, position: site.position });
    await page.locator('#game').press('e');
    await page.getByRole('button', { name: 'Осмотреть площадку' }).click();
    await expect(page.locator('#base-title')).toContainText(site.name);
};
const confirm = page => page.getByRole('button', { name: 'Уложить основание' });
const deck = async page => {
    await expect(page.locator('#game canvas')).toHaveAttribute(
        'data-base-site',
        'sawmill-site:foundation',
    );
    await expect(page.locator('#base-preview')).toBeHidden();
};

test('two tabs lay one walkable deck, which survives a crash and leaving the area', async ({
    page,
    context,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-foundation-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const [mill, farm] = baseSites;
    seed.savePosition({ xMeters: -61, yMeters: 53 }, 8 * hour);
    seed.close();
    const game = page.locator('#game');
    const canvas = game.locator('canvas');
    const reason = page.locator('#foundation-reason');
    const mass = page.locator('#inventory-message');
    const boards = page.getByRole('button', { name: /^Переместить: Доска/ });
    const road = [61, 70, 79, 88, 97, 106, 115, 124, 130].map(y => [-54, y]);
    let host;
    try {
        host = await startSurvival(page, path, { fast: true });
        await inspect(page, mill);
        await expect(confirm(page)).toBeDisabled();
        await expect(reason).toContainText('Нужны 2 доски');
        await page.keyboard.press('Escape');
        await walk(page, [-51, 44], [-52, 37], [-54, 30]);
        await clickEquipmentAction(page, 'Экипировать топор');
        await aimWorld({ page, position: deadwood.position });
        await game.press('e');
        await page.getByRole('button', { name: 'Заготовить дрова' }).click();
        await expect(page.locator('#deadwood-status')).toContainText('Следующая заготовка');
        await walk(page, [-52, 37], [-51, 43]);
        await aimWorld({ page, position: sawmill.position });
        await game.press('e');
        await page.getByRole('button', { name: 'Распилить 1 связку дров' }).click();
        await openInventory(page);
        await expect(boards).toHaveCount(2);
        await expect(mass).toContainText('1600 / 2000 г');
        const ids = await boards.evaluateAll(nodes => nodes.map(node => node.dataset.itemId));
        await page.locator('#toggle-inventory').click();
        await walk(page, [-61, 52]);
        await inspect(page, mill);
        await expect(confirm(page)).toBeDisabled();
        await expect(reason).toContainText('Встаньте перед южным входом');
        await walk(page, [-61, 53]);
        await expect(confirm(page)).toBeEnabled();
        await page.screenshot({ path: testInfo.outputPath('confirm.png') });

        const second = await context.newPage();
        await second.goto(page.url());
        await expect(second.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(second.locator('canvas')).toHaveAttribute(
            'data-base-site',
            'sawmill-site:stake',
        );
        await inspect(second, mill);
        await expect(confirm(second)).toBeEnabled();
        const before = await canvas.getAttribute('data-obstacles');
        await host.hold(true);
        await Promise.all([confirm(page).click(), confirm(second).click()]);
        for (const tab of [page, second]) await expect(tab.locator('#base-preview')).toBeVisible();
        await host.hold(false);
        await Promise.all([deck(page), deck(second)]);
        await expect(canvas).toHaveAttribute('data-obstacles', before);
        await host.stop('SIGKILL');
        await second.close();

        const saved = new SoloWorldStore(path);
        saved.close();
        const planks = saved.initialItemLocations.filter(({ item }) => item.kind === 'plank');
        expect(planks).toEqual(
            ids.map(itemId => ({
                type: 'foundation',
                siteId: mill.id,
                item: { kind: 'plank', itemId },
            })),
        );
        expect(saved.initialLootRestocks.get(deadwood.id)).toBeGreaterThan(
            saved.initialWorldTimeMs,
        );
        host = await startSurvival(page, path, { fast: true, held: true });
        expect((await host.hold(false)).worldTimeMs).toBe(saved.initialWorldTimeMs);
        await walk(page, [-61, 53]);
        await deck(page);
        await openInventory(page);
        await expect(boards).toHaveCount(0);
        await expect(mass).toContainText('1100 / 2000 г');
        await page.locator('#toggle-inventory').click();
        await host.until(13);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await walk(page, [-61, 50], [-61, 47]);
        await deck(page);
        await aimWorld({ page, position: mill.position });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-flashlight-on', 'true');
        await page.screenshot({ path: testInfo.outputPath('night.png') });
        await game.press('l');
        await host.until(23);
        await walk(page, [-61, 53], [-54, 52], ...road, [-48, 140]);
        await inspect(page, farm);
        await expect(confirm(page)).toBeDisabled();
        await expect(reason).toContainText('Основание уже уложено · Площадка у лесопилки');
        await page.screenshot({ path: testInfo.outputPath('other-site.png') });
        await page.keyboard.press('Escape');
        await walk(page, [-54, 148], [-54, 157], [-54, 163]);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        for (const site of baseSites)
            await expect(page.locator('#map-landmarks')).toContainText(site.name);
        await walk(
            page,
            [-54, 154],
            [-54, 145],
            [-54, 136],
            ...road.toReversed(),
            [-54, 52],
            [-61, 54],
        );
        await deck(page);
        await page.screenshot({ path: testInfo.outputPath('foundation.png') });
        await walk(page, [-61, 50], [-65, 50], [-57, 50]);
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
