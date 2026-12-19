import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood, sawmill } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

test('survey both sites, walk through the plan and leave no construction or spent boards', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-base-site-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition(sawmill.position, 13 * hour);
    seed.close();
    const [mill, farm] = baseSites;
    const game = page.locator('#game');
    const canvas = game.locator('canvas');
    const landmarks = page.locator('#map-landmarks');
    const preview = page.getByRole('region', { name: 'Осмотр площадки' });
    const inspect = page.getByRole('button', { name: 'Осмотреть площадку' });
    const availability = page.locator('#base-availability');
    const use = async position => {
        await aimWorld({ page, position });
        await game.press('e');
    };
    const survey = async (site, count) => {
        await use(site.position);
        await expect(page.locator('#world-context-target')).toHaveText(site.name);
        await inspect.click();
        await expect(canvas).toHaveAttribute('data-base-site', `${site.id}:plan`);
        await expect(preview).toContainText(site.name);
        await expect(preview).toContainText(
            `Основание 6 × 4 м · 2 доски (500 г) · В рюкзаке ${count}`,
        );
        await expect(landmarks).toContainText(site.name);
    };
    const boards = async () => {
        await openInventory(page);
        const items = page.getByRole('button', { name: /^Переместить: Доска/ });
        await expect(items).toHaveCount(2);
        const ids = await items.evaluateAll(nodes => nodes.map(node => node.dataset.itemId));
        await page.locator('#toggle-inventory').click();

        return ids;
    };
    let host;
    try {
        host = await startSurvival(page, path, { fast: true });
        await walk(page, [-56, 52]);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-base-site', '');
        await aimWorld({ page, position: mill.position });
        await game.press('l');
        await expect(canvas).toHaveAttribute('data-base-site', `${mill.id}:stake`);
        await game.press('e');
        await expect(inspect).toBeHidden();
        await expect(landmarks).not.toContainText(mill.name);
        await game.press('l');
        await walk(page, [-61, 53]);
        await survey(mill, 0);
        await expect(availability).toContainText('вне обзора');
        await page.screenshot({ path: testInfo.outputPath('night.png') });
        await page.keyboard.press('Escape');
        await expect(preview).toBeHidden();
        await expect(canvas).toHaveAttribute('data-base-site', `${mill.id}:stake`);

        await host.until(23);
        await walk(page, [-51, 44], [-52, 37], [-54, 30]);
        await clickEquipmentAction(page, 'Экипировать топор');
        await use(deadwood.position);
        await page.getByRole('button', { name: 'Заготовить дрова' }).click();
        await expect(page.locator('#deadwood-status')).toContainText('Следующая заготовка');
        await walk(page, [-52, 37], [-51, 43]);
        await use(sawmill.position);
        await page.getByRole('button', { name: 'Распилить 1 связку дров' }).click();
        const ids = await boards();
        await walk(page, [-61, 52]);
        const before = await canvas.getAttribute('data-obstacles');
        await survey(mill, 2);
        await expect(availability).toContainText('Вход занят');
        await expect(availability).toContainText('свободно 9');
        await walk(page, [-61, 50], [-58, 51]);
        await expect(availability).toContainText('Вход свободен');
        await expect(availability).toContainText('свободно 8 · × занято 1');
        await expect(canvas).toHaveAttribute('data-obstacles', before);
        await page.screenshot({ path: testInfo.outputPath('section.png') });
        await preview.getByRole('button', { name: /Отменить осмотр/ }).click();
        await expect(preview).toBeHidden();
        await expect(game).toBeFocused();
        await expect(canvas).toHaveAttribute('data-obstacles', before);
        await walk(page, [-61, 52]);
        await survey(mill, 2);
        await walk(page, [-54, 52]);
        await expect(preview).toBeHidden();
        await walk(page, ...[61, 70, 79, 88, 97, 106, 115, 124, 130].map(y => [-54, y]));
        await expect(landmarks).not.toContainText(farm.name);
        await walk(page, [-48, 140]);
        await survey(farm, 2);
        await expect(availability).toContainText('Вход свободен');
        await expect(availability).toContainText('свободно 9 · × занято 0');
        await page.screenshot({ path: testInfo.outputPath('farm.png') });
        await page.keyboard.press('Escape');
        await expect(preview).toBeHidden();
        await walk(page, [-48, 134], [-48, 140]);
        await game.press('m');
        const map = page.getByRole('region', { name: 'Карта посещений' });
        await map.getByLabel('Название метки').fill('Сравнить участки');
        await map.getByRole('button', { name: 'Поставить метку' }).click();
        await expect(map.getByText('Метка поставлена.')).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('map.png') });
        await page.keyboard.press('Escape');
        await walk(page, [-54, 148], [-54, 157], [-54, 163]);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await expect(canvas).toHaveAttribute('data-base-site', '');
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(preview).toBeHidden();
        await game.press('m');
        for (const site of baseSites) await expect(landmarks).toContainText(site.name);
        await expect(map.getByLabel('Личные метки').locator('option')).toHaveText([
            'Новая метка',
            'Сравнить участки',
        ]);
        await page.keyboard.press('Escape');
        await walk(page, [-54, 154], [-54, 145], [-48, 139]);
        await survey(farm, 2);
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
        const stopped = await host.hold(true);
        await host.stop();
        await expect(preview).toBeHidden();
        host = await startSurvival(page, path, { held: true, fast: true });
        expect((await host.hold(false)).worldTimeMs).toBe(stopped.worldTimeMs);
        await expect(preview).toBeHidden();
        await expect(canvas).toHaveAttribute('data-base-site', `${farm.id}:stake`);
        expect(await boards()).toEqual(ids);
        await walk(page, [-48, 134], [-48, 140]);
        await survey(farm, 2);
        await page.keyboard.press('Escape');
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        saved.close();
        const planks = saved.initialItemLocations.filter(({ item }) => item.kind === 'plank');
        expect(planks).toMatchObject(ids.map(itemId => ({ type: 'container', item: { itemId } })));
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('a body on the stake blocks the entrance but allows inspection, which ends on death', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-occupied-site-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    const { position } = baseSites[0];
    const body = {
        corpseId: 'old-life',
        playerId: seed.initialWorld.playerId,
        position,
        diedAtMs: Date.now(),
    };
    seed.saveCombat(
        { health: 1, bleedingTicks: 30, cooldownTicks: 0, lifeRevision: 1 },
        seed.initialItemLocations.map(location =>
            location.item.kind === 'knife' && location.type === 'container'
                ? { type: 'corpse', corpseId: body.corpseId, item: location.item }
                : location,
        ),
        { ...position, yMeters: position.yMeters + 1 },
        [body],
    );
    seed.close();
    const game = page.locator('#game');
    const preview = page.locator('#base-preview');
    let host;
    try {
        host = await startSurvival(page, path, { held: true, wound: true });
        // Publish the first minute (20 steps), then keep the last ten steps under test control.
        await host.until(1 / 60);
        await expect(game.locator('canvas')).toHaveAttribute('data-corpses', /old-life/);
        await aimWorld({ page, position });
        await game.press('e');
        await page.getByRole('button', { name: 'Осмотреть площадку' }).click();
        await expect(preview).toContainText('Вход занят');
        await game.press('e');
        await expect(page.getByRole('button', { name: 'Открыть вещи' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(preview).toBeVisible();
        await host.hold(false);
        await expect(page.locator('#death-screen')).toBeVisible();
        await expect(preview).toBeHidden();
        await expect(game.locator('canvas')).toHaveAttribute('data-base-site', '');
        await game.press('e');
        await expect(page.locator('#world-context')).toBeHidden();
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
