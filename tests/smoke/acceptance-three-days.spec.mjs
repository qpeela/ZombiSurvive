import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import {
    garden,
    groceryApple,
    sleepingBag,
    workshopCrate,
    workshopDoor,
    workshopRation,
    workshopWater,
    workshopWindow,
} from '@zombi-survive/content';
import { isTapRunning } from '@zombi-survive/simulation';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, clickGameAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const pursuer = 'slow:-1,0:0,0';
const bottle = 'Бутылка воды';
const empty = 'Пустая бутылка';
const rain = 'Техническая вода';
const ration = 'Готовый паёк';
const tablet = 'Таблетка для воды';
const inventory = (page, name) =>
    page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });
const menu = (page, name) => page.getByRole('menuitem', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });

const interact = async (page, position) => {
    await aimWorld({ page, position });
    await page.locator('#game').press('e');
    await expect(page.locator('#world-context')).toBeVisible();
};

const take = async (page, name) => {
    await button(page, 'Взять: ' + name).click();
    await expect(inventory(page, name)).toBeVisible();
};

const prepareShelter = async (page, host) => {
    await clickEquipmentAction(page, 'Экипировать топор');
    await openInventory(page);
    await take(page, bottle);
    await walk(page, [-63, 0]);
    await take(page, ration);
    await walk(page, [-60.25, 0]);
    const crate = page.getByRole('region', { name: workshopCrate.name });
    await button(crate, 'Взять: Бинт').click();
    await expect(page.locator('#inventory-select')).toHaveAttribute(
        'data-item-id',
        workshopCrate.stock.itemId,
    );
    await take(page, tablet);
    await useSupply(page, ration, 'Положить в ящик');
    await expect(button(crate, 'Взять: ' + ration)).toBeVisible();
    await walk(page, [-60, 4.25]);
    await interact(page, workshopWindow.position);
    await button(page, 'Открыть окно').click();
    await expect(page.locator('canvas')).toHaveAttribute('data-obstacles', /passesShots/);
    await walk(page, [-63, 2.5]);
    await host.until(12.1);
    await expect(page.locator('#daylight-label')).toContainText('Ночь');
    await interact(page, sleepingBag.position);
    await button(page, 'Спать').click();
    await expect(page.locator('#rest-status')).toHaveText('Вы выспались.', { timeout: 35000 });
};

const escape = async page => {
    await useSupply(page, bottle, 'Пить');
    await walk(page, [-65, -2.875]);
    const canvas = page.locator('canvas');
    await interact(page, workshopDoor.position);
    await button(page, 'Закрыть дверь').click();
    await expect(canvas).toHaveAttribute('data-obstacles', /workshop-door/);
    await interact(page, workshopDoor.position);
    await page.getByRole('button', { name: /Установить баррикаду/ }).click();
    await expect(page.locator('#world-context')).toBeHidden();
    await interact(page, workshopDoor.position);
    await expect(page.locator('#world-context')).toContainText(/Баррикада [1-5]\/6/, {
        timeout: 10000,
    });
    await page.keyboard.press('Escape');
    await walk(page, [-60, 4.25]);
    await interact(page, workshopWindow.position);
    await button(page, 'Перелезть наружу').click();
    const status = page.getByRole('status');
    await expect(status).toHaveAttribute('data-y-meters', '6.25');
    await walk(page, [-55, 7], [-55, -1], [-55, -8], [-65, -7]);
    await expect(page.locator('#bleeding-label')).toHaveText('Кровотечение: есть');
    await page.keyboard.press('f');
    const tick = Number(await status.getAttribute('data-tick'));
    await expect
        .poll(async () => Number(await status.getAttribute('data-tick')))
        .toBeGreaterThan(tick + 24);
    await page.keyboard.press('f');
    await expect(canvas).not.toHaveAttribute('data-zombies', new RegExp(pursuer));
    await clickGameAction(page, page.locator('#use-bandage'));
    await expect(page.locator('#bleeding-label')).toHaveText('Кровотечение: нет');
    await openInventory(page);
};

const fillRain = async page => {
    await walk(page, [-66, -7]);
    await inventory(page, empty).first().press('Shift+F10');
    await page.getByRole('menuitem', { name: /^Набрать из бочки/ }).click();
    await expect(inventory(page, rain)).toBeVisible();
};

