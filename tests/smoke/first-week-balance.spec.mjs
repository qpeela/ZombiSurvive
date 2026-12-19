import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import {
    deadwood,
    farmstead,
    hungerSettings,
    thirstSettings,
    workshopCrate,
    workshopHearth,
    workshopRation,
    workshopWater,
} from '@zombi-survive/content';
import { rainStockAt, staminaEffectsFromNeeds } from '@zombi-survive/simulation';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const empty = 'Пустая бутылка';
const water = 'Бутылка воды';
const raw = 'Техническая вода';
const soup = 'Картофельная похлёбка';
const hearth = [-58, -10];
const barrel = [-66, -7];
const wood = [-54, 29];
const yard = [-8, 1, 10, 19].map(y => [-54, y]);
const street = [
    [-54, 38],
    [-54, 47],
    [-54, 56],
    [-57, 64],
    [-57, 70],
];
const pathToGarden = [...yard, wood, ...street];
const spring = [
    [-53, 79],
    [-55, 87],
    [-51, 96],
    [-51, 102],
];
const field = [
    [-54, 111],
    [-54, 120],
    [-54, 126],
];
const items = (page, name) =>
    page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });

const interact = async (page, target, action) => {
    await aimWorld({ page, position: target.position });
    await page.locator('#game').press('e');
    await expect(page.locator('#world-context-target')).toContainText(target.name);
    await page.getByRole('button', { name: action }).click();
};

const harvestRows = async page => {
    const [north, south] = farmstead.rows;
    await interact(page, north, 'Собрать картофель');
    await expect(items(page, 'Картофель ·')).toHaveCount(1);
    await walk(page, [-54, 129]);
    await interact(page, south, 'Собрать картофель');
    const potatoes = items(page, 'Картофель ·');
    await expect(potatoes).toHaveCount(2);
    const ids = await potatoes.evaluateAll(buttons => buttons.map(button => button.dataset.itemId));
    await walk(page, ...field.toReversed(), spring.at(-1));

    return ids;
};

const toWood = page => walk(page, ...spring.slice(0, -1).reverse(), ...street.toReversed(), wood);
const gatherAndLight = async page => {
    await interact(page, deadwood, 'Заготовить дрова');
    await expect(items(page, 'Связка дров')).toHaveCount(1);
    await walk(page, ...yard.toReversed(), hearth);
    await interact(page, workshopHearth, 'Разжечь очаг · 1 связка');
    await expect(page.locator('#hearth-status')).toContainText('Очаг греет');
    await expect(items(page, 'Связка дров')).toHaveCount(0);
};
const drawRain = async (page, stock) => {
    await walk(page, barrel);
    await useSupply(page, empty, 'Набрать из бочки · ' + stock + '/4');
    await expect(items(page, raw)).toHaveCount(1);
};
const boil = async page => {
    await walk(page, hearth);
    await useSupply(page, raw, 'Вскипятить на очаге');
    await expect(items(page, water)).toHaveCount(1);
};
const cook = async (page, stock) => {
    await drawRain(page, stock);
    await boil(page);
    const tuber = items(page, 'Картофель ·').first();
    const id = await tuber.getAttribute('data-item-id');
    await tuber.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Сварить картофельную похлёбку' }).click();
    await page
        .getByRole('menuitem', { name: 'Потратить картофелину и порцию питьевой воды' })
        .click();
    await expect(items(page, soup)).toHaveAttribute('data-item-id', id);
    await expect(items(page, empty)).toHaveCount(1);
};
const irrigate = async page => {
    await useSupply(page, raw, 'Полить грядку');
    await expect(page.locator('#garden-status')).toContainText('почва влажная');
};

