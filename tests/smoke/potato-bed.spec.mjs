import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood, farmstead, workshopWater } from '@zombi-survive/content';
import { harvestPotato, installedWalls, transferWeapon } from '@zombi-survive/simulation';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, useSupply, walk } from '../fixtures/survival-route.mjs';

const [site] = baseSites;
const { id: siteId, potatoBed, yardHearth } = site;
const rowId = farmstead.rows[0].id;

const prepare = path => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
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
        worldTimeMs: 14 * hour,
    });
    const pack = (item, column) => ({
        type: 'container',
        playerId,
        cell: { column, row: 0 },
        item,
    });
    const water = chunkLootForKey('-1,0').map(item =>
        item.itemId === workshopWater.item.itemId
            ? pack(
                  {
                      kind: item.kind,
                      itemId: item.itemId,
                      servings: 1,
                      revision: 2,
                      isRainwater: true,
                  },
                  1,
              )
            : initialChunkLootLocation(item),
    );
    const deck = [1, 2].map(index => ({
        type: 'foundation',
        siteId,
        item: { kind: 'plank', itemId: `deadwood:restock:3000:plank:${index}` },
    }));
    seed.saveCombat(
        seed.initialCombat,
        [
            ...harvest.locations,
            ...water,
            ...deck,
            { type: 'yard-hearth', siteId, item: site.stonePile.item, hearthUntilWorldMs: 0 },
            pack({ kind: 'firewood', itemId: 'deadwood:restock:6000' }, 2),
        ],
        { xMeters: -61, yMeters: 53 },
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs: 15 * hour,
            restocks: new Map([
                [deadwood.id, 6000],
                [rowId, harvest.readyAtWorldMs],
            ]),
        },
    );
    seed.close();
};

