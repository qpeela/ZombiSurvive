import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import {
    baseSites,
    deadwood,
    farmstead,
    workshopCrate,
    workshopHearth,
    workshopWater,
} from '@zombi-survive/content';
import { harvestPotato, transferWeapon } from '@zombi-survive/simulation';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

const [mill, farm] = baseSites;
const workshopDeadline = 16 * hour;

const prepare = path => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const locations = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    }).map(row =>
        row.item.itemId === playerId + ':crowbar'
            ? { type: 'storage', storageId: workshopCrate.id, item: row.item }
            : row,
    );
    const rowId = farmstead.rows[0].id;
    const harvest = harvestPotato({
        locations,
        playerId,
        rowId,
        revision: 0,
        readyAtWorldMs: 0,
        worldTimeMs: 14 * hour,
    });
    const pack = (item, column, row) => ({
        type: 'container',
        playerId,
        cell: { column, row },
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
                  0,
              )
            : initialChunkLootLocation(item),
    );
    const plank = (batch, index) => ({
        kind: 'plank',
        itemId: `deadwood:restock:${batch}:plank:${index}`,
    });
    const deck = [1, 2].map(index => ({
        type: 'foundation',
        siteId: mill.id,
        item: plank(3000, index),
    }));
    const firewood = { itemId: 'deadwood:restock:12000', kind: 'firewood' };
    seed.saveCombat(
        seed.initialCombat,
        [
            ...harvest.locations,
            ...water,
            ...deck,
            pack(plank(6000, 1), 0, 2),
            { type: 'consumed', item: plank(6000, 2) },
            { type: 'consumed', item: { ...firewood, itemId: 'deadwood:restock:9000' } },
            pack(firewood, 2, 0),
        ],
        { xMeters: -61, yMeters: 53 },
        undefined,
        undefined,
        undefined,
        {
            worldTimeMs: 15 * hour,
            needs: { ...seed.initialNeeds, coldMs: hour, wetnessMs: hour },
            workshop: { ...seed.initialWorkshop, hearthUntilWorldMs: workshopDeadline },
            restocks: new Map([
                [deadwood.id, 12000],
                [rowId, harvest.readyAtWorldMs],
            ]),
        },
    );
    seed.close();
};

