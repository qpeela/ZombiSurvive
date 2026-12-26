import { expect, test } from '@playwright/test';
import {
    deadwood,
    fireTower,
    groceryApple,
    groceryCrate,
    supplyChest,
    towerCache,
    workshopRation,
    workshopWater,
} from '@zombi-survive/content';
import { copyItem } from '@zombi-survive/domain';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { farm, walkFromSpawn } from '../fixtures/base-journey.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const { position } = towerCache;
const approach = [position.xMeters + 1, position.yMeters];
const trail = [...fireTower.fromFarmstead, ...fireTower.approach.slice(1, -1)].map(point => [
    point.xMeters,
    point.yMeters,
]);
const water = { ...copyItem(workshopWater.item), revision: 4, isRainwater: true };
const apple = { ...copyItem(groceryApple), harvestedAtWorldMs: 13 * hour };
const clean = copyItem(groceryCrate.stock[1]);
const plank = (batch, index) => ({
    kind: 'plank',
    itemId: `deadwood:restock:${batch}:plank:${index}`,
});

// Day two, 08:00. Leave clean water and the heavy tools at home. No edits after starting.
const prepareTrip = path => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const carried = (item, column, row) => ({
        type: 'container',
        playerId,
        item,
        cell: { column, row },
    });
    const home = item => ({ type: 'storage', storageId: supplyChest.id, item });
    const supplies = [
        ...seed.initialItemLocations,
        ...['-1,0', '1,1'].flatMap(chunkLootForKey).map(initialChunkLootLocation),
    ].map(row => {
        if (row.type === 'container' && ['axe', 'crowbar'].includes(row.item.kind))
            return home(row.item);
        if (row.item.itemId === clean.itemId) return home(clean);
        if (row.item.itemId === water.itemId) return carried(water, 0, 2);
        if (row.item.itemId === apple.itemId) return carried(apple, 1, 2);
        if (row.item.itemId === workshopRation.itemId)
            return carried(copyItem(workshopRation), 2, 2);

        return row;
    });
    const locations = [
        ...supplies,
        ...[1, 2].map(index => ({ type: 'foundation', siteId: farm.id, item: plank(3000, index) })),
        ...[1, 2].map(index => ({
            type: 'chest',
            siteId: farm.id,
            slot: 'west',
            item: plank(6000, index),
        })),
        carried(plank(9000, 1), 0, 0),
        carried(plank(9000, 2), 2, 0),
    ];
    try {
        seed.saveCombat(
            seed.initialCombat,
            locations,
            { xMeters: approach[0], yMeters: approach[1] },
            undefined,
            undefined,
            undefined,
            { worldTimeMs: 24 * hour, restocks: new Map([[deadwood.id, 9000]]) },
        );
    } finally {
        seed.close();
    }
};

const checkSave = (path, retrieved) => {
    const saved = new SoloWorldStore(path);
    saved.close();
    const rows = saved.initialItemLocations;
    const only = item => rows.filter(row => row.item.itemId === item.itemId);
    for (const index of [1, 2])
        expect(only(plank(9000, index))).toEqual([
            { type: 'tower-cache', siteId: fireTower.id, item: plank(9000, index) },
        ]);
    expect(only(clean)).toEqual([{ type: 'storage', storageId: supplyChest.id, item: clean }]);
    for (const item of [water, apple]) {
        if (retrieved) expect(only(item)).toMatchObject([{ type: 'container', item }]);
        else expect(only(item)).toEqual([{ type: 'storage', storageId: towerCache.id, item }]);
    }

    return saved;
};