test('a dry spell away from home, then two potatoes for cooking and replanting', async ({
    page,
}, testInfo) => {
    test.setTimeout(240_000);
    const folder = mkdtempSync(join(tmpdir(), 'zombi-potato-bed-'));
    const path = join(folder, 'world.sqlite');
    const canvas = page.locator('#game canvas');
    const bedState = state => expect(canvas).toHaveAttribute('data-potato-bed', state);
    const button = name => page.getByRole('button', { name });
    const menu = name => page.getByRole('menuitem', { name, exact: true });
    const inspect = async (target = potatoBed) => {
        await aimWorld({ page, position: target.position });
        await page.locator('#game').press('e');
        await expect(page.locator('#world-context')).toBeVisible();
    };
    const hint = page.locator('#world-context-reason');
    const potatoes = button(/^Переместить: Картофель ·/);
    const remove = button('Убрать грядку');
    const confirm = button('Подтвердить потерю посадки');
    const water = button(/Полить · 1 порция/);
    const collect = button(/Собрать 2 клубня · 400 г/);
    const closePack = () => page.locator('#toggle-inventory').click();
    const plant = async () => {
        await inspect();
        await button('Выбрать картофелину').click();
        const seed = potatoes.last();
        const id = await seed.getAttribute('data-item-id');
        await seed.press('Shift+F10');
        await menu('Посадить картофель').click();
        await menu('Потратить клубень на посадку').click();
        await bedState('dry');
        await closePack();
        return id;
    };
    const home = [potatoBed.position.xMeters, potatoBed.position.yMeters - 1.25];
    const road = [58, 67, 76, 85, 94].map(y => [-54, y]);
    const returnWithWater = async () => {
        await walk(page, [-51, 102]);
        await useSupply(page, 'Пустая бутылка', 'Набрать из родника');
        await closePack();
        await walk(page, ...road.toReversed(), home);
    };
    const read = () => {
        const saved = new SoloWorldStore(path);
        saved.close();
        return saved;
    };
    let host;
    try {
        prepare(path);
        host = await startSurvival(page, path, { fast: true });
        await bedState('hidden');
        const landmarks = page.locator('#map-landmarks');
        await expect(landmarks).not.toContainText('Место для грядки');
        await aimWorld({ page, position: potatoBed.position });
        await page.locator('#game').press('l');
        await bedState('slot');
        await walk(page, home);
        await inspect();
        await button('Разбить грядку').click();
        await bedState('empty');
        await expect(landmarks).toContainText('Место для грядки у лесопилки');
        const fieldId = await plant();
        await inspect();
        await remove.click();
        await expect(confirm).toBeVisible();
        await button('Отмена').click();
        await inspect();
        await water.click();
        await bedState('wet');
        await inspect();
        await expect(water).toBeDisabled();
        await expect(hint).toContainText('Полить снова');
        await page.screenshot({ path: testInfo.outputPath('watered.png') });
        await host.stop('SIGKILL');

        const first = read();
        const crop = installedWalls(first.initialItemLocations).potatoBed;
        expect(first.initialWorldTimeMs).toBeGreaterThanOrEqual(crop.wateredAtWorldMs);
        expect(first.initialItemLocations.find(row => row.item.itemId === fieldId).type).toBe(
            'consumed',
        );
        expect(
            first.initialItemLocations.find(row => row.item.kind === 'waterBottle').item,
        ).toMatchObject({ revision: 3, servings: 0 });
        host = await startSurvival(page, path, { fast: true, held: true });
        expect((await host.hold(false)).worldTimeMs).toBe(first.initialWorldTimeMs);
        await walk(page, ...road, ...[103, 112, 121, 130, 139, 148, 157, 163].map(y => [-54, y]));
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await host.until(72);
        await walk(page, ...[154, 145, 136, 127, 118, 109].map(y => [-54, y]));
        await returnWithWater();
        await bedState('dry');
        await inspect();
        await expect(page.locator('#world-context-target')).toContainText('осталось 18 ч');
        await water.click();
        await bedState('wet');
        await walk(page, ...road);
        await returnWithWater();
        await host.until(98);
        await bedState('ready');
        await inspect();
        await expect(collect).toBeDisabled();
        await expect(hint).toContainText('Разгрузите рюкзак');
        await page.screenshot({ path: testInfo.outputPath('full.png') });
        await page.keyboard.press('Escape');
        await walk(page, [-59, 55]);
        await inspect(yardHearth);
        await button(/Разжечь очаг/).click();
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'burning');
        await walk(page, home);
        await inspect();
        await collect.click();
        await bedState('empty');
        await openInventory(page);
        await expect(potatoes).toHaveCount(2);
        const mealId = await potatoes.first().getAttribute('data-item-id');
        await closePack();
        const seedId = await plant();
        expect(seedId).not.toBe(mealId);
        await walk(page, [-59, 55]);
        await useSupply(page, 'Техническая вода', 'Вскипятить на очаге');
        await potatoes.press('Shift+F10');
        await menu('Сварить картофельную похлёбку').click();
        await menu('Потратить картофелину и порцию питьевой воды').click();
        await expect(button(/^Переместить: Картофельная похлёбка/)).toHaveAttribute(
            'data-item-id',
            mealId,
        );
        await host.stop('SIGKILL');

        const second = read();
        const locations = second.initialItemLocations;
        expect(second.initialLootRestocks.get(rowId)).toBe(first.initialLootRestocks.get(rowId));
        expect(locations.find(row => row.item.itemId === seedId).type).toBe('consumed');
        expect(locations.find(row => row.item.itemId === mealId).item.kind).toBe('potato-stew');
        expect(locations.find(row => row.item.kind === 'waterBottle').item).toMatchObject({
            revision: 8,
            servings: 0,
        });
        host = await startSurvival(page, path);
        await walk(page, [-61, 53]);
        await inspect(site);
        await expect(button(/Разобрать основание/)).toBeDisabled();
        await page.keyboard.press('Escape');
        await walk(page, home);
        await bedState('dry');
        await inspect();
        await expect(water).toBeDisabled();
        await expect(hint).toContainText('Рост остановлен');
        await remove.click();
        await confirm.click();
        await bedState('slot');
        await host.stop('SIGKILL');
        expect(installedWalls(read().initialItemLocations).potatoBed).toBeNull();
    } finally {
        await host?.stop();
        rmSync(folder, { recursive: true, force: true });
    }
});
