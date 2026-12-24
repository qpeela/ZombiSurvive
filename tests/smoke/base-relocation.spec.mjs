import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood } from '@zombi-survive/content';
import { transferWeapon } from '@zombi-survive/simulation';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

const [mill, farm] = baseSites;
const siteId = mill.id;
const plank = (time, index) => ({
    kind: 'plank',
    itemId: `deadwood:restock:${time}:plank:${index}`,
});
const seedBase = path => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const equipment = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const deck = [1, 2].map(index => ({ type: 'foundation', siteId, item: plank(3000, index) }));
    const gate = { type: 'gate', siteId, isOpen: false, revision: 2, item: plank(6000, 1) };
    const wall = (sectionId, item) => ({ type: 'wall', siteId, sectionId, item });
    seed.saveCombat(
        seed.initialCombat,
        [
            ...equipment,
            ...deck,
            gate,
            wall('south-0', plank(6000, 2)),
            wall('south-2', plank(deadwood.restockMs, 1)),
            wall('east-1', { ...plank(deadwood.restockMs, 2), durability: 1 }),
        ],
        { xMeters: -61, yMeters: 53 },
        undefined,
        undefined,
        undefined,
        { worldTimeMs: 8 * hour, restocks: new Map([[deadwood.id, deadwood.restockMs]]) },
    );
    seed.close();
};

const inspect = async (page, position) => {
    await aimWorld({ page, position });
    await page.locator('#game').press('e');
    await expect(page.locator('#world-context')).toBeVisible();
};
const button = (page, name) => page.getByRole('button', { name, exact: true });
const refund = (page, part) => button(page, `Разобрать ${part} · +1 доска`);
const personalMarkers = page =>
    page.evaluate(() =>
        Object.entries(localStorage)
            .filter(([key]) => key.startsWith('zombi-map-v1:') && key.includes(':marker:'))
            .map(([key, value]) => ({ key, ...JSON.parse(value) })),
    );

