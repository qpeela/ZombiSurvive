import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { deadwood, forestSpring, workshopHearth, workshopWater } from '@zombi-survive/content';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const empty = 'Пустая бутылка';
const untreated = 'Техническая вода';
const draw = 'Набрать из родника';
const inventory = (page, name) =>
    page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });
const interact = async (page, site, name) => {
    await aimWorld({ page, position: site.position });
    await page.locator('#game').press('e');
    await expect(page.locator('#world-context-target')).toHaveText(site.name);
    await page.getByRole('button', { name }).click();
};

test('two dry trips after shutoff: water the garden, return from the spring and boil the next serving', async ({
    page,
}, testInfo) => {
    test.setTimeout(180_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-spring-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.saveCombat(
        seed.initialCombat,
        undefined,
        workshopWater.item.position,
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs: 48 * hour,
            rainStockMs: 0,
        },
    );
    seed.close();
    const weather = page.locator('#weather-label');
    const landmarks = page.locator('#map-landmarks');
    const canvas = page.locator('#game canvas');
    const menu = name => page.getByRole('menuitem', { name, exact: true });
    const weight = page.locator('#equipment-weight');
    const garden = [-57, 70];
    const street = [-8, 1, 10, 19, 28, 37, 46, 55].map(y => [-54, y]);
    const trail = [
        [-53, 79],
        [-55, 87],
        [-51, 96],
        [-51, 101],
    ];
    const collect = async () => {
        await expect(weather).toContainText('Ясно');
        await expect(page.locator('#spring-status')).toContainText('по пустой бутылке');
        await useSupply(page, empty, draw);
        await expect(inventory(page, untreated)).toHaveCount(1);
        await expect(page.locator('#spring-status')).toContainText('бутылка полна');
        await expect(weight).toContainText('2000 г');
    };
    let host;
    try {
        host = await startSurvival(page, path);
        await clickEquipmentAction(page, 'Экипировать топор');
        await openInventory(page);
        await page.getByRole('button', { name: 'Взять: Бутылка воды' }).click();
        await useSupply(page, 'Бутылка воды', 'Пить');
        await inventory(page, empty).press('Shift+F10');
        await expect(menu('Наполнить из крана')).toHaveAccessibleDescription(
            'Водопровод отключён.',
        );
        await expect(menu(draw)).toBeDisabled();
        await page.keyboard.press('Escape');
        await walk(page, [-66, -7], ...street, [-57, 64], garden);
        await page.getByRole('button', { name: 'Взять: Семена томата' }).click();
        await useSupply(page, 'Семена томата', 'Посадить томат');
        await expect(page.locator('#garden-status')).toContainText('нужна вода');
        await page.locator('#toggle-inventory').click();
        await page.screenshot({ path: testInfo.outputPath('trail.png') });
        await walk(page, ...trail.slice(0, -1));
        await expect(canvas).toHaveAttribute('data-spring-visible', 'true');
        await expect(landmarks).not.toContainText(forestSpring.name);
        await walk(page, trail.at(-1));
        await expect(landmarks).toContainText(forestSpring.name);
        await page.screenshot({ path: testInfo.outputPath('spring.png') });
        await collect();
        await inventory(page, untreated).press('Shift+F10');
        await expect(menu(draw)).toBeDisabled();
        await expect(menu(draw)).toHaveAccessibleDescription('Бутылка полна.');
        await expect(menu('Пить')).toBeDisabled();
        await page.keyboard.press('Escape');
        await walk(page, ...trail.slice(0, -1).toReversed(), garden);
        await useSupply(page, untreated, 'Полить грядку');
        await expect(page.locator('#garden-status')).toContainText('почва влажная');
        await expect(weight).toContainText('1920 г');
        await walk(page, ...trail);
        await collect();
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        try {
            expect(saved.initialRainCollector.stockMs).toBe(0);
            expect(
                saved.initialItemLocations.find(entry => entry.type === 'planted')
                    ?.wateredAtWorldMs,
            ).toBeGreaterThan(48 * hour);
            expect(
                saved.initialItemLocations.find(({ item }) => item.kind === 'waterBottle')?.item,
            ).toEqual({
                itemId: workshopWater.item.itemId,
                kind: 'waterBottle',
                revision: 3,
                servings: 1,
                isRainwater: true,
            });
        } finally {
            saved.close();
        }

        host = await startSurvival(page, path);
        await walk(
            page,
            ...trail.slice(0, -1).toReversed(),
            garden,
            [-57, 64],
            ...street.slice(4).toReversed(),
        );
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":2/);
        await interact(page, deadwood, 'Заготовить дрова');
        await expect(weight).toContainText('2600 г');
        await walk(page, ...street.slice(0, 4).toReversed(), [-58, -10]);
        await expect(landmarks).toContainText(forestSpring.name);
        await interact(page, workshopHearth, 'Разжечь очаг · 1 связка');
        await expect(weight).toContainText('2000 г');
        await useSupply(page, untreated, 'Вскипятить на очаге');
        await useSupply(page, 'Бутылка воды', 'Пить');
        await expect(inventory(page, empty)).toHaveCount(1);
        await expect(weather).toContainText('Ясно');
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('one empty bottle after both expire, with night visibility and persistent discovery', async ({
    page,
}, testInfo) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-spring-loss-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const loot = ['-1,0', '1,1'].flatMap(chunkLootForKey).map(item => {
        if (item.kind !== 'waterBottle') return initialChunkLootLocation(item);

        return {
            type: 'expired',
            item: { kind: item.kind, itemId: item.itemId, servings: 1, revision: 7 },
        };
    });
    seed.saveItemLocations([...seed.initialItemLocations, ...loot]);
    seed.savePosition({ xMeters: -51, yMeters: 97 }, 61 * hour);
    seed.close();
    const canvas = page.locator('#game canvas');
    const take = page.getByRole('button', { name: 'Взять: Пустая бутылка' });
    const bank = [-50.5, 101];
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-spring-visible', 'false');
        await expect(take).toBeHidden();
        await aimWorld({ page, position: forestSpring.position });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-spring-visible', 'true');
        await expect(take).toBeDisabled();
        await page.screenshot({ path: testInfo.outputPath('night.png') });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-spring-visible', 'false');
        await walk(page, bank);
        await expect(take).toBeEnabled();
        await take.click();
        await openInventory(page);
        await expect(inventory(page, empty)).toHaveCount(1);
        await expect(take).toBeHidden();
        await host.stop('SIGKILL');

        host = await startSurvival(page, path);
        await openInventory(page);
        await expect(inventory(page, empty)).toHaveCount(1);
        await expect(page.locator('#map-landmarks')).toContainText(forestSpring.name);
        // The bottle commit can outlive the last periodic position checkpoint.
        await walk(page, bank);
        await expect(page.locator('#spring-status')).toContainText('по пустой бутылке');
        await expect(take).toBeHidden();
        await useSupply(page, empty, draw);
        await expect(inventory(page, untreated)).toHaveCount(1);
        await walk(page, [-51, 95]);
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(page.locator('#spring-status')).toBeHidden();
        await page.locator('#game').press('m');
        await expect(page.locator('#map-landmarks')).toContainText(forestSpring.name);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