test('a night in the yard: light, restart, cook, dismantle and rebuild at the farm', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    const folder = mkdtempSync(join(tmpdir(), 'zombi-yard-'));
    const path = join(folder, 'world.sqlite');
    const canvas = page.locator('#game canvas');
    const hint = page.locator('#world-context-reason');
    const status = page.locator('#hearth-status');
    const button = name => page.getByRole('button', { name });
    const inspect = async position => {
        await aimWorld({ page, position });
        await page.locator('#game').press('e');
        await expect(page.locator('#world-context')).toBeVisible();
    };
    const build = button(/Сложить очаг/);
    const light = button(/Разжечь очаг/);
    const remove = button(/Разобрать очаг/);
    const deck = button(/Разобрать основание/);
    const assemble = async site => {
        const { stonePile, yardHearth } = site;
        await walk(page, [stonePile.position.xMeters, stonePile.position.yMeters - 1]);
        await inspect(stonePile.position);
        await button(/Собрать камни · 300 г/).click();
        await expect(canvas).toHaveAttribute('data-stone-pile', 'hidden');
        await walk(page, [yardHearth.position.xMeters, yardHearth.position.yMeters - 1]);
        await inspect(yardHearth.position);
        await build.click();
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'out');
    };
    let host;
    try {
        prepare(path);
        host = await startSurvival(page, path);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(page.locator('#map-landmarks')).not.toContainText('Место для очага');
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'hidden');
        await aimWorld({ page, position: mill.yardHearth.position });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'slot');
        await walk(page, [-59, 54.5]);
        await inspect(mill.yardHearth.position);
        await expect(build).toBeDisabled();
        await expect(hint).toContainText('Соберите камни');
        await page.keyboard.press('Escape');
        await assemble(mill);
        await expect(page.locator('#map-landmarks')).toContainText('Место для очага у лесопилки');
        await expect(page.locator('#map-landmarks')).toContainText('Россыпь камней у лесопилки');
        await inspect(mill.yardHearth.position);
        await light.click();
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'burning');
        await expect(status).toContainText('Очаг греет ещё');
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        saved.close();
        const hearth = saved.initialItemLocations.find(row => row.type === 'yard-hearth');
        expect(hearth.item).toEqual(mill.stonePile.item);
        const deadline = hearth.hearthUntilWorldMs;
        expect(deadline).toBeGreaterThan(saved.initialWorldTimeMs);
        expect(deadline).toBeLessThanOrEqual(
            saved.initialWorldTimeMs + workshopHearth.burnDurationMs,
        );
        expect(saved.initialWorkshop.hearthUntilWorldMs).toBe(workshopDeadline);
        expect(
            saved.initialItemLocations
                .filter(row => row.item.kind === 'firewood')
                .map(row => row.type),
        ).toEqual(['consumed', 'consumed']);
        host = await startSurvival(page, path, { held: true });
        const before = await host.hold(true);
        expect(before.worldTimeMs).toBe(saved.initialWorldTimeMs);
        await expect(page.locator('#map-landmarks')).toContainText('Россыпь камней у лесопилки');
        await host.until(16);
        const warm = await host.hold(false);
        expect(warm.needs.coldMs).toBeLessThan(before.needs.coldMs);
        await inspect(mill.yardHearth.position);
        await expect(light).toBeDisabled();
        await expect(remove).toBeDisabled();
        await expect(hint).toContainText('Дождитесь угасания');
        await page.screenshot({ path: testInfo.outputPath('yard-fire.png') });
        await page.keyboard.press('Escape');

        const rain = button(/^Переместить: Техническая вода/);
        const boil = async () => {
            await rain.press('Shift+F10');
            await page.getByRole('menuitem', { name: 'Вскипятить на очаге' }).click();
        };
        await openInventory(page);
        await boil();
        await expect(status).toContainText('Кипячение воды');
        await host.hold(true);
        await button('Прервать кипячение').click();
        await host.hold(false);
        await expect(button('Прервать кипячение')).toBeHidden();
        await expect(rain).toBeVisible();
        await boil();
        await expect(button(/^Переместить: Бутылка воды/)).toBeVisible();
        await button(/^Переместить: Картофель ·/).press('Shift+F10');
        await page.getByRole('menuitem', { name: 'Сварить картофельную похлёбку' }).click();
        await page
            .getByRole('menuitem', { name: 'Потратить картофелину и порцию питьевой воды' })
            .click();
        await expect(button(/^Переместить: Картофельная похлёбка/)).toBeVisible();
        await expect(button(/^Переместить: Пустая бутылка/)).toBeVisible();
        await page.locator('#toggle-inventory').click();
        await host.until(Math.ceil(deadline / hour));
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'out');
        await walk(page, [-61, 53]);
        await inspect(mill.position);
        await expect(deck).toBeDisabled();
        await expect(hint).toContainText('разберите очаг');
        await page.keyboard.press('Escape');
        await walk(page, [-59, 54.5]);
        await inspect(mill.yardHearth.position);
        await expect(light).toBeDisabled();
        await expect(hint).toContainText('нужна связка дров');
        await remove.click();
        await expect(canvas).toHaveAttribute('data-yard-hearth', 'slot');
        await walk(page, [-61, 53]);
        await inspect(mill.position);
        await deck.click();
        await expect(canvas).toHaveAttribute('data-base-site', 'sawmill-site:stake');
        await host.stop('SIGKILL');

        host = await startSurvival(page, path, { fast: true });
        const road = [52, 61, 70, 79, 88, 97, 106, 115, 124, 130].map(y => [-54, y]);
        await walk(page, ...road, [-48, 140]);
        await inspect(farm.position);
        await button('Осмотреть площадку').click();
        await button('Уложить основание').click();
        await expect(canvas).toHaveAttribute('data-base-site', 'farmstead-site:foundation');
        await assemble(farm);
        await host.stop();
        const moved = new SoloWorldStore(path);
        moved.close();
        const installed = moved.initialItemLocations.filter(
            row => row.item.kind === 'hearthStones',
        );
        expect(installed).toEqual([
            {
                type: 'yard-hearth',
                siteId: farm.id,
                item: farm.stonePile.item,
                hearthUntilWorldMs: 0,
            },
        ]);
        expect(moved.initialWorkshop.hearthUntilWorldMs).toBe(workshopDeadline);
        expect(moved.initialWorkshop.burnerFuel ?? 1).toBe(1);
        expect(moved.initialItemLocations).toContainEqual(
            expect.objectContaining({
                type: 'container',
                item: expect.objectContaining({ kind: 'potato-stew' }),
            }),
        );
        expect(
            moved.initialItemLocations.find(row => row.item.itemId === workshopWater.item.itemId)
                .item,
        ).toMatchObject({ servings: 0, revision: 4 });
    } finally {
        await host?.stop();
        rmSync(folder, { recursive: true, force: true });
    }
});
