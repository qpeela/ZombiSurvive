import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { groceryCrate, workshopRation, workshopWater } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import {
    hour,
    shopToGarden,
    startSurvival,
    useSupply,
    walk,
    workshopToShop,
} from '../fixtures/survival-route.mjs';

test('one grocery stop prevents thirst and hunger penalties over three days on the same route', async ({
    page,
}) => {
    test.setTimeout(720000);
    page.setDefaultTimeout(10000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-balance-'));
    const path = join(directory, 'workshop.sqlite');
    const store = new SoloWorldStore(path);
    store.savePosition(workshopWater.item.position);
    store.close();
    const water = 'Бутылка воды';
    const meal = 'Готовый паёк';
    const take = async (region, name, total) => {
        await region.getByRole('button', { name: 'Взять: ' + name, exact: true }).click();
        await expect(
            page.getByRole('button', { name: new RegExp('^Переместить: ' + name) }),
        ).toHaveCount(total);
    };
    const thirst = page.locator('#thirst-status');
    const hunger = page.locator('#hunger-status');
    const drain = 'Спринт быстрее тратит выносливость';
    const recovery = 'Выносливость восстанавливается медленнее';
    let host;
    try {
        host = await startSurvival(page, path);
        await clickEquipmentAction(page, 'Экипировать топор');
        // Equipment and pickup share one pending command per session and tick.
        await expect(page.locator('#held-item')).toHaveText('В руках: Топор');
        await openInventory(page);
        await take(page, water, 1);
        await walk(page, [workshopRation.position.xMeters, workshopRation.position.yMeters]);
        await take(page, meal, 1);
        await workshopToShop(page);
        await host.stop();
        for (const refill of [true, false]) {
            const branch = join(directory, refill ? 'prepared.sqlite' : 'skipped.sqlite');
            copyFileSync(path, branch);
            host = await startSurvival(page, branch);
            await openInventory(page);
            const crate = page.getByRole('region', { name: groceryCrate.name });
            await expect(crate).toBeVisible();
            if (refill) {
                await take(crate, meal, 2);
                await take(crate, water, 2);
                await expect(crate.getByText('Ящик пуст.', { exact: true })).toBeVisible();
            }
            await shopToGarden(page);
            await expect(page.locator('#garden-status')).toContainText('посадите семена');
            await host.until(24);
            await useSupply(page, water, 'Пить');
            await host.until(30);
            await useSupply(page, meal, 'Съесть');
            await host.until(48);
            if (refill) await useSupply(page, water, 'Пить');
            await host.until(59);
            await expect(thirst).not.toContainText(drain);
            // Connection setup advances the world clock before needs start ticking.
            await host.until(60.25);
            if (refill) await useSupply(page, meal, 'Съесть');
            else await expect(thirst).toContainText(drain);
            await host.until(69);
            await expect(hunger).not.toContainText(recovery);
            await host.until(70.25);
            if (!refill) await expect(hunger).toContainText(recovery);
            await host.until(72);
            if (refill) {
                await expect(thirst).not.toContainText(drain);
                await expect(hunger).not.toContainText(recovery);
            } else {
                await expect(thirst).toContainText(drain);
                await expect(hunger).toContainText(recovery);
            }
            await host.stop();
            const saved = new SoloWorldStore(branch);
            try {
                expect(saved.initialCombat.health).toBe(100);
                expect(saved.initialWorldTimeMs).toBeGreaterThanOrEqual(72 * hour);
                expect(
                    saved.initialItemLocations.filter(
                        location => location.type === 'consumed' && location.item.kind === 'ration',
                    ),
                ).toHaveLength(refill ? 2 : 1);
                expect(
                    saved.initialItemLocations.filter(
                        location =>
                            location.type === 'container' &&
                            location.item.kind === 'waterBottle' &&
                            location.item.servings === 0,
                    ),
                ).toHaveLength(refill ? 2 : 1);
            } finally {
                saved.close();
            }
        }
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
