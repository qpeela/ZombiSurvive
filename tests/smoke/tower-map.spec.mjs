import { expect, test } from '@playwright/test';
import { fireTower } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const [station, house] = fireTower.destinations;
const point = ({ xMeters, yMeters }) => [xMeters, yMeters];
const stationHint = /Товарная станция.*↖ Северо-запад · ≈ 200\sм/;
const houseHint = /Дом лесника.*↙ Юго-запад · ≈ 180\sм/;
const read = 'Изучить схему';
const houseTrail = Array.from({ length: 13 }, (_, index) => {
    const step = (index + 1) * 9;

    return [fireTower.position.xMeters - step, fireTower.position.yMeters + step];
});

test('read by torchlight, find the house and keep just the station hint after returning', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition({ xMeters: -175, yMeters: 78 }, 20 * hour);
    seed.close();
    const game = page.locator('#game');
    const map = page.getByRole('region', { name: 'Карта посещений' });
    const hints = map.getByRole('region', { name: 'Схема окрестностей' }).getByRole('listitem');
    const bearing = map.getByLabel('Ориентир похода');
    const arrow = page.locator('#hike-arrow');
    const landmarks = page.locator('#map-landmarks');
    const close = () => page.keyboard.press('Escape');
    let host = await startSurvival(page, path, { stepped: true });
    try {
        const { walk, canvas, button, inspect } = baseControls(page, host);
        await host.advance();
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await game.press('e');
        await expect(page.locator('#world-context')).toBeHidden();

        await walk([-176, 78]);
        await expect(landmarks).toContainText(fireTower.name);
        await inspect(fireTower.position);
        await expect(button(read)).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('фонарь');
        await close();
        await game.press('m');
        await expect(map).toBeVisible();
        await expect(hints).toHaveCount(0);
        await expect(bearing).toBeDisabled();
        await close();

        await game.press('l');
        await aimWorld({ page, position: { xMeters: -173, yMeters: 78 } });
        await game.press('e');
        await expect(button(read)).toBeDisabled();
        await aimWorld({ page, position: fireTower.position });
        await expect(button(read)).toBeEnabled();
        await close();
        // On the west side the chart on the brace and the tower foot are in different beams.
        await walk([-178, 78]);
        await inspect({ xMeters: -178.5, yMeters: 76.875 });
        await expect(button(read)).toBeEnabled();
        await button(read).press('Enter');
        await expect(hints).toHaveText([stationHint, houseHint]);
        await expect(landmarks.locator('li')).toHaveText([fireTower.name]);
        await expect(map.locator('canvas')).toHaveAttribute('data-visible-chunks', '-3,1');
        await expect(map.getByLabel('Личные метки').locator('option')).toHaveCount(1);
        await expect(bearing.locator('option')).toHaveText([
            'Без ориентира',
            'Схема · Товарная станция',
            'Схема · Дом лесника',
        ]);
        await bearing.selectOption({ label: 'Схема · Товарная станция' });
        await expect(arrow).toBeHidden();
        await page.screenshot({ path: testInfo.outputPath('chart.png') });
        await map.getByRole('button', { name: 'Уменьшить карту' }).click();
        const terrain = map.getByRole('group', { name: 'Рельеф посещённых участков' });
        for (let step = 0; step < 5; step++) await terrain.press('ArrowLeft');
        for (let step = 0; step < 4; step++) await terrain.press('ArrowUp');
        await expect(terrain.locator('canvas')).toHaveAttribute('data-visible-chunks', '');
        await expect(button('Поставить метку')).toBeDisabled();
        for (let step = 0; step < 8; step++) await terrain.press('ArrowDown');
        await expect(terrain.locator('canvas')).toHaveAttribute('data-visible-chunks', '');
        await expect(button('Поставить метку')).toBeDisabled();
        await close();
        await expect(arrow).toHaveAccessibleName('Схема · Товарная станция · ↖ Северо-запад');
        await expect(arrow.locator('svg')).toHaveCSS('rotate', '-135deg');
        await expect(canvas).toHaveAttribute('data-target-visible', 'false');
        await page.screenshot({ path: testInfo.outputPath('night-bearing.png') });
        await game.press('l');
        await host.until(23);
        await inspect(fireTower.position);
        await button(read).click();
        await expect(hints).toHaveText([stationHint, houseHint]);
        await expect(arrow).toBeHidden();
        await expect(bearing).toHaveValue(station.id);
        await bearing.selectOption({ label: 'Схема · Дом лесника' });
        await close();

        await expect(arrow).toHaveAccessibleName('Схема · Дом лесника · ↙ Юго-запад');
        await walk(...houseTrail);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkX":-3/);
        await expect(arrow.locator('svg')).toHaveCSS('rotate', '135deg');
        await game.press('m');
        await expect(map.locator('canvas')).toHaveAttribute('data-visible-chunks', /-5,3/);
        await expect(hints).toHaveText([stationHint, houseHint]);
        await close();
        await walk(point(house.position));
        await expect(landmarks).toContainText(house.name);
        await expect(arrow).toBeHidden();
        await game.press('m');
        await expect(bearing).toHaveValue('');
        await expect(bearing.locator('option')).toHaveText([
            'Без ориентира',
            'Схема · Товарная станция',
        ]);
        await bearing.selectOption({ label: 'Схема · Товарная станция' });
        await close();
        // The station now lies almost due north. Its hint must still point north-west.
        await expect(arrow.locator('svg')).toHaveCSS('rotate', '-135deg');
        await host.stop();
        await expect(arrow).toBeHidden();
        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        await game.press('m');
        await expect(hints).toHaveText([stationHint]);
        await expect(bearing).toHaveValue('');
        await expect(landmarks.locator('li')).toHaveText([fireTower.name, house.name]);
        await close();
        const returned = baseControls(page, host);
        await returned.walk(...houseTrail.toReversed(), point(fireTower.position));
        await returned.inspect(fireTower.position);
        await button(read).click();
        await expect(hints).toHaveText([stationHint]);
        await expect(landmarks.locator('li')).toHaveText([fireTower.name, house.name]);
    } finally {
        await host.stop();
    }
});

