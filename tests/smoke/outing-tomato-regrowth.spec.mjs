import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { garden, workshopCrate, workshopWater } from '@zombi-survive/content';
import { isAppleSpoiled } from '@zombi-survive/simulation';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const bed = [-57, 70];
const street = [4, 12, 21, 29, 38, 47, 56].map(y => [-54, y]);
const trail = [
    [-53, 79],
    [-55, 87],
    [-51, 96],
];
const water = 'Техническая вода';
const refill = async page => {
    await walk(page, ...trail, [-51, 101]);
    await useSupply(page, 'Пустая бутылка', 'Набрать из родника');
    await walk(page, ...trail.toReversed(), bed);
};

test('store the first tomato, water the same bush again and harvest a distinct fruit', async ({
    page,
}, testInfo) => {
    test.setTimeout(420_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-tomatoes-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition(workshopWater.item.position);
    seed.close();
    const status = page.locator('#garden-status');
    const canvas = page.locator('#game canvas');
    const harvest = page.getByRole('button', { name: 'Собрать томат' });
    const tomato = page.getByRole('button', { name: /^Переместить: Томат/ });
    const irrigate = async () => {
        await useSupply(page, water, 'Полить грядку');
        await expect(status).toContainText('почва влажная');
        await expect(canvas).toHaveAttribute('data-tomato', 'wet');
    };
    const pick = async () => {
        await expect(canvas).toHaveAttribute('data-tomato', 'ready');
        await harvest.click();
        await expect(status).toContainText('полейте куст для нового урожая');
        await expect(canvas).toHaveAttribute('data-tomato', 'dry');
        await expect(harvest).toBeHidden();
        await openInventory(page);
        await expect(tomato).toHaveCount(1);

        return tomato.getAttribute('data-item-id');
    };
    let host;
    try {
        host = await startSurvival(page, path);
        await openInventory(page);
        await page.getByRole('button', { name: 'Взять: Бутылка воды' }).click();
        await useSupply(page, 'Бутылка воды', 'Пить');
        await walk(page, [-66, -7], [-54, -7], ...street, [-57, 64], bed);
        await page.getByRole('button', { name: 'Взять: Семена томата' }).click();
        await useSupply(page, 'Семена томата', 'Посадить томат');
        await refill(page);
        await irrigate();
        await refill(page);
        await page
            .getByRole('button', { name: /^Переместить: Техническая вода/ })
            .press('Shift+F10');
        await expect(page.getByRole('menuitem', { name: 'Полить грядку' })).toBeDisabled();
        await page.keyboard.press('Escape');
        await host.until(32);
        await irrigate();
        await host.until(56);
        await expect(harvest).toBeDisabled();
        await expect(status).toContainText('освободите место');
        await clickEquipmentAction(page, 'Экипировать топор');
        await expect(status).toContainText('томат созрел');
        await page.screenshot({ path: testInfo.outputPath('ripe.png') });
        expect(await pick()).toBe(garden.seeds.itemId);
        await page.screenshot({ path: testInfo.outputPath('picked.png') });

        await walk(page, [-57, 64], ...street.toReversed(), [-60, 4], [-60, 0]);
        await useSupply(page, 'Томат', 'Положить в ящик');
        await expect(page.getByRole('button', { name: 'Взять: Томат' })).toBeVisible();
        await walk(page, [-60, 4], ...street, [-57, 64], bed);
        await expect(harvest).toBeHidden();
        await refill(page);
        await irrigate();
        await host.stop('SIGKILL');
        host = await startSurvival(page, path);
        // The last position checkpoint can precede the irrigation commit.
        await walk(page, bed);
        await expect(status).toContainText('почва влажная');
        await host.until(92);
        await expect(harvest).toBeHidden();
        await expect(canvas).toHaveAttribute('data-tomato', 'dry');
        await refill(page);
        await irrigate();
        await host.until(109);
        await expect(harvest).toBeHidden();
        await host.until(114);
        const secondId = await pick();
        expect(secondId).not.toBe(garden.seeds.itemId);
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        try {
            const fruits = saved.initialItemLocations.filter(({ item }) => item.kind === 'tomato');
            expect(fruits).toMatchObject([
                {
                    type: 'storage',
                    storageId: workshopCrate.id,
                    item: { itemId: garden.seeds.itemId },
                },
                { type: 'container', item: { itemId: secondId } },
            ]);
            expect(isAppleSpoiled(fruits[0].item, saved.initialWorldTimeMs)).toBe(true);
            expect(isAppleSpoiled(fruits[1].item, saved.initialWorldTimeMs)).toBe(false);
            expect(
                fruits[1].item.harvestedAtWorldMs - fruits[0].item.harvestedAtWorldMs,
            ).toBeGreaterThan(48 * hour);
        } finally {
            saved.close();
        }
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