const toGarden = async page => {
    await walk(
        page,
        [-55, -7],
        ...[2, 11, 20, 29, 38, 47, 56].map(y => [-55, y]),
        [-57, 64],
        [-57, 70],
    );
};

const waterGarden = async page => {
    await expect(page.locator('#garden-status')).toContainText('нужна вода из бочки или родника');
    await useSupply(page, rain, 'Полить грядку');
    await expect(page.locator('#garden-status')).toContainText('почва влажная');
};

const shop = async page => {
    await walk(
        page,
        [-57, 62],
        [-57, 54],
        ...[-46, -35, -24, -13, -2, 9, 20, 31, 42, 53, 64].map(x => [x, 54]),
        [64, 63],
        [64, 65.25],
    );
    await take(page, bottle);
    await take(page, ration);
    await take(page, 'Яблоко');
    await walk(
        page,
        [64, 56],
        [64, 54],
        [74, 54],
        ...[45, 36, 27, 18, 9, 0, -10].map(y => [74, y]),
        ...[63, 52, 41, 30, 19, 8, -3, -14, -25, -36, -47, -58, -62].map(x => [x, -10]),
        [-62, -2],
        [-64, -2],
    );
};

const checkTap = async page => {
    await inventory(page, empty).first().press('Shift+F10');
    const fill = menu(page, 'Наполнить из крана');
    await expect(fill).toBeDisabled();
    await expect(fill).toHaveAccessibleDescription('Водопровод отключён.');
    await page.keyboard.press('Escape');
};

const cook = async page => {
    await walk(page, [-65.5, 1]);
    await inventory(page, 'Яблоко').press('Shift+F10');
    await menu(page, 'Сварить яблочную похлёбку').click();
    await menu(page, 'Потратить яблоко, воду и заряд горелки').click();
    await expect(inventory(page, 'Яблочная похлёбка')).toBeVisible({ timeout: 10000 });
    await useSupply(page, 'Яблочная похлёбка', 'Съесть');
    await expect(inventory(page, empty)).toHaveCount(2);
    await expect(page.locator('#hunger-status')).toBeHidden();
};

const drinkRain = async page => {
    await walk(page, [-62, -2], [-62, -7]);
    await fillRain(page);
    await inventory(page, rain).press('Shift+F10');
    await menu(page, 'Подготовить воду').click();
    await menu(page, 'Потратить одну таблетку').click();
    await expect(inventory(page, tablet)).toHaveCount(0);
    await useSupply(page, bottle, 'Пить');
    await expect(page.locator('#thirst-status')).toBeHidden();
};

const checkpoint = path => {
    const store = new SoloWorldStore(path);
    try {
        const {
            initialWorldTimeMs: worldTimeMs,
            initialNeeds: needs,
            initialCombat: combat,
            initialWorkshop: workshop,
            initialItemLocations: locations,
            waterConnectedAtMs: connectedAtMs,
        } = store;
        return {
            world: store.initialWorld,
            worldTimeMs,
            needs,
            combat,
            workshop,
            locations,
            tap: isTapRunning({ worldTimeMs, connectedAtMs }),
            powerCutoffMs: store.powerCutoffMs,
            rain: store.initialRainCollector,
            pursuerHealth: store.initialZombieHealth.get(pursuer),
        };
    } finally {
        store.close();
    }
};