test('discover the station before reading and get only the house hint', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition({ xMeters: -320, yMeters: -74 }, 0);
    seed.close();
    const host = await startSurvival(page, path, { stepped: true });
    try {
        const { walk, button, inspect } = baseControls(page, host);
        await host.advance();
        const landmarks = page.locator('#map-landmarks');
        await expect(landmarks).not.toContainText(station.name);
        await walk(point(station.position));
        await expect(landmarks).toContainText(station.name);
        await page.locator('#game').press('m');
        await expect(page.locator('#map-tower')).toBeHidden();
        await page.keyboard.press('Escape');
        // Go around the walls in the ruins and between rocks at the v1 seams.
        await walk(
            [-320, -74],
            [-312, -66],
            [-304, -58],
            [-295, -50],
            [-286, -42],
            [-279, -34],
            [-271, -26],
            [-264, -18],
            [-256, -10],
            [-248, -2],
            [-246, 6],
            [-238, 14],
            [-230, 22],
            [-222, 30],
            [-214, 38],
            [-206, 46],
            [-197, 54],
            [-190, 62],
            [-187, 70],
            point(fireTower.position),
        );
        await inspect(fireTower.position);
        await button(read).click();
        await expect(page.locator('#map-tower li')).toHaveText([houseHint]);
        await expect(landmarks.locator('li')).toHaveText([fireTower.name, station.name]);
        await page.keyboard.press('Escape');
        await walk(...houseTrail, point(house.position));
        await page.locator('#game').press('m');
        await expect(page.locator('#map-tower')).toHaveText('Оба места со схемы разведаны.');
        await expect(page.getByLabel('Ориентир похода')).toBeDisabled();
        await expect(landmarks.locator('li')).toHaveText([
            fireTower.name,
            station.name,
            house.name,
        ]);
    } finally {
        await host.stop();
    }
});
