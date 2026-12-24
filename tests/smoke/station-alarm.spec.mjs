import { expect, test } from '@playwright/test';
import { freightStation } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { aimWorld, clickWorld } from '../fixtures/game-controls.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const { alarm, gutter, yardEntrance, tracksEntrance } = freightStation;
const point = ({ xMeters, yMeters }) => [xMeters, yMeters];
const inside = [-316.5, -62.5];
const listener = async controls =>
    (await controls.zombies()).find(row => row.zombieId === 'slow:-5,-1:0,0');
const loadStation = async ({ page, path, position, time }) => {
    const seed = new SoloWorldStore(path);
    seed.savePosition(position, time);
    seed.close();
    await page.addInitScript(() => {
        globalThis.document.addEventListener(
            'play',
            event => {
                const audio = event.target;
                if (audio.id === 'station-cans') {
                    audio.dataset.starts = String(Number(audio.dataset.starts ?? 0) + 1);
                }
            },
            true,
        );
    });

    return startSurvival(page, path, { stepped: true });
};

test('a dark crossing rings once, draws the station zombie and survives a hard restart', async ({
    page,
}, testInfo) => {
    test.setTimeout(60_000);
    const path = testInfo.outputPath('world.sqlite');
    const game = page.locator('#game');
    const audio = page.locator('#station-cans');
    let host = await loadStation({
        page,
        path,
        position: { xMeters: -314.1, yMeters: -62.5 },
        time: 20 * hour,
    });
    try {
        const controls = baseControls(page, host);
        const { walk, canvas } = controls;
        await host.advance();
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await aimWorld({ page, position: alarm.position });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-flashlight-on', 'true');
        await expect(canvas).toHaveAttribute('data-station-alarm', '');
        await walk([-313.5, -60]);
        await aimWorld({ page, position: alarm.position });
        await expect(canvas).toHaveAttribute('data-station-alarm', 'armed');
        await page.screenshot({ path: testInfo.outputPath('lit-cord.png') });
        await aimWorld({ page, position: { xMeters: -310, yMeters: -60 } });
        await expect(canvas).toHaveAttribute('data-station-alarm', '');
        await game.press('l');
        await walk(point(tracksEntrance), [-316.5, -60.9]);
        // Consume any last renewal of the old target before waiting for a new click.
        await host.advance();
        await expect(canvas).toHaveAttribute('data-station-alarm', '');
        const before = await listener(controls);
        expect(before.position).toEqual({ xMeters: -328, yMeters: -64 });
        await expect(audio).not.toHaveAttribute('data-starts', /.+/);

        // Deliver the crossing tick itself, even on the stepped host that skips intermediate frames.
        await clickWorld({ page, position: { xMeters: inside[0], yMeters: inside[1] } });
        await host.advance({ after: 'movement-target' });
        await expect(audio).toHaveAttribute('data-starts', '1');
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
        await host.advance({ ticks: 10 });
        const approaching = await listener(controls);
        expect(approaching.position.xMeters).toBeGreaterThan(before.position.xMeters);
        expect(approaching.position.yMeters).toBeGreaterThan(before.position.yMeters);
        expect(approaching.targetPlayerId).toBeNull();
        await expect(audio).toHaveJSProperty('ended', true);
        await game.press('l');
        await aimWorld({ page, position: alarm.position });
        await expect(canvas).toHaveAttribute('data-station-alarm', 'tripped');
        await walk(point(tracksEntrance), inside);
        await expect(audio).toHaveAttribute('data-starts', '1');
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        expect(saved.initialStationAlarmTripped).toBe(true);
        expect(saved.initialCombat.health).toBe(100);
        saved.close();

        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        const restored = baseControls(page, host);
        const idle = await listener(restored);
        expect(idle.position.xMeters).toBeGreaterThan(before.position.xMeters);
        await aimWorld({ page, position: alarm.position });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-station-alarm', 'tripped');
        await restored.walk(point(tracksEntrance), inside);
        await host.advance({ ticks: 10 });
        expect(await listener(restored)).toEqual(idle);
        await expect(audio).not.toHaveAttribute('data-starts', /.+/);
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    } finally {
        await host.stop();
    }
});

test('the longer yard approach leaves the cord armed even after removing the gutter', async ({
    page,
}, testInfo) => {
    test.setTimeout(60_000);
    const path = testInfo.outputPath('world.sqlite');
    const host = await loadStation({
        page,
        path,
        position: { xMeters: -313.5, yMeters: -60 },
        time: 0,
    });
    try {
        const controls = baseControls(page, host);
        const { walk, canvas, equip, act } = controls;
        await host.advance();
        await expect(canvas).toHaveAttribute('data-station-alarm', 'armed');
        await page.screenshot({ path: testInfo.outputPath('station-day.png') });
        const idle = await listener(controls);
        expect(idle.position).toEqual({ xMeters: -328, yMeters: -64 });
        await walk([-313.5, -68], point(yardEntrance), inside);
        await equip('Экипировать топор');
        await act({ position: gutter, name: 'Снять водосток', after: 'remove-gutter' });
        await expect(canvas).toHaveAttribute('data-station-gutter', 'empty');
        await walk(point(yardEntrance));
        await expect(canvas).toHaveAttribute('data-station-alarm', 'armed');
        expect(await listener(controls)).toEqual(idle);
        await expect(page.locator('#station-cans')).not.toHaveAttribute('data-starts', /.+/);
    } finally {
        await host.stop();
    }

    const saved = new SoloWorldStore(path);
    expect(saved.initialStationAlarmTripped).toBe(false);
    saved.close();
});
