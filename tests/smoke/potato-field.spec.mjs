import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { farmstead, forestSpring } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

test('walk beyond the spring, harvest two independent rows and revisit after regrowth', async ({
    page,
}, testInfo) => {
    test.setTimeout(240_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-potatoes-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition(forestSpring.position);
    seed.close();
    const [north, south] = farmstead.rows;
    const game = page.locator('#game');
    const canvas = game.locator('canvas');
    const landmarks = page.locator('#map-landmarks');
    const map = page.getByRole('region', { name: 'Карта посещений' });
    const status = page.locator('#potato-status');
    const harvest = page.getByRole('button', { name: 'Собрать картофель' });
    const potatoes = page.getByRole('button', { name: /^Переместить: Картофель/ });
    const details = page.locator('#item-details');
    const interact = async row => {
        await aimWorld({ page, position: row.position });
        await game.press('e');
        await expect(page.locator('#world-context-target')).toContainText(row.name);
    };
    const pick = async row => {
        await expect(status).toContainText('E — собрать картофель');
        await interact(row);
        await harvest.click();
        await expect(status).toHaveText(/Следующий урожай · День \d+ · \d\d:\d\d/);
    };
    const approach = [-54, 125];
    const road = [116, 107, 98, 89, 80, 71, 62, 53, 44, 35, 29].map(y => [-54, y]);
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(landmarks).toContainText('Родник');
        await walk(page, [-53, 110], [-56, 117]);
        await expect(landmarks).not.toContainText('Хутор');
        await walk(page, [-57, 123], approach);
        await expect(landmarks).toContainText('Хутор');
        await expect(canvas).toHaveAttribute(
            'data-potato-rows',
            'potato-north:ripe potato-south:ripe',
        );
        await interact(north);
        await expect(harvest).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('1 × 1 · 200 г');
        await page.keyboard.press('Escape');
        await clickEquipmentAction(page, 'Экипировать топор');
        await pick(north);
        const deadline = await status.innerText();
        await expect(canvas).toHaveAttribute(
            'data-potato-rows',
            'potato-north:growing potato-south:ripe',
        );
        await page.screenshot({ path: testInfo.outputPath('field.png') });
        await game.press('m');
        await map.getByLabel('Название метки').fill('Северный ряд');
        await map.getByRole('button', { name: 'Поставить метку' }).click();
        await expect(map.getByText('Метка поставлена.')).toBeVisible();
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(potatoes).toHaveCount(1);
        await potatoes.focus();
        await expect(details).toContainText('200 г · 1 × 1 · Свежее · Хранится 48 ч');
        await expect(details).toContainText('Испортится · День 3');
        await page.screenshot({ path: testInfo.outputPath('inventory.png') });
        const firstId = await potatoes.getAttribute('data-item-id');
        await host.stop('SIGKILL');

        host = await startSurvival(page, path);
        await walk(page, approach);
        await expect(status).toHaveText(deadline);
        await interact(north);
        await expect(harvest).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText(
            'Часть клубней осталась в земле.',
        );
        await page.keyboard.press('Escape');
        await walk(page, [-54, 121]);
        await host.until(13);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-potato-rows', '');
        await aimWorld({ page, position: north.position });
        await game.press('l');
        await expect(canvas).toHaveAttribute(
            'data-potato-rows',
            'potato-north:growing potato-south:ripe',
        );
        await page.screenshot({ path: testInfo.outputPath('night.png') });
        await game.press('l');
        await walk(page, [-54, 129]);
        await pick(south);
        const southDeadline = await status.innerText();
        await walk(page, approach, ...road);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":2/);
        await game.press('m');
        await expect(landmarks).toContainText('Хутор');
        await expect(map.getByLabel('Личные метки').locator('option')).toHaveText([
            'Новая метка',
            'Северный ряд',
        ]);
        await page.keyboard.press('Escape');
        // Back in daylight, after the first 60-hour cycle but before the southern row.
        await host.until(71);
        await walk(page, ...road.slice(0, -1).toReversed(), approach);
        await expect(canvas).toHaveAttribute(
            'data-potato-rows',
            'potato-north:ripe potato-south:growing',
        );
        await pick(north);
        await walk(page, [-54, 129]);
        await expect(status).toHaveText(southDeadline);
        await openInventory(page);
        await expect(potatoes).toHaveCount(3);
        await expect(page.locator('#equipment-weight')).toContainText('2500 г');
        const first = page.locator(`#inventory-items [data-item-id="${firstId}"]`);
        await first.focus();
        await expect(details).toContainText('Испорчено');
        await first.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Выбросить' }).click();
        await expect(potatoes).toHaveCount(2);
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        try {
            const crops = saved.initialItemLocations.filter(({ item }) => item.kind === 'potato');
            expect(crops).toMatchObject([
                { type: 'consumed', item: { itemId: firstId } },
                { type: 'container' },
                { type: 'container' },
            ]);
            expect(new Set(crops.map(({ item }) => item.itemId)).size).toBe(3);
            expect(
                crops[2].item.harvestedAtWorldMs - crops[0].item.harvestedAtWorldMs,
            ).toBeGreaterThan(60 * hour);
            expect(saved.initialLootRestocks.get(north.id)).toBeGreaterThan(
                saved.initialLootRestocks.get(south.id),
            );
        } finally {
            saved.close();
        }
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
