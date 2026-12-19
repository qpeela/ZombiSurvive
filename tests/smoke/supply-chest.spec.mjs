import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import {
    baseSites,
    deadwood,
    groceryApple,
    supplyChest,
    workshopCrate,
} from '@zombi-survive/content';
import { copyItem } from '@zombi-survive/domain';
import { transferWeapon } from '@zombi-survive/simulation';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const [site] = baseSites;
const [west, east] = site.chestSlots;
const pistol = {
    kind: 'pistol',
    itemId: 'pistol-v1:0:0',
    magazineCapacity: 8,
    rounds: 3,
    revision: 5,
};
const apple = { ...copyItem(groceryApple), harvestedAtWorldMs: 4 * hour };

const prepareDeck = path => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const pack = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const carried = (item, column, row) => ({
        type: 'container',
        playerId,
        item,
        cell: { column, row },
    });
    const board = (deadline, index) => ({
        kind: 'plank',
        itemId: `deadwood:restock:${deadline}:plank:${index}`,
    });
    const supplies = [
        ...pack,
        ...['-1,0', '1,1'].flatMap(chunkLootForKey).map(initialChunkLootLocation),
    ].map(row => {
        if (row.item.itemId === playerId + ':crowbar')
            return { type: 'storage', storageId: workshopCrate.id, item: row.item };
        if (row.item.itemId === apple.itemId) return carried(apple, 2, 1);
        if (row.item.itemId === pistol.itemId) return carried(pistol, 0, 2);
        if (row.item.itemId === 'ammo9mm-v1:0:0') return carried(copyItem(row.item), 3, 1);

        return row;
    });
    seed.saveCombat(
        seed.initialCombat,
        [
            ...supplies,
            ...[1, 2].map(index => ({
                type: 'foundation',
                siteId: site.id,
                item: board(3000, index),
            })),
            carried(board(6000, 1), 0, 0),
            carried(board(6000, 2), 2, 0),
        ],
        { xMeters: -61, yMeters: 50 },
        undefined,
        undefined,
        undefined,
        { worldTimeMs: 15 * hour, restocks: new Map([[deadwood.id, 6000]]) },
    );
    seed.close();
};

test('choose the western chest, store a loaded pistol and food, then return after midnight', async ({
    page,
}, testInfo) => {
    test.setTimeout(60_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-supply-chest-'));
    const path = join(directory, 'world.sqlite');
    prepareDeck(path);
    const canvas = page.locator('canvas');
    const storage = page.locator('[data-storage-id="' + supplyChest.id + '"]');
    const menu = page.locator('#world-context');
    const reason = page.locator('#world-context-reason');
    const inspect = async position => {
        await aimWorld({ page, position });
        await page.locator('#game').press('e');
        await expect(menu).toBeVisible();
    };
    const remove = page.getByRole('button', { name: 'Разобрать сундук · +1 доска' });
    const supplies = ['Яблоко', 'Пистолет 9 мм', 'Нож', 'Дубинка'];
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await inspect(east.position);
        await expect(page.locator('#world-context-target')).toContainText('Восток');
        await page.keyboard.press('Escape');
        await inspect(west.position);
        await expect(page.locator('#world-context-target')).toContainText('Запад');
        await page.getByRole('button', { name: 'Собрать сундук · 2 доски (500 г)' }).click();
        await expect(canvas).toHaveAttribute('data-base-chest', 'west');
        await expect(storage).toContainText('Занято 0 из 4');
        await walk(page, [-61.5, 50]);
        await openInventory(page);
        await expect(page.locator('#inventory-message')).toContainText('1496 / 2000 г');
        for (const name of supplies) await useSupply(page, name, 'Положить в сундук');
        await expect(storage).toContainText('Занято 4 из 4');
        await expect(storage).toContainText('Яблоко · свежее');
        await expect(storage).toContainText('Пистолет 9 мм · 3/8');
        await page.getByRole('button', { name: /^Переместить: Патроны/ }).press('Shift+F10');
        const deposit = page.getByRole('menuitem', { name: 'Положить в сундук' });
        await expect(deposit).toBeDisabled();
        await expect(deposit).toHaveAccessibleDescription('Сундук заполнен.');
        await page.keyboard.press('Escape');
        await page.locator('#toggle-inventory').click();
        await inspect(west.position);
        await expect(remove).toBeDisabled();
        await expect(reason).toContainText('заберите все вещи');
        await page.screenshot({ path: testInfo.outputPath('chest-at-night.png') });
        await page.keyboard.press('Escape');
        await walk(page, [-61, 51]);
        await inspect(site.position);
        await expect(page.getByRole('button', { name: /Разобрать основание/ })).toBeDisabled();
        await expect(reason).toContainText('Сначала разберите сундук');
        await page.keyboard.press('Escape');
        await host.stop('SIGKILL');

        host = await startSurvival(page, path);
        await walk(page, [-61, 60]);
        await expect(storage).toHaveCount(0);
        await host.hold(true);
        await host.until(16.25);
        await host.stop();

        host = await startSurvival(page, path);
        await walk(page, [-61.5, 50]);
        await expect(canvas).toHaveAttribute('data-base-chest', 'west');
        await expect(storage).toContainText('Яблоко · испорчено');
        await expect(storage).toContainText('Пистолет 9 мм · 3/8');
        await inspect(west.position);
        await page.getByRole('button', { name: 'Открыть сундук' }).click();
        await expect(storage).toBeFocused();
        for (const name of supplies) {
            const take = storage.getByRole('button', { name: 'Взять: ' + name, exact: true });
            await take.click();
            await expect(take).toHaveCount(0);
        }

        await inspect(west.position);
        await remove.click();
        await expect(canvas).toHaveAttribute('data-base-chest', '');
        await expect(storage).toHaveCount(0);
        await inspect(west.position);
        await expect(page.getByRole('button', { name: /Собрать сундук/ })).toBeDisabled();
        await expect(reason).toContainText('нужны 2 доски');
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        saved.close();
        const pack = saved.initialItemLocations
            .filter(row => row.type === 'container')
            .map(row => row.item);
        expect(pack).toContainEqual(apple);
        expect(pack).toContainEqual(pistol);
        expect(pack.filter(item => item.kind === 'plank')).toHaveLength(1);
        expect(saved.initialItemLocations.filter(row => row.type === 'chest')).toHaveLength(0);
        expect(saved.initialLootRestocks.get(deadwood.id)).toBe(6000);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
