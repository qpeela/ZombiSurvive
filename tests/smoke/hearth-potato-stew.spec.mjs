import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { deadwood, farmstead, workshopHearth, workshopWater } from '@zombi-survive/content';
import { harvestPotato, transferWeapon } from '@zombi-survive/simulation';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const potato = 'Картофель ·';
const stew = 'Картофельная похлёбка';
const recipe = 'Сварить картофельную похлёбку';
const inventory = (page, name) =>
    page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });

const cook = async page => {
    await inventory(page, potato).press('Shift+F10');
    await page.getByRole('menuitem', { name: recipe }).click();
    await page
        .getByRole('menuitem', { name: 'Потратить картофелину и порцию питьевой воды' })
        .click();
};

test('two harvests, one fire: eat the first stew and let the second spoil in the unloaded workshop', async ({
    page,
}, testInfo) => {
    test.setTimeout(300_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-stew-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const [north, south] = farmstead.rows;
    seed.savePosition(north.position);
    seed.close();
    const interact = async (target, action) => {
        await aimWorld({ page, position: target.position });
        await page.locator('#game').press('e');
        await expect(page.locator('#world-context-target')).toContainText(target.name);
        await page.getByRole('button', { name: action }).click();
    };
    const tuber = inventory(page, potato);
    const meal = inventory(page, stew);
    const empty = inventory(page, 'Пустая бутылка');
    const cancel = page.getByRole('button', { name: 'Прервать готовку' });
    const details = page.locator('#item-details');
    const status = page.locator('#hearth-status');
    const weight = page.locator('#equipment-weight');
    const blocked = async reason => {
        await tuber.press('Shift+F10');
        const action = page.getByRole('menuitem', { name: recipe });
        await expect(action).toBeDisabled();
        await expect(action).toHaveAccessibleDescription(reason);
        await page.keyboard.press('Escape');
    };
    const hearth = [-58, -10];
    const crate = [-60, 0];
    const toCrate = [[-54, -8], [-54, 1], [-54, 4], [-60, 4], crate];
    const trail = [4, 12, 21, 29, 38, 47, 56, 65, 74, 83, 92, 101].map(y => [-54, y]);
    let host;
    try {
        host = await startSurvival(page, path);
        await clickEquipmentAction(page, 'Экипировать топор');
        await interact(north, 'Собрать картофель');
        await expect(weight).toContainText('2100 г');
        await walk(page, [-54, 129]);
        await interact(south, 'Собрать картофель');
        await expect(weight).toContainText('2300 г');
        await walk(page, [-54, 121], [-54, 112], ...trail.toReversed(), [-60, 4], crate);
        await useSupply(page, potato, 'Положить в ящик');
        await blocked(/Подойдите к очагу/);
        await walk(page, [-63, 0], [-65, -2]);
        await page.getByRole('button', { name: 'Взять: Бутылка воды' }).click();
        await expect(inventory(page, 'Бутылка воды')).toBeVisible();
        await walk(page, [-65, -7], hearth);
        await blocked(/Разожгите очаг/);
        await page.locator('#toggle-inventory').click();
        await walk(page, [-54, -8], [-54, 1], [-54, 10], [-54, 19], [-54, 28]);
        await host.until(41);
        await interact(deadwood, 'Заготовить дрова');
        await expect(weight).toContainText('2800 г');
        await walk(page, [-54, 19], [-54, 10], [-54, 1], [-54, -8], hearth);
        await interact(workshopHearth, 'Разжечь очаг · 1 связка');
        await expect(status).toContainText('Очаг греет');
        await openInventory(page);
        await cook(page);
        await expect(status).toContainText('Варится похлёбка');
        await cancel.click();
        await expect(cancel).toBeHidden();
        await expect(inventory(page, 'Бутылка воды')).toBeVisible();
        const firstId = await tuber.getAttribute('data-item-id');
        await cook(page);
        await expect(meal).toHaveAttribute('data-item-id', firstId);
        await expect(empty).toBeVisible();
        await expect(weight).toContainText('2200 г');
        await meal.focus();
        await expect(details).toContainText('280 г · 1 × 1 · Свежее · Утоляет голод на 30 ч');
        await expect(details).toContainText(/Испортится · День 3 · \d\d:\d\d/);
        const description = await details.textContent();
        await page.screenshot({ path: testInfo.outputPath('meal.png') });
        await host.stop('SIGKILL');

        host = await startSurvival(page, path);
        await openInventory(page);
        await meal.focus();
        await expect(details).toHaveText(description);
        await expect(page.locator('#hunger-status')).toContainText('восстанавливается медленнее');
        await useSupply(page, stew, 'Съесть');
        await expect(page.locator('#hunger-status')).toBeHidden();
        await walk(page, ...toCrate);
        await page.getByRole('button', { name: 'Взять: Картофель' }).click();
        await expect(tuber).toBeVisible();
        await walk(page, [-63, 0], [-65, -2], [-66, -7]);
        await useSupply(page, 'Пустая бутылка', 'Набрать из бочки · 4/4');
        await walk(page, hearth);
        await blocked(/Нужна бутылка питьевой воды/);
        await useSupply(page, 'Техническая вода', 'Вскипятить на очаге');
        await cook(page);
        await expect(meal).toBeVisible();
        await expect(empty).toBeVisible();
        await walk(page, ...toCrate);
        await useSupply(page, stew, 'Положить в ящик');
        await expect(page.getByText(stew + ' · свежее', { exact: true })).toBeVisible();
        await walk(page, [-60, 4], ...trail);
        await expect(page.locator('#game canvas')).not.toHaveAttribute(
            'data-world-chunks',
            /"chunkY":0/,
        );
        await host.until(56);
        await walk(page, ...trail.slice(0, -1).reverse(), [-60, 4], crate);
        await expect(page.getByText(stew + ' · испорчено', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Взять: ' + stew }).click();
        await meal.press('Shift+F10');
        await expect(page.getByRole('menuitem', { name: 'Съесть' })).toBeDisabled();
        await page.getByRole('menuitem', { name: 'Выбросить' }).click();
        await expect(meal).toHaveCount(0);
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        try {
            expect(saved.initialWorkshop.burnerFuel ?? 1).toBe(1);
            const meals = saved.initialItemLocations.filter(
                ({ item }) => item.kind === 'potato-stew',
            );
            expect(meals).toMatchObject([{ type: 'consumed' }, { type: 'consumed' }]);
            expect(
                saved.initialItemLocations.find(
                    ({ item }) => item.itemId === workshopWater.item.itemId,
                )?.item,
            ).toMatchObject({ servings: 0, revision: 4 });
        } finally {
            saved.close();
        }
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('the potato spoils during the cook and the original drinking water survives', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-expiry-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const rowId = farmstead.rows[0].id;
    const locations = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const harvest = harvestPotato({
        locations,
        playerId,
        rowId,
        revision: 0,
        readyAtWorldMs: 0,
        worldTimeMs: 0,
    });
    const supplies = chunkLootForKey('-1,0').map(item =>
        item.itemId === workshopWater.item.itemId
            ? {
                  type: 'container',
                  playerId,
                  cell: { column: 1, row: 0 },
                  item: { kind: item.kind, itemId: item.itemId, servings: 1 },
              }
            : initialChunkLootLocation(item),
    );
    seed.saveCombat(
        seed.initialCombat,
        [...harvest.locations, ...supplies],
        workshopHearth.position,
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs: 47 * hour,
            restocks: new Map([[rowId, harvest.readyAtWorldMs]]),
            workshop: { ...seed.initialWorkshop, hearthUntilWorldMs: 49 * hour },
        },
    );
    seed.close();
    let host;
    try {
        host = await startSurvival(page, path, { held: true });
        await host.until((48 * hour - 90_000) / hour);
        await openInventory(page);
        await cook(page);
        await host.until((48 * hour - 30_000) / hour);
        await expect(page.locator('#cancel-cooking')).toBeVisible();
        await host.until(48);
        await expect(page.locator('#cancel-cooking')).toBeHidden();
        await expect(inventory(page, stew)).toHaveCount(0);
        await inventory(page, potato).focus();
        await expect(page.locator('#item-details')).toContainText('Испорчено');
        await expect(inventory(page, 'Бутылка воды')).toBeVisible();
        await expect(page.locator('#hearth-status')).toContainText('Очаг греет');
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