const verifyEnd = saved => {
    expect(saved.worldTimeMs).toBeGreaterThanOrEqual(72 * hour);
    expect(saved.tap).toBe(false);
    expect(saved.powerCutoffMs).toBe(36 * hour);
    expect(saved.workshop).toMatchObject({
        doorOpen: false,
        windowOpen: true,
        windowRevision: 2,
        burnerFuel: 0,
    });
    // The enemy can land a different number of hits before the window escape.
    // The full workshop, including exact damage, must survive the restart below.
    expect(saved.workshop.doorHealth).toBeGreaterThan(0);
    expect(saved.workshop.doorHealth).toBeLessThanOrEqual(workshopDoor.maxHealth);
    expect(saved.workshop.barricadeHealth).toBeLessThan(workshopDoor.barricadeHealth);
    expect(saved.pursuerHealth).toBe(0);
    expect(saved.combat.health).toBeGreaterThan(0);
    expect(saved.combat).toMatchObject({
        bleedingTicks: 0,
        firstAidXp: 1,
        wounds: [{ area: 'arm', status: 'bandaged' }],
    });
    const crate = saved.locations.filter(
        location => location.type === 'storage' && location.storageId === workshopCrate.id,
    );
    expect(crate.map(location => location.item.itemId).sort()).toEqual(
        [workshopCrate.cloth.itemId, workshopRation.itemId].sort(),
    );
    const locationOf = id => saved.locations.find(location => location.item.itemId === id);
    expect(locationOf(workshopCrate.tablet.itemId)?.type).toBe('consumed');
    expect(locationOf(groceryApple.itemId)).toMatchObject({
        type: 'consumed',
        item: { kind: 'stew' },
    });
    expect(locationOf(groceryApple.itemId).item.harvestedAtWorldMs).toBeGreaterThan(
        saved.powerCutoffMs,
    );
    const tomato = locationOf(garden.seeds.itemId);
    expect(tomato).toMatchObject({ type: 'container', item: { kind: 'tomato' } });
    expect(tomato.item.harvestedAtWorldMs).toBeLessThan(64 * hour);
};

test.describe.configure({ timeout: 18 * 60 * 1000 });

test('survive three days and a breach attempt, cook, harvest and resume the same save', async ({
    page,
}) => {
    page.setDefaultTimeout(12000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-three-days-'));
    const path = join(directory, 'survival.sqlite');
    const store = new SoloWorldStore(path);
    store.saveCombat(
        store.initialCombat,
        undefined,
        workshopWater.item.position,
        undefined,
        undefined,
        new Map([[pursuer, { xMeters: -65, yMeters: -8.65 }]]),
    );
    store.close();
    let host;
    try {
        host = await startSurvival(page, path, { wound: true });
        await prepareShelter(page, host);
        await escape(page);
        await fillRain(page);
        await toGarden(page);
        await take(page, 'Семена томата');
        await useSupply(page, 'Семена томата', 'Посадить томат');
        await waterGarden(page);

        await host.until(32);
        await shop(page);
        await host.until(37);
        await checkTap(page);
        await cook(page);
        await drinkRain(page);
        await fillRain(page);
        await toGarden(page);
        await host.until(44.5);
        await waterGarden(page);

        await host.until(60);
        await useSupply(page, ration, 'Съесть');
        await host.until(63);
        const harvest = button(page, 'Собрать томат');
        await harvest.click();
        await expect(inventory(page, 'Томат')).toHaveCount(1);
        await expect(page.locator('#garden-status')).toContainText(
            'полейте куст для нового урожая',
        );
        await host.until(72);
        const last = await host.hold(true);
        await host.stop();
        const saved = checkpoint(path);
        verifyEnd(saved);
        expect(saved.worldTimeMs).toBe(last.worldTimeMs);
        expect(saved.needs).toEqual(last.needs);

        host = await startSurvival(page, path, { held: true, wound: true });
        const restored = await host.hold(true);
        expect(restored).toEqual(last);
        await expect(page.locator('#world-time')).toHaveAttribute(
            'data-world-ms',
            String(last.worldTimeMs),
        );
        await host.hold(false);
        await openInventory(page);
        await expect(inventory(page, 'Томат')).toHaveCount(1);
        await expect(page.locator('#garden-status')).toContainText(
            'полейте куст для нового урожая',
        );
        await expect(harvest).toBeHidden();
        await expect(page.locator('#health')).toHaveJSProperty('value', saved.combat.health);
        await expect(page.locator('#bleeding-label')).toHaveText('Кровотечение: нет');
        await button(page, 'Здоровье (H)').click();
        await expect(page.locator('#panel-wounds li')).toHaveText(['Рука · перевязано']);
        const after = await host.hold(true);
        await host.stop();
        expect(checkpoint(path)).toEqual({
            ...saved,
            worldTimeMs: after.worldTimeMs,
            needs: after.needs,
        });
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
