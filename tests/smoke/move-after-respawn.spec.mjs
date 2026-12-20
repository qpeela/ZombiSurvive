import { expect, test } from '@playwright/test';
import { supplyChest, workshopWater } from '@zombi-survive/content';

import {
    atWall,
    checkMap,
    chestItems,
    enter,
    farm,
    fence,
    ids,
    leave,
    playAtBase,
    point,
    rebuildAtMill,
    walkFromSpawn,
} from '../fixtures/base-journey.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';

const returnToFarm = async (route, supplies) => {
    const { page, host, walk, use, button, canvas } = route;
    const playerId = await page.getByRole('status').getAttribute('data-player-id');

    await route.equip('Экипировать нож');
    await use({ item: 'Топор', action: 'Положить в сундук', after: 'store-in-chest' });
    const reserve = [...supplies, playerId + ':axe'].sort();
    await expect.poll(() => ids(chestItems(page))).toEqual(reserve);
    await leave(route, farm);
    await walk([-40, 142], [-40, 150]);
    // Stay in reach for the ten lethal hits. The wound roll doesn't affect ownership.
    await host.advance({ ticks: 240 });
    await expect(page.locator('#death-screen')).toBeVisible();
    await button('Возродиться').click();
    await host.advance({ after: 'respawn-player', ticks: 2 });
    await expect(page.locator('#health')).toHaveAttribute('data-life-revision', '1');
    await expect(page.locator('#inventory')).toHaveText('Контейнер: предметов 0');
    await expect(page.locator('#held-item')).toHaveText('В руках: пусто');
    await checkMap(route, /^↓ Юг · 147,1 м$/);
    await walkFromSpawn(route, farm);
    await enter(route, farm);
    await walk(point(farm, -1, -2));
    await expect.poll(() => ids(chestItems(page))).toEqual(reserve);
    await openInventory(page);
    for (const name of ['Топор', 'Дубинка', 'Картофель', 'Картофель']) {
        await page
            .locator('[data-storage-id="' + supplyChest.id + '"]')
            .getByRole('button', { name: 'Взять: ' + name, exact: true })
            .first()
            .click();
        await host.advance({ after: 'take-from-chest' });
        if (name === 'Топор') {
            await page.locator('#toggle-inventory').click();
            await route.equip('Экипировать топор');
            await openInventory(page);
        }
    }
    await expect(chestItems(page)).toHaveCount(0);
    await page.locator('#toggle-inventory').click();
    await leave(route, farm);
    await walk([-40, 142], [-40, 146]);
    await route.fight({ id: 'slow:-1,2:24,24', retreat: [-40, 144.8] });
    await walk([-40, 150]);
    await openInventory(page);
    const body = page.locator('#corpse-items button[data-item-id]');
    await expect
        .poll(() => ids(body))
        .toEqual([playerId + ':knife', workshopWater.item.itemId].sort());
    await page.locator('#toggle-inventory').click();
    await walk([-40, 142], point(farm, 0, 1));
    await host.until(119);
    await expect(canvas).toHaveAttribute('data-yard-hearth', 'out');
};

const dismantle = async route => {
    const { walk, act, canvas, pack, page, use } = route;
    const remove = (position, name) => act({ position, name, after: 'dismantle-base' });
    await walk(point(farm, 6, 2.5));
    await remove(farm.potatoBed.position, 'Убрать грядку');
    await expect(canvas).toHaveAttribute('data-potato-bed', 'slot');
    await walk(point(farm, 2, 2.5));
    await remove(farm.yardHearth.position, /Разобрать очаг/);
    await expect(canvas).toHaveAttribute('data-yard-hearth', 'slot');
    await enter(route, farm);
    await walk(point(farm, -1, -2));
    await remove(farm.chestSlots[0].position, /Разобрать сундук/);
    await walk(point(farm, 0, -1));
    await remove(farm.position, /Снять крышу/);
    await remove(farm.position, /Разобрать калитку/);

    // Four spaces for boards. Keep one free until the foundation is gone.
    for (const id of fence) {
        const position = await atWall(route, farm, id);
        await remove(position, /Разобрать стену/);
        await use({
            item: 'Доска',
            action: 'Выбросить доску',
            confirm: 'Выбросить 1 доску безвозвратно',
            after: 'discard-plank',
        });
    }
    await walk(point(farm, 0, -1));
    await remove(farm.position, /Разобрать основание/);
    await expect(canvas).toHaveAttribute('data-base-site', farm.id + ':stake');
    await openInventory(page);
    await expect(pack('Доска')).toHaveCount(4);
    const boards = await ids(pack('Доска'));
    await page.locator('#toggle-inventory').click();
    await page.locator('#game').press('m');
    await expect(route.button('Дом')).toBeHidden();
    await page.keyboard.press('Escape');
    return boards;
};

test('farmstead: return after death and move the house', async ({ page }, testInfo) => {
    // Includes 166 hours, two complete builds and a walk back across the old site.
    test.setTimeout(960_000);
    await playAtBase({ page, testInfo, site: farm }, async (route, supplies) => {
        await test.step('Find the stock and the body in the next life', () =>
            returnToFarm(route, supplies));
        return test.step('Carry four boards to the mill and rebuild', async () => {
            const boards = await dismantle(route);
            await rebuildAtMill(route);
            await route.host.until(166);

            return boards;
        });
    });
});
