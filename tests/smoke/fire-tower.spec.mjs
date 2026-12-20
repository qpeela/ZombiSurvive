import { expect, test } from '@playwright/test';
import { baseSites, fireTower } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const point = ({ xMeters, yMeters }) => [xMeters, yMeters];
const [mill, farm] = baseSites;

for (const { site, trail, turn } of [
    { site: mill, trail: fireTower.fromSawmill, turn: '↓' },
    { site: farm, trail: fireTower.fromFarmstead, turn: '↑' },
]) {
    test(`follow the signs from ${site.id} and discover the fire tower only on arrival`, async ({
        page,
    }, testInfo) => {
        test.setTimeout(120_000);
        page.setDefaultTimeout(10_000);
        const path = testInfo.outputPath('world.sqlite');
        const seed = new SoloWorldStore(path);
        seed.savePosition(site.position, site === mill ? 20 * hour : 0);
        seed.close();
        const game = page.locator('#game');
        const map = page.getByRole('region', { name: 'Карта посещений' });
        const landmarks = page.locator('#map-landmarks');
        let host = await startSurvival(page, path, { stepped: true });
        try {
            const { walk, canvas } = baseControls(page, host);
            await host.advance();
            await expect(canvas).toHaveAttribute('data-player-visible', 'true');

            const readSign = arrow => expect(canvas).toHaveAttribute('data-tower-sign', arrow);
            const photo = name => page.screenshot({ path: testInfo.outputPath(name + '.png') });

            if (site === mill) {
                await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
                const [start] = fireTower.signs;
                await aimWorld({ page, position: start });
                await readSign('');
                await game.press('l');
                await readSign('←');
                await game.press('l');
                await walk([start.xMeters + 2, start.yMeters]);
                await aimWorld({ page, position: start });
                await readSign('');
                await game.press('l');
                await readSign('←');
                await photo('beam');
                await aimWorld({ page, position: mill.position });
                await readSign('');
                await aimWorld({ page, position: start });
                await readSign('←');
                await game.press('l');
                await readSign('');
                await host.until(23);
                await walk(point(mill.position));
            }

            await readSign('←');
            await photo('start');
            await game.press('m');
            await expect(map.locator('canvas')).toHaveAttribute(
                'data-visible-chunks',
                site === mill ? '-1,1' : '-1,2',
            );
            await expect(landmarks).not.toContainText(fireTower.name);
            await map.getByLabel('Название метки').fill('К вышке');
            await map.getByRole('button', { name: 'Поставить метку' }).click();
            await page.keyboard.press('Escape');

            const sign = fireTower.signs.find(sign => sign.arrow === turn);
            const bend = trail.findIndex(
                ({ xMeters, yMeters }) =>
                    Math.hypot(xMeters - sign.xMeters, yMeters - sign.yMeters) < 3,
            );
            expect(bend).toBeGreaterThan(0);
            await walk(...trail.slice(0, bend).map(point));
            await readSign(turn);
            await photo('bend');
            await walk(...trail.slice(bend).map(point));
            await readSign('←');
            await photo('junction');
            await game.press('m');
            await expect(map.locator('canvas')).toHaveAttribute('data-visible-chunks', /-2,1/);
            await expect(map.locator('canvas')).not.toHaveAttribute('data-visible-chunks', /-3,1/);
            await expect(landmarks).not.toContainText(fireTower.name);
            await page.keyboard.press('Escape');

            await walk(...fireTower.approach.slice(1, -1).map(point));
            await expect(canvas).toHaveAttribute('data-world-chunk', /"chunkX":-3/);
            await expect(canvas).toHaveAttribute('data-fire-tower-visible', 'true');
            await expect(landmarks).not.toContainText(fireTower.name);
            await photo('approach');
            await walk(point(fireTower.position));
            await expect(landmarks).toContainText(fireTower.name);
            await expect(page.locator('#health')).toHaveJSProperty('value', 100);
            await game.press('m');
            await expect(map.locator('canvas')).toHaveAttribute('data-visible-chunks', /-3,1/);
            await photo('map');
            await page.keyboard.press('Escape');
            if (site === farm) return;

            await walk(
                ...fireTower.approach.toReversed().map(point),
                ...trail.toReversed().map(point),
            );
            await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkX":-3/);
            await host.stop();
            host = await startSurvival(page, path, { stepped: true });
            await host.advance();
            await expect(canvas).toHaveAttribute('data-fire-tower-visible', 'false');
            await readSign('←');
            await game.press('m');
            await expect(landmarks).toContainText(fireTower.name);
            await expect(map.getByLabel('Личные метки').locator('option')).toHaveText([
                'Новая метка',
                'К вышке',
            ]);
        } finally {
            await host.stop();
        }
    });
}
