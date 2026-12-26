import { expect, test } from '@playwright/test';
import { foresterHouse } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const { fork, name, rack } = foresterHouse;
const inside = [-320, 199.25];

test('the longer approach under the woodpile canopy keeps the traveller drier in the same rain', async ({
    page,
}, testInfo) => {
    test.setTimeout(60_000);
    page.setDefaultTimeout(10_000);
    const landmarks = page.locator('#map-landmarks li');
    const approach = async (route, ...waypoints) => {
        const path = testInfo.outputPath(route + '.sqlite');
        const seed = new SoloWorldStore(path);
        seed.savePosition(fork, 4 * hour, { ...seed.initialNeeds, wetnessMs: 600_000 });
        seed.close();

        const host = await startSurvival(page, path, { stepped: true });
        try {
            const { walk, canvas } = baseControls(page, host);
            await host.advance();
            await expect(canvas).toHaveAttribute('data-weather', 'rain');
            await expect(landmarks).toHaveCount(0);
            const before = await host.hold(true);
            await walk(...waypoints);
            await expect(landmarks).toHaveCount(0);
            await page.screenshot({ path: testInfo.outputPath(route + '.png') });
            await walk(inside);
            await expect(landmarks).toHaveText([name]);
            await expect(canvas).toHaveAttribute('data-forester-rack', 'available');
            await expect(canvas).toHaveAttribute('data-weather', 'rain');
            const after = await host.hold(true);
            const elapsed = after.worldTimeMs - before.worldTimeMs;
            const change = after.needs.wetnessMs - before.needs.wetnessMs;
            testInfo.annotations.push({
                type: route,
                description: JSON.stringify({ before, after }),
            });

            return { elapsed, change };
        } finally {
            await host.stop();
        }
    };

    const open = await approach('clearing', [-315.5, 200]);
    const covered = await approach('canopy', [-308, 205], [-319, 205]);
    expect(covered.elapsed).toBeGreaterThan(open.elapsed);
    expect(open.change).toBeGreaterThan(0);
    expect(covered.change).toBeLessThan(0);
});

test('find the rack by flashlight, make room for it and return after unloading and restarting', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition({ xMeters: -320, yMeters: 196.6 }, 16 * hour);
    seed.close();

    const game = page.locator('#game');
    const menu = page.locator('#world-context');
    const reason = page.locator('#world-context-reason');
    const close = () => page.keyboard.press('Escape');
    let host = await startSurvival(page, path, { stepped: true });
    try {
        const { walk, canvas, button, inspect, equip, pack } = baseControls(page, host);
        const take = button('Забрать решётку');
        await host.advance();
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await aimWorld({ page, position: rack });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-flashlight-on', 'true');
        await expect(canvas).toHaveAttribute('data-forester-rack', '');
        await game.press('e');
        await expect(menu).toBeHidden();
        await game.press('l');
        await walk([-316, 196.5], [-316, 200], [-320, 201.75]);
        await expect(canvas).toHaveAttribute('data-forester-rack', '');
        await aimWorld({ page, position: rack });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-forester-rack', 'available');
        await page.screenshot({ path: testInfo.outputPath('night.png') });
        await walk(inside);
        await inspect(rack);
        await expect(page.locator('#world-context-target')).toHaveText(
            'Решётка для сушки · 400 г · 2 × 2',
        );
        await expect(take).toBeDisabled();
        await expect(reason).toContainText('300 г');
        await close();

        await equip('Экипировать топор');
        await expect(page.locator('#held-item')).toHaveText('В руках: Топор');
        await inspect(rack);
        await expect(take).toBeDisabled();
        await expect(reason).toContainText('квадрат 2 × 2');
        await close();
        await openInventory(page);
        await pack('Лом').click();
        const corner = button('Ячейка 1, 3');
        await corner.click();
        await host.advance({ after: 'inventory-move' });
        await expect(corner).toHaveAccessibleDescription(/^Лом/);
        await page.locator('#toggle-inventory').click();
        await inspect(rack);
        await take.click();
        await host.advance({ after: 'take-drying-rack' });
        await expect(canvas).toHaveAttribute('data-forester-rack', 'empty');
        await game.press('e');
        await expect(menu).toBeHidden();
        await openInventory(page);
        const carried = pack('Решётка для сушки · 2 × 2 · 400 г');
        await expect(carried).toHaveCount(1);
        await expect(page.locator('#inventory-message')).toContainText('1500 / 2000 г');
        const id = await carried.getAttribute('data-item-id');
        await carried.hover();
        await expect(page.locator('#item-details')).toContainText(
            /сушки свежих томатов.*дворовый очаг/,
        );
        await expect(button('Ячейка 4, 2')).toHaveAccessibleDescription(/^Решётка для сушки/);
        await page.screenshot({ path: testInfo.outputPath('rack-card.png') });
        await page.locator('#toggle-inventory').click();

        const road = [-310, -300, -290, -280, -270, -260, -250, -240, -230, -220].map(x => [
            x,
            200,
        ]);
        await walk(...road);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkX":-5/);
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        const items = saved.initialItemLocations.filter(
            location => location.item.kind === 'dryingRack',
        );
        saved.close();
        expect(items).toMatchObject([{ type: 'container', item: { itemId: id } }]);

        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        await game.press('m');
        await expect(page.locator('#map-landmarks li')).toHaveText([name]);
        await close();
        const returned = baseControls(page, host);
        await returned.walk(...road.toReversed(), inside);
        await expect(canvas).toHaveAttribute('data-forester-rack', 'empty');
        await game.press('e');
        await expect(menu).toBeHidden();
        await openInventory(page);
        await expect(carried).toHaveAttribute('data-item-id', id);
    } finally {
        await host.stop();
    }
});