const checkWeek = ({ path, worldId, playerId, needs }) => {
    const end = new SoloWorldStore(path);
    try {
        expect(end.initialWorld).toMatchObject({ worldId, playerId });
        expect(end.initialWorldTimeMs).toBe(168 * hour);
        expect(end.initialNeeds).toEqual(needs);
        expect(end.initialCombat.health).toBe(100);
        expect(end.initialCombat.lifeRevision ?? 0).toBe(0);
        expect(staminaEffectsFromNeeds(needs)).toMatchObject({
            isRecoverySlowed: false,
            isDrainIncreased: false,
        });
        const locations = end.initialItemLocations;
        const spent = locations.filter(location => location.type === 'consumed');
        const consumed = kind => spent.filter(({ item }) => item.kind === kind);
        expect(consumed('ration')).toMatchObject([{ item: { itemId: workshopRation.itemId } }]);
        expect(consumed('tomato')).toHaveLength(2);
        expect(consumed('firewood')).toHaveLength(5);
        // Only the most recent consumed stew from each row survives the next harvest.
        expect(consumed('potato-stew')).toHaveLength(2);
        expect(
            locations.find(({ item }) => item.itemId === workshopCrate.tablet.itemId)?.type,
        ).toBe('storage');
        expect(end.initialWorkshop.burnerFuel ?? 1).toBe(1);
        // 13 refills, 9 boils, 4 meals and 4 irrigations. Drinking leaves the revision intact.
        expect(
            locations.find(({ item }) => item.itemId === workshopWater.item.itemId),
        ).toMatchObject({
            type: 'container',
            playerId,
            item: { servings: 0, revision: 30 },
        });
    } finally {
        end.close();
    }
};