test('dismantle in two tabs, make room for the deck and carry the boards to the farm', async ({
    page,
    context,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-move-base-'));
    const path = join(directory, 'world.sqlite');
    seedBase(path);
    const canvas = page.locator('canvas');
    const reason = page.locator('#world-context-reason');
    const menu = page.locator('#world-context');
    const boards = page.getByRole('button', { name: /^Переместить: Доска/ });
    const selected = page.locator('#world-context-target');
    let host;

    try {
        host = await startSurvival(page, path, { fast: true });
        const other = await context.newPage();
        await other.goto(page.url());
        for (const tab of [page, other]) {
            await expect(tab.locator('canvas')).toHaveAttribute('data-obstacles', /"id":"south-1"/);
            await inspect(tab, mill.position);
            await expect(refund(tab, 'калитку')).toBeEnabled();
        }
        await host.hold(true);
        await Promise.all([page, other].map(tab => refund(tab, 'калитку').click()));
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"south-1"/);
        await host.hold(false);
        for (const tab of [page, other]) {
            await expect(tab.locator('#world-context')).toBeHidden();
            await expect(tab.locator('canvas')).not.toHaveAttribute(
                'data-obstacles',
                /"id":"south-1"/,
            );
        }
        await other.locator('#game').press('m');
        const homePin = button(other, 'Показать вход в дом');
        const guide = other.locator('#map-home-guide');
        await homePin.click();
        await expect(guide).toHaveText('↑ Север · 1 м');
        await other.getByLabel('Название метки').fill('Дом');
        await button(other, 'Поставить метку').click();
        const markers = await personalMarkers(other);
        expect(markers).toMatchObject([{ label: 'Дом', ...mill.position }]);

        await inspect(page, mill.position);
        await expect(refund(page, 'основание')).toBeDisabled();
        await expect(reason).toContainText('разберите все стены');
        await page.keyboard.press('Escape');
        await walk(page, [-63, 53]);
        await expect(guide).toHaveText(/^↗ Северо-восток · 2,[23] м$/);
        const bearing = other.getByLabel('Ориентир похода');
        const arrow = other.locator('#hike-arrow');
        await expect(bearing.locator('option')).toHaveText([
            'Без ориентира',
            'Дом · Вход',
            'Метка · Дом',
        ]);
        await bearing.selectOption({ label: 'Дом · Вход' });
        await other.keyboard.press('Escape');
        await expect(arrow).toHaveAccessibleName('Дом · Вход · ↗ Северо-восток');
        await inspect(page, { xMeters: -63, yMeters: 52 });
        await refund(page, 'стену').click();
        await expect(canvas).not.toHaveAttribute('data-obstacles', /"id":"south-0"/);
        await walk(page, [-63, 51], [-59, 51]);
        await inspect(page, { xMeters: -58, yMeters: 51 });
        await expect(selected).toContainText('Прочность 1/4');
        await button(page, 'Разобрать стену · без возврата').click();
        await expect(canvas).not.toHaveAttribute('data-obstacles', /"id":"east-1"/);
        await inspect(page, { xMeters: -59, yMeters: 52 });
        await refund(page, 'стену').click();
        await expect(canvas).not.toHaveAttribute('data-obstacles', /"id":"south-2"/);
        await walk(page, [-61, 51]);
        await expect(arrow).toBeHidden();
        await other.locator('#game').press('m');
        await expect(bearing).toHaveValue('');
        await homePin.click();
        await expect(guide).toBeVisible();
        await inspect(page, mill.position);
        await expect(refund(page, 'основание')).toBeDisabled();
        await expect(reason).toContainText('250 г');
        await page.screenshot({ path: testInfo.outputPath('full-pack.png') });
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(boards).toHaveCount(3);
        await expect(page.locator('#inventory-message')).toContainText('1850 / 2000 г');
        const discard = async () => {
            await boards.first().press('Shift+F10');
            await page.getByRole('menuitem', { name: 'Выбросить доску' }).click();
        };
        await discard();
        await page.getByRole('menuitem', { name: 'Отмена' }).click();
        await expect(boards).toHaveCount(3);
        await discard();
        await page.getByRole('menuitem', { name: 'Выбросить 1 доску безвозвратно' }).click();
        await expect(boards).toHaveCount(2);
        await page.locator('#toggle-inventory').click();
        await inspect(page, mill.position);
        await refund(page, 'основание').click();
        await expect(menu).toBeHidden();
        await expect(canvas).toHaveAttribute('data-base-site', 'sawmill-site:stake');
        await expect(homePin).toBeHidden();
        await expect(button(other, 'Дом')).toBeHidden();
        await expect(guide).toBeHidden();
        await expect(bearing.locator('option')).toHaveText(['Без ориентира', 'Метка · Дом']);
        await expect(other.getByLabel('Название метки')).toHaveValue('Дом');
        await other.close();
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        saved.close();
        const wood = saved.initialItemLocations.filter(row => row.item.kind === 'plank');
        expect(wood.filter(row => row.type === 'consumed')).toHaveLength(3);
        expect(wood.filter(row => row.type === 'container')).toHaveLength(3);
        expect(saved.initialLootRestocks.get(deadwood.id)).toBe(deadwood.restockMs);
        host = await startSurvival(page, path, { held: true, fast: true });
        expect((await host.hold(false)).worldTimeMs).toBe(saved.initialWorldTimeMs);
        await walk(page, [-61, 53]);
        const road = [52, 61, 70, 79, 88, 97, 106, 115, 124, 130].map(y => [-54, y]);
        await walk(page, ...road, [-48, 140]);
        await inspect(page, farm.position);
        await button(page, 'Осмотреть площадку').click();
        await button(page, 'Уложить основание').click();
        await expect(canvas).toHaveAttribute('data-base-site', 'farmstead-site:foundation');
        await page.locator('#game').press('m');
        const pin = button(page, 'Показать вход в дом');
        await expect(pin).toBeVisible();
        await page.getByLabel('Личные метки').selectOption({ label: 'Дом' });
        await expect(pin).toBeHidden();
        await button(page, 'Дом').click();
        await expect(pin).toBeVisible();
        await expect(page.locator('#map-home-guide')).toHaveText('↑ Север · 1 м');
        const farmBearing = page.getByLabel('Ориентир похода');
        await expect(farmBearing).toHaveValue('');
        await farmBearing.selectOption({ label: 'Метка · Дом' });
        expect(await personalMarkers(page)).toEqual(markers);
        await page.keyboard.press('Escape');
        await expect(page.locator('#hike-arrow')).toHaveAccessibleName('Метка · Дом · ↑ Север');
        await inspect(page, farm.position);
        await button(page, 'Поставить калитку · 1 доска').click();
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"south-1"/);
        await walk(page, [-54, 148], [-54, 157], [-54, 163]);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await page.locator('#game').press('m');
        await farmBearing.selectOption({ label: 'Дом · Вход' });
        await page.keyboard.press('Escape');
        const homeArrow = page.locator('#hike-arrow');
        await expect(homeArrow).toHaveAccessibleName('Дом · Вход · ↑ Север');
        // The farm is east of the road. The old entrance at the mill is west of it.
        await expect(homeArrow.locator('svg')).toHaveCSS('rotate', /^-7[56](\.\d+)?deg$/);
        await page.screenshot({ path: testInfo.outputPath('farm-bearing.png') });
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(homeArrow).toBeHidden();
        await walk(page, [-54, 154], [-54, 145], [-54, 136], ...road.toReversed(), [-61, 53]);
        await expect(canvas).toHaveAttribute('data-base-site', 'sawmill-site:stake');
        // Both neighbouring chunks are loaded. Only the farm entrance should block movement.
        const barriers = await canvas.evaluate(element =>
            JSON.parse(element.dataset.obstacles).filter(row => row.fenceSection),
        );
        expect(barriers).toMatchObject([{ id: 'south-1', position: farm.position }]);
        await walk(page, [-61, 51], [-63, 51], [-63, 53]);
        await host.stop();
        const moved = new SoloWorldStore(path);
        moved.close();
        const installed = moved.initialItemLocations.filter(row => 'siteId' in row);
        expect(installed).toHaveLength(3);
        expect(installed.every(row => row.siteId === farm.id)).toBe(true);
        expect(installed.map(row => row.item.itemId).sort()).toEqual(
            wood
                .filter(row => row.type === 'container')
                .map(row => row.item.itemId)
                .sort(),
        );
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
