import { expect, test } from '@playwright/test';
import { freightStation } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const { gutter, tracksEntrance, yardEntrance } = freightStation;
const point = ({ xMeters, yMeters }) => [xMeters, yMeters];
const inside = [-316.5, -62.5];

test('enter from the tracks, make room for a single gutter and return through the yard', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition({ xMeters: -314.1, yMeters: gutter.yMeters }, 20 * hour);
    seed.close();

    const game = page.locator('#game');
    const landmarks = page.locator('#map-landmarks li');
    const reason = page.locator('#world-context-reason');
    const menu = page.locator('#world-context');
    const close = () => page.keyboard.press('Escape');
    let host = await startSurvival(page, path, { stepped: true });
    try {
        const { walk, canvas, button, inspect, equip, pack } = baseControls(page, host);
        const remove = button('Снять водосток');
        const move = async (item, cell) => {
            await openInventory(page);
            await pack(item).click();
            const target = button('Ячейка ' + cell);
            await target.click();
            await host.advance({ after: 'inventory-move' });
            await expect(target).toHaveAccessibleDescription(new RegExp('^' + item));
            await page.locator('#toggle-inventory').click();
        };
        await host.advance();
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await aimWorld({ page, position: gutter });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-flashlight-on', 'true');
        await expect(canvas).toHaveAttribute('data-station-gutter', '');
        await game.press('e');
        await expect(menu).toBeHidden();
        await game.press('l');
        await walk([-313.5, -60], point(tracksEntrance));
        await expect(landmarks).toHaveCount(0);
        await walk(inside);
        await expect(landmarks).toHaveText([freightStation.name]);
        await expect(canvas).toHaveAttribute('data-station-gutter', 'mounted');
        await inspect(gutter);
        await expect(page.locator('#world-context-target')).toHaveText('Водосток · 500 г · 3 × 1');
        await expect(remove).toBeDisabled();
        await expect(reason).toContainText('400 г');
        await close();

        await walk(point(yardEntrance));
        await expect(canvas).toHaveAttribute('data-station-gutter', '');
        await aimWorld({ page, position: gutter });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-station-gutter', 'mounted');
        await page.screenshot({ path: testInfo.outputPath('yard-night.png') });
        await game.press('l');
        await host.until(23);
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'day');
        await expect(canvas).toHaveAttribute('data-station-alarm', 'tripped');
        await page.screenshot({ path: testInfo.outputPath('station.png') });
        await walk(inside);
        await equip('Экипировать топор');
        await expect(page.locator('#held-item')).toHaveText('В руках: Топор');
        await move('Дубинка', '2, 1');
        await move('Лом', '3, 3');
        await inspect(gutter);
        await expect(remove).toBeDisabled();
        await expect(reason).toContainText('3 × 1 в одном ряду');
        await close();
        await move('Дубинка', '1, 2');
        await inspect(gutter);
        await expect(remove).toBeEnabled();
        await page.screenshot({ path: testInfo.outputPath('remove.png') });
        await remove.click();
        await host.advance({ after: 'remove-gutter' });
        await expect(canvas).toHaveAttribute('data-station-gutter', 'empty');
        await game.press('e');
        await expect(menu).toBeHidden();
        await openInventory(page);
        const carried = pack('Водосток · 3 × 1 · 500 г');
        await expect(carried).toHaveCount(1);
        await expect(page.locator('#inventory-message')).toContainText('1600 / 2000 г');
        const id = await carried.getAttribute('data-item-id');
        await page.locator('#toggle-inventory').click();

        // Keep each click inside the playfield, clear of the nearby loot panel on the right.
        const road = [-316.5, -306, -295, -284, -273, -262, -251, -240, -229, -220].map(x => [
            x,
            -74,
        ]);
        await walk(point(yardEntrance), ...road);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkX":-5/);
        await expect(canvas).toHaveAttribute('data-station-alarm', '');
        await host.stop();
        const saved = new SoloWorldStore(path);
        const items = saved.initialItemLocations.filter(
            location => location.item.kind === 'gutter',
        );
        saved.close();
        expect(items).toMatchObject([{ type: 'container', item: { itemId: id } }]);

        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        await game.press('m');
        await expect(landmarks).toHaveText([freightStation.name]);
        await close();
        const returned = baseControls(page, host);
        await returned.walk(...road.toReversed(), point(yardEntrance), inside);
        await expect(canvas).toHaveAttribute('data-station-alarm', 'tripped');
        await expect(canvas).toHaveAttribute('data-station-gutter', 'empty');
        await game.press('e');
        await expect(menu).toBeHidden();
        await openInventory(page);
        await expect(carried).toHaveAttribute('data-item-id', id);
    } finally {
        await host.stop();
    }
});