test('a full tower cache survives a trip home, restart and death with both supplies intact', async ({
    page,
}, testInfo) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('trail.sqlite');
    prepareTrip(path);
    const cache = page.locator('[data-storage-id="' + towerCache.id + '"]');
    const chest = page.locator('[data-storage-id="' + supplyChest.id + '"]');
    const action = 'Положить в тайник';
    const store = page.getByRole('menuitem', { name: action });
    const closePack = () => page.locator('#toggle-inventory').click();
    let host = await startSurvival(page, path, { stepped: true });
    try {
        const first = baseControls(page, host);
        await host.advance();
        await first.act({
            position,
            name: 'Собрать тайник · 2 доски (500 г)',
            after: 'build-tower-cache',
        });
        await expect(cache).toContainText('Занято 0 из 2');
        await openInventory(page);
        await expect(first.pack('Доска')).toHaveCount(0);
        await expect(page.locator('#inventory-message')).toContainText('780 / 2000 г');
        await first.pack('Нож').press('Shift+F10');
        await expect(store).toHaveCount(0);
        await page.keyboard.press('Escape');
        await first.use({ item: 'Техническая вода', action, after: 'store-in-cache' });
        await first.use({ item: 'Яблоко', action, after: 'store-in-cache' });
        await expect(cache).toContainText('Занято 2 из 2');
        await expect(cache).toContainText('Яблоко · свежее');
        await openInventory(page);
        await first.pack('Готовый паёк').press('Shift+F10');
        await expect(store).toBeDisabled();
        await expect(store).toHaveAccessibleDescription('Тайник заполнен.');
        await page.screenshot({ path: testInfo.outputPath('full-cache.png') });
        await page.keyboard.press('Escape');
        await closePack();
        await first.walk(...trail.toReversed(), [-49, 137]);
        await expect(first.canvas).not.toHaveAttribute('data-world-chunks', /"chunkX":-3/);
        await expect(cache).toHaveCount(0);
        await expect(chest).toContainText('Занято 3 из 4');
        await expect(first.button('Взять: Бутылка воды')).toHaveAttribute(
            'data-item-id',
            clean.itemId,
        );
        await host.until(25.25);
        await host.stop();
        const away = checkSave(path, false);
        expect(away.initialWorldTimeMs).toBe(25.25 * hour);

        host = await startSurvival(page, path, { stepped: true });
        const next = baseControls(page, host);
        expect((await host.hold(true)).worldTimeMs).toBe(away.initialWorldTimeMs);
        await host.advance();
        await next.walk([-48, 140], [-40, 142], [-40, 150]);
        await host.advance({ ticks: 240 });
        await expect(page.locator('#death-screen')).toBeVisible();
        await next.button('Возродиться').click();
        await host.advance({ after: 'respawn-player', ticks: 2 });
        await expect(page.locator('#health')).toHaveAttribute('data-life-revision', '1');
        await expect(page.locator('#inventory')).toHaveText('Контейнер: предметов 0');
        await walkFromSpawn(next, farm);
        await next.walk(...trail, approach);
        await expect(cache).toContainText('Яблоко · испорчено');
        await expect(chest).toHaveCount(0);
        await next.inspect(position);
        await next.button('Открыть тайник').click();
        await expect(cache).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('return.png') });
        for (const name of ['Техническая вода', 'Яблоко']) {
            await next.button('Взять: ' + name).click();
            await host.advance({ after: 'take-from-cache' });
        }
        await expect(cache).toContainText('Занято 0 из 2');
        await openInventory(page);
        await expect(next.pack('Техническая вода')).toHaveAttribute('data-item-id', water.itemId);
        await expect(next.pack('Яблоко')).toHaveAttribute('data-item-id', apple.itemId);
        await expect(page.locator('#inventory-message')).toContainText('200 / 2000 г');
        await host.stop('SIGKILL');
        const final = checkSave(path, true);
        expect(final.initialWorld.worldId).toBe(away.initialWorld.worldId);
        expect(
            final.initialItemLocations.filter(row => row.item.itemId === workshopRation.itemId),
        ).toMatchObject([{ type: 'corpse' }]);
    } finally {
        await host.stop();
    }
});

test('the marked spot explains the missing boards before building', async ({ page }, testInfo) => {
    const path = testInfo.outputPath('no-boards.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition({ xMeters: approach[0], yMeters: approach[1] }, 20 * hour);
    seed.close();
    const host = await startSurvival(page, path, { stepped: true });
    try {
        const { inspect, button, canvas } = baseControls(page, host);
        await host.advance();
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await page.locator('#game').press('l');
        await inspect(position);
        await expect(button(/Собрать тайник/)).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('нужны 2 доски');
        await expect(page.locator('[data-storage-id="' + towerCache.id + '"]')).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath('empty-site.png') });
    } finally {
        await host.stop();
    }
});

test('a heavy pack leaves the bottle in the cache until the axe is equipped', async ({
    page,
}, testInfo) => {
    const path = testInfo.outputPath('heavy.sqlite');
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const supplies = chunkLootForKey('-1,0').map(item => {
        if (item.itemId === workshopWater.item.itemId)
            return { type: 'storage', storageId: towerCache.id, item: copyItem(item) };
        if (item.itemId === workshopRation.itemId)
            return {
                type: 'container',
                playerId,
                cell: { column: 0, row: 0 },
                item: copyItem(item),
            };
        return initialChunkLootLocation(item);
    });
    try {
        seed.saveCombat(
            seed.initialCombat,
            [
                ...seed.initialItemLocations,
                ...supplies,
                ...[1, 2].map(index => ({
                    type: 'tower-cache',
                    siteId: fireTower.id,
                    item: plank(3000, index),
                })),
            ],
            { xMeters: approach[0], yMeters: approach[1] },
            undefined,
            undefined,
            undefined,
            { worldTimeMs: hour, restocks: new Map([[deadwood.id, 3000]]) },
        );
    } finally {
        seed.close();
    }
    const host = await startSurvival(page, path, { stepped: true });
    try {
        const { button, equip, pack, use } = baseControls(page, host);
        await host.advance();
        const take = button('Взять: Бутылка воды');
        await openInventory(page);
        await expect(page.locator('#inventory-message')).toContainText('1980 / 2000 г');
        await expect(take).toBeDisabled();
        await expect(page.locator('[data-storage-id="' + towerCache.id + '"]')).toContainText(
            'превышена допустимая масса',
        );
        await page.locator('#toggle-inventory').click();
        await equip('Экипировать топор');
        await take.click();
        await host.advance({ after: 'take-from-cache' });
        await openInventory(page);
        await expect(pack('Бутылка воды')).toHaveAttribute('data-item-id', water.itemId);
        await use({ item: 'Бутылка воды', action: 'Пить', after: 'drink-water' });
        await openInventory(page);
        await expect(pack('Пустая бутылка')).toHaveAttribute('data-item-id', water.itemId);
        await pack('Пустая бутылка').press('Shift+F10');
        await expect(page.getByRole('menuitem', { name: 'Положить в тайник' })).toHaveCount(0);
        await expect(page.getByRole('menuitem', { name: 'Пить', exact: true })).toBeDisabled();
    } finally {
        await host.stop();
    }
});