test('one week from the workshop on one ration, two harvests and one reusable bottle', async ({
    page,
}) => {
    test.setTimeout(600_000);
    page.setDefaultTimeout(10_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-week-'));
    const path = join(directory, 'survival.sqlite');
    const seed = new SoloWorldStore(path);
    const { worldId, playerId } = seed.initialWorld;
    seed.savePosition(workshopWater.item.position);
    seed.close();
    const drink = () => useSupply(page, water, 'Пить');
    const eat = name => useSupply(page, name, 'Съесть');
    const pick = page.getByRole('button', { name: 'Собрать томат' });
    const hunger = page.locator('#hunger-status');
    const thirst = page.locator('#thirst-status');
    const penalty = 'Спринт быстрее тратит выносливость';
    const slow = 'Выносливость восстанавливается медленнее';
    let host;
    const at = async hours => {
        const before = await host.hold(true);
        expect(before.worldTimeMs).toBeLessThan(hours * hour);
        await host.until(hours);
        return host.hold(hours === 168);
    };
    const checkDay = async ({ hours, hungerHours, thirstHours }) => {
        const clock = await at(hours);
        const { hungerMs, thirstMs } = clock.needs;
        expect(clock.worldTimeMs).toBe(hours * hour);
        // Account for menu input between fixed checkpoints to the nearest game hour.
        expect(Math.round((hungerMs * hungerSettings.growthDivisor) / hour)).toBe(hungerHours);
        expect(Math.round((thirstMs * thirstSettings.growthDivisor) / hour)).toBe(thirstHours);

        return clock;
    };

    try {
        host = await startSurvival(page, path, { held: true, fast: true });
        await host.hold(false);
        await clickEquipmentAction(page, 'Экипировать топор');
        await openInventory(page);
        await page.getByRole('button', { name: 'Взять: Бутылка воды' }).click();
        await expect(items(page, water)).toBeVisible();
        await walk(page, [-63, 0]);
        await page.getByRole('button', { name: 'Взять: Готовый паёк' }).click();
        await expect(items(page, 'Готовый паёк')).toBeVisible();
        await walk(page, [-60, 0]);
        await useSupply(page, 'Лом', 'Положить в ящик');
        await walk(page, [-63, 0], [-65, -2]);
        await at(23);
        await drink();
        await checkDay({ hours: 24, hungerHours: 24, thirstHours: 1 });

        await items(page, empty).press('Shift+F10');
        await expect(
            page.getByRole('menuitem', { name: 'Наполнить из крана' }),
        ).toHaveAccessibleDescription('Водопровод отключён.');
        await page.keyboard.press('Escape');
        await drawRain(page, 4);
        await walk(page, ...pathToGarden);
        await page.getByRole('button', { name: 'Взять: Семена томата' }).click();
        await useSupply(page, 'Семена томата', 'Посадить томат');
        await irrigate(page);
        await at(30);
        await eat('Готовый паёк');
        await at(42);
        await walk(page, ...spring, ...field);
        const first = await harvestRows(page);
        await useSupply(page, empty, 'Набрать из родника');
        await toWood(page);
        await checkDay({ hours: 48, hungerHours: 18, thirstHours: 25 });

        await gatherAndLight(page);
        await boil(page);
        await drink();
        await cook(page, 4);
        await at(54);
        await eat(soup);
        await at(57);
        await drawRain(page, 4);
        await walk(page, ...pathToGarden);
        await irrigate(page);
        await walk(page, ...street.toReversed(), wood);
        await checkDay({ hours: 72, hungerHours: 18, thirstHours: 25 });

        await gatherAndLight(page);
        await drawRain(page, 4);
        await boil(page);
        await drink();
        await cook(page, 3);
        await drawRain(page, 2);
        await walk(page, ...pathToGarden);
        await at(78);
        await eat(soup);
        await pick.click();
        await expect(items(page, 'Томат')).toBeVisible();
        await irrigate(page);
        await at(87);
        await eat('Томат');
        await checkDay({ hours: 96, hungerHours: 9, thirstHours: 25 });

        await walk(page, ...spring, ...field);
        await expect(page.locator('#potato-status')).toContainText('Следующий урожай');
        await at(104);
        const second = await harvestRows(page);
        expect(new Set([...first, ...second]).size).toBe(4);
        await toWood(page);
        await at(109);
        await expect(thirst).toContainText(penalty);
        await gatherAndLight(page);
        await drawRain(page, 4);
        await boil(page);
        await drink();
        await expect(thirst).not.toContainText(penalty);
        await walk(page, ...yard, wood);
        await checkDay({ hours: 120, hungerHours: 33, thirstHours: 25 });

        await at(128);
        await expect(hunger).toContainText(slow);
        await gatherAndLight(page);
        await drawRain(page, 4);
        await boil(page);
        await drink();
        await cook(page, 3);
        await eat(soup);
        await expect(hunger).toBeHidden();
        await cook(page, 2);
        await drawRain(page, 1);
        await walk(page, ...pathToGarden);
        await irrigate(page);
        await walk(page, ...pathToGarden.toReversed(), barrel);
        await items(page, empty).press('Shift+F10');
        const refill = page.getByRole('menuitem', { name: 'Набрать из бочки · 0/4' });
        await expect(refill).toBeDisabled();
        await expect(refill).toHaveAccessibleDescription('В бочке нет полной порции.');
        await page.keyboard.press('Escape');
        await walk(page, ...pathToGarden, ...spring);
        await useSupply(page, empty, 'Набрать из родника');
        const dry = await host.hold(true);
        expect(dry.worldTimeMs).toBeLessThan(136 * hour);
        await host.stop();
        const saved = new SoloWorldStore(path);
        try {
            expect(saved.initialWorldTimeMs).toBe(dry.worldTimeMs);
            expect(rainStockAt(saved.initialRainCollector, dry.worldTimeMs)).toBe(0);
        } finally {
            saved.close();
        }
        host = await startSurvival(page, path, { held: true, fast: true });
        expect(await host.hold(true)).toEqual(dry);
        // The first step after joining publishes the inventory. No rain until hour 136.
        await host.until(136);
        await openInventory(page);
        await expect(items(page, raw)).toBeVisible();
        await at(138);
        await eat(soup);
        await toWood(page);
        await gatherAndLight(page);
        await boil(page);
        await checkDay({ hours: 144, hungerHours: 6, thirstHours: 25 });

        await at(148);
        await drink();
        await walk(page, ...pathToGarden);
        await at(153);
        await pick.click();
        await eat('Томат');
        const last = await checkDay({ hours: 168, hungerHours: 20, thirstHours: 25 });
        await expect(page.locator('#world-time')).toContainText('День 8 · 08:00');
        await expect(hunger).toHaveText(/^Голод: \d+%$/);
        await expect(thirst).toHaveText(/^Жажда: \d+%$/);
        await host.stop();
        checkWeek({ path, playerId, worldId, needs: last.needs });
        host = await startSurvival(page, path, { held: true });
        expect(await host.hold(true)).toEqual(last);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
