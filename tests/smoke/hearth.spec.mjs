import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { deadwood, workshopHearth } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

test('one night at the workshop: warm up, restart, leave the chunk and relight with fresh wood', async ({
    page,
}, testInfo) => {
    test.setTimeout(210_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-hearth-'));
    const path = join(directory, 'workshop.sqlite');
    const seed = new SoloWorldStore(path);
    const { xMeters, yMeters } = workshopHearth.position;
    const trailX = deadwood.position.xMeters;
    seed.savePosition({ xMeters: trailX, yMeters }, 13 * hour);
    seed.close();
    const canvas = page.locator('#game canvas');
    const status = page.locator('#hearth-status');
    const weight = page.locator('#equipment-weight');
    const light = page.getByRole('button', { name: 'Разжечь очаг · 1 связка' });
    const interact = async site => {
        await aimWorld({ page, position: site.position });
        await page.locator('#game').press('e');
        await expect(page.locator('#world-context-target')).toHaveText(site.name);
    };
    const gatherAndLight = async () => {
        await interact(deadwood);
        await page.getByRole('button', { name: 'Заготовить дрова' }).click();
        await expect(weight).toContainText('2500 г');
        await walk(
            page,
            [trailX, 19],
            [trailX, 10],
            [trailX, 1],
            [trailX, -8],
            [xMeters + 1, yMeters],
        );
        await expect(status).toContainText('E — разжечь');
        await interact(workshopHearth);
        await light.click();
        await expect(canvas).toHaveAttribute('data-hearth', 'burning');
        await expect(weight).toContainText('1900 г');
        await expect(status).toHaveText(/^Очаг греет ещё \d+ мин$/);
    };
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-hearth', 'hidden');
        await expect(page.locator('#map-landmarks')).not.toContainText(workshopHearth.name);
        await aimWorld({ page, position: workshopHearth.position });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-hearth', 'out');
        await page.locator('#game').press('l');

        await walk(page, [xMeters + 1, yMeters]);
        await interact(workshopHearth);
        await expect(light).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('нужна связка дров');
        await page.keyboard.press('Escape');
        await clickEquipmentAction(page, 'Экипировать топор');
        await walk(page, [trailX, -8], [trailX, 1], [trailX, 10], [trailX, 19], [trailX, 28]);
        await gatherAndLight();
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        const deadline = saved.initialWorkshop.hearthUntilWorldMs;
        const savedMs = saved.initialWorldTimeMs;
        try {
            expect(deadline).toBeGreaterThan(savedMs);
            expect(deadline - savedMs).toBeLessThanOrEqual(workshopHearth.burnDurationMs);
            expect(saved.initialWorkshop.burnerFuel ?? 1).toBe(1);
            expect(
                saved.initialItemLocations.filter(({ item }) => item.kind === 'firewood'),
            ).toMatchObject([{ type: 'consumed' }]);
        } finally {
            saved.close();
        }

        host = await startSurvival(page, path, { held: true });
        const before = await host.hold(true);
        expect(before.worldTimeMs).toBe(savedMs);
        expect(before.needs.coldMs).toBeGreaterThan(0);
        const warmUntil = Math.floor((savedMs * 4) / hour) / 4 + 0.5;
        await host.until(warmUntil);
        const warm = await host.hold(true);
        expect(warm.needs.coldMs).toBeLessThan(before.needs.coldMs);
        const minutes = Math.ceil((deadline - warm.worldTimeMs) / 60_000);
        await expect(status).toHaveText(`Очаг греет ещё ${minutes} мин`);
        await expect(page.locator('#map-landmarks')).toContainText(workshopHearth.name);
        await interact(workshopHearth);
        await expect(light).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toHaveText(await status.innerText());
        await page.screenshot({ path: testInfo.outputPath('hearth.png') });
        await page.keyboard.press('Escape');

        await host.hold(false);
        await walk(page, [trailX, yMeters]);
        await expect(status).toBeHidden();
        await host.until(warmUntil + 0.5);
        const outside = await host.hold(false);
        expect(outside.needs.coldMs).toBeGreaterThan(warm.needs.coldMs);
        expect(outside.worldTimeMs).toBeLessThan(deadline);

        // The v1 trail stays clear through the southern edge of the active neighbourhood.
        const south = Array.from({ length: 12 }, (_, index) => [trailX, yMeters + 9 * (index + 1)]);
        await walk(page, ...south);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":0/);
        await host.until(23);
        await walk(page, ...south.slice(4, -1).reverse(), [trailX, 28]);
        await gatherAndLight();
        await host.stop();
        const restored = new SoloWorldStore(path);
        try {
            expect(restored.initialWorkshop.hearthUntilWorldMs).toBeGreaterThan(deadline);
            expect(restored.initialWorkshop.burnerFuel ?? 1).toBe(1);
            expect(
                restored.initialItemLocations.filter(({ item }) => item.kind === 'firewood'),
            ).toMatchObject([{ type: 'consumed' }, { type: 'consumed' }]);
        } finally {
            restored.close();
        }
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
