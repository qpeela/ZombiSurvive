import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { deadwood, workshopHearth, workshopWater } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

test('one bottle after shutoff: boil, restart, use the tablet, boil again and lose the fire', async ({
    page,
}, testInfo) => {
    test.setTimeout(150_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-boil-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition(workshopWater.item.position, 25 * hour);
    seed.close();
    const item = name => page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });
    const rain = item('Техническая вода');
    const clean = item('Бутылка воды');
    const tablet = item('Таблетка для воды');
    const boil = page.getByRole('menuitem', { name: 'Вскипятить на очаге' });
    const cancel = page.getByRole('button', { name: 'Прервать кипячение' });
    const hearth = [workshopHearth.position.xMeters + 1, workshopHearth.position.yMeters - 0.5];
    const status = page.locator('#hearth-status');
    const details = page.locator('#item-details strong');
    const weight = page.locator('#equipment-weight');
    const collect = async remaining => {
        await useSupply(page, 'Бутылка воды', 'Пить');
        await walk(page, [-66, -7]);
        await useSupply(page, 'Пустая бутылка', `Набрать из бочки · ${remaining}/4`);
        await expect(rain).toBeVisible();
    };
    const interact = async (site, name) => {
        await aimWorld({ page, position: site.position });
        await page.locator('#game').press('e');
        await expect(page.locator('#world-context-target')).toHaveText(site.name);
        await page.getByRole('button', { name }).click();
    };
    const startBoiling = async () => {
        await rain.press('Shift+F10');
        await boil.click();
        await expect(cancel).toBeVisible();
        await expect(status).toContainText('Кипячение воды');
    };

    let host;
    try {
        host = await startSurvival(page, path);
        await clickEquipmentAction(page, 'Экипировать топор');
        await openInventory(page);
        await page.getByRole('button', { name: 'Взять: Бутылка воды' }).click();
        await walk(page, [-63, 0], [-60.25, 0]);
        await page.getByRole('button', { name: 'Взять: Таблетка для воды' }).click();
        await expect(tablet).toBeVisible();
        await walk(page, [-65, -2]);
        await collect(4);
        await rain.press('Shift+F10');
        await expect(boil).toBeDisabled();
        await expect(boil).toHaveAccessibleDescription(/Подойдите к очагу/);
        await page.keyboard.press('Escape');
        await walk(page, hearth);
        await rain.press('Shift+F10');
        await expect(boil).toBeDisabled();
        await expect(boil).toHaveAccessibleDescription(/Разожгите очаг/);
        await page.keyboard.press('Escape');
        await page.locator('#toggle-inventory').click();

        const trail = [-8, 1, 10, 19].map(y => [deadwood.position.xMeters, y]);
        await walk(page, ...trail, [-54, 28]);
        await interact(deadwood, 'Заготовить дрова');
        await expect(weight).toContainText('2610 г');
        await walk(page, ...trail.toReversed(), hearth);
        await interact(workshopHearth, 'Разжечь очаг · 1 связка');
        await expect(weight).toContainText('2010 г');
        await openInventory(page);
        await startBoiling();
        await host.hold(true);
        await rain.hover();
        await expect(details).toHaveText('Техническая вода');
        await page.screenshot({ path: testInfo.outputPath('boiling.png') });
        await cancel.click();
        await host.hold(false);
        await expect(cancel).toBeHidden();
        await expect(rain).toBeVisible();
        await startBoiling();
        await walk(page, [-62, -10]);
        await expect(cancel).toBeHidden();
        await expect(rain).toBeVisible();
        await walk(page, hearth);
        await startBoiling();
        await expect(clean).toBeVisible();
        await clean.hover();
        await expect(details).toHaveText('Бутылка воды');
        await expect(tablet).toBeVisible();
        await expect(weight).toContainText('2010 г');
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        const deadline = saved.initialWorkshop.hearthUntilWorldMs;
        try {
            expect(saved.initialWorkshop.burnerFuel ?? 1).toBe(1);
            expect(
                saved.initialItemLocations.find(({ item }) => item.kind === 'waterBottle')?.item,
            ).toEqual({
                kind: 'waterBottle',
                itemId: workshopWater.item.itemId,
                revision: 2,
                servings: 1,
            });
        } finally {
            saved.close();
        }

        host = await startSurvival(page, path);
        await openInventory(page);
        await collect(3);
        await rain.press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Подготовить воду' }).click();
        await page.getByRole('menuitem', { name: 'Потратить одну таблетку' }).click();
        await expect(tablet).toHaveCount(0);
        await collect(2);
        await walk(page, hearth);
        await startBoiling();
        await expect(clean).toBeVisible();
        await expect(weight).toContainText('2000 г');

        await collect(1);
        await walk(page, hearth);
        await host.hold(true);
        await host.until((deadline - 90_000) / hour);
        await rain.press('Shift+F10');
        await boil.click();
        await host.until((deadline - 30_000) / hour);
        await expect(cancel).toBeVisible();
        await host.until(deadline / hour);
        await expect(cancel).toBeHidden();
        await expect(status).toContainText('нужна связка дров');
        await rain.press('Shift+F10');
        await expect(page.getByRole('menuitem', { name: 'Пить', exact: true })).toBeDisabled();
        await expect(boil).toBeDisabled();
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
