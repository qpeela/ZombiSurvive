import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood, sawmill } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld, clickWorld } from '../fixtures/game-controls.mjs';
import { clickEquipmentAction, openInventory } from '../fixtures/game-panels.mjs';
import { startSurvival, walk } from '../fixtures/survival-route.mjs';

const mill = baseSites[0];
const north = xMeters => ({ xMeters, yMeters: 48 });
const use = async (page, position) => {
    await aimWorld({ page, position });
    await page.locator('#game').press('e');
};
const build = page => page.getByRole('button', { name: 'Поставить стену · 1 доска' });
const sawPair = async page => {
    await use(page, deadwood.position);
    await page.getByRole('button', { name: 'Заготовить дрова' }).click();
    await expect(page.locator('#deadwood-status')).toContainText('Следующая заготовка');
    await walk(page, [-52, 37], [-51, 43]);
    await use(page, sawmill.position);
    await page.getByRole('button', { name: 'Распилить 1 связку дров' }).click();
    await expect(page.locator('#sawmill-status')).toContainText('Досок в рюкзаке: 2');
};
const atWall = async page => {
    const status = page.getByRole('status');
    await expect
        .poll(async () => Number(await status.getAttribute('data-y-meters')))
        .toBeCloseTo(48.55, 8);
    const tick = Number(await status.getAttribute('data-tick'));
    await expect
        .poll(async () => Number(await status.getAttribute('data-tick')))
        .toBeGreaterThan(tick + 10);
    expect(Number(await status.getAttribute('data-y-meters'))).toBeCloseTo(48.55, 8);
    await expect
        .poll(async () => Number(await page.locator('canvas').getAttribute('data-player-y')))
        .toBeCloseTo(270 + 48.55 * 24, 6);
};

test('saw two batches, wall the northern edge and walk around it after a crash', async ({
    page,
    context,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-wooden-wall-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition(deadwood.position, 0);
    seed.close();
    const canvas = page.locator('canvas');
    const northernZombie = /slow:-1,1:0,-24/;
    const listener = async () =>
        JSON.parse(await canvas.getAttribute('data-zombies')).find(zombie =>
            northernZombie.test(zombie.zombieId),
        );
    const reason = page.locator('#world-context-reason');
    const mass = page.locator('#inventory-message');
    const road = [37, 29, 19, 9, -1, -11, -21, -30, -35].map(y => [-54, y]);
    let host;
    try {
        host = await startSurvival(page, path, { fast: true });
        await clickEquipmentAction(page, 'Экипировать топор');
        await sawPair(page);
        await walk(page, [-61, 53]);
        await use(page, mill.position);
        await page.getByRole('button', { name: 'Осмотреть площадку' }).click();
        await page.getByRole('button', { name: 'Уложить основание' }).click();
        await expect(canvas).toHaveAttribute('data-base-site', 'sawmill-site:foundation');
        await walk(page, [-61, 49]);
        await use(page, north(-61));
        await expect(build(page)).toBeDisabled();
        await expect(reason).toContainText('Нужна 1 доска');
        await expect(build(page)).toHaveAccessibleDescription(
            'Шум стройки привлечёт зомби в радиусе 12 м.',
        );
        await page.keyboard.press('Escape');
        await walk(page, [-51, 43], [-52, 37], [-54, 29]);
        await host.until(9);
        await sawPair(page);
        await openInventory(page);
        await expect(mass).toContainText('1600 / 2000 г');
        const ids = await page
            .getByRole('button', { name: /^Переместить: Доска/ })
            .evaluateAll(nodes => nodes.map(node => node.dataset.itemId));
        expect(ids).toHaveLength(2);
        await page.locator('#toggle-inventory').click();
        await walk(page, [-61, 48]);
        await use(page, north(-61));
        await expect(build(page)).toBeDisabled();
        await expect(reason).toContainText('Место занято');
        await page.keyboard.press('Escape');
        await walk(page, [-61, 49]);
        await expect(canvas).toHaveAttribute('data-visible-zombies', northernZombie);
        await use(page, north(-61));
        await expect(build(page)).toBeEnabled();
        await expect(
            page.getByText('Шум стройки привлечёт зомби в радиусе 12 м.'),
        ).toBeInViewport();
        await page.keyboard.press('Escape');
        await expect(page.locator('#world-context')).toBeHidden();
        const second = await context.newPage();
        await second.goto(page.url());
        await expect(second.locator('canvas')).toHaveAttribute(
            'data-base-site',
            'sawmill-site:foundation',
        );
        for (const tab of [page, second]) {
            await use(tab, north(-61));
            await expect(tab.locator('#world-context-target')).toHaveText(
                'Север · секция 2 · 250 г',
            );
            await expect(build(tab)).toBeEnabled();
        }
        await page.screenshot({ path: testInfo.outputPath('section.png') });
        await host.hold(true);
        expect(await listener()).toMatchObject({
            targetPlayerId: null,
            position: { xMeters: -64, yMeters: 40 },
        });
        await Promise.all([build(page).click(), build(second).click()]);
        await host.hold(false);
        for (const tab of [page, second]) {
            await expect(tab.locator('canvas')).toHaveAttribute('data-obstacles', /"id":"north-1"/);
            await expect(tab.locator('canvas')).toHaveAttribute('data-zombies', northernZombie);
            await expect(tab.locator('canvas')).not.toHaveAttribute(
                'data-visible-zombies',
                northernZombie,
            );
            await expect(tab.locator('#world-context')).toBeHidden();
        }
        await second.close();
        // Let the listener reach the wall before exposing the next construction site.
        await expect.poll(listener, { timeout: 15000 }).toMatchObject({
            targetPlayerId: null,
            position: { xMeters: -61, yMeters: expect.closeTo(47.45) },
        });
        await openInventory(page);
        await expect(mass).toContainText('1350 / 2000 г');
        await page.locator('#toggle-inventory').click();
        await walk(page, [-63, 49]);
        await use(page, north(-63));
        await build(page).click();
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"north-0"/);
        await expect.poll(listener).toMatchObject({
            targetPlayerId: null,
            position: { xMeters: -63, yMeters: expect.closeTo(47.45) },
        });
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        saved.close();
        expect(saved.initialItemLocations.filter(row => row.type === 'wall')).toEqual(
            ids.map((itemId, index) => ({
                type: 'wall',
                siteId: mill.id,
                sectionId: index === 0 ? 'north-1' : 'north-0',
                item: { kind: 'plank', itemId },
            })),
        );
        expect(saved.initialLootRestocks.get(deadwood.id)).toBeGreaterThan(
            saved.initialWorldTimeMs,
        );
        expect(saved.initialWorld.position.xMeters).toBeCloseTo(-63, 1);
        host = await startSurvival(page, path, { held: true, fast: true });
        expect((await host.hold(false)).worldTimeMs).toBe(saved.initialWorldTimeMs);
        await openInventory(page);
        await expect(mass).toContainText('1100 / 2000 г');
        await page.locator('#toggle-inventory').click();
        await walk(page, [-62, 49]);
        for (const [x, number] of [
            [-63, 1],
            [-61, 2],
        ]) {
            await use(page, north(x));
            await expect(page.locator('#world-context-target')).toHaveText(
                `Север · секция ${number} · Прочность 4/4`,
            );
            await page.keyboard.press('Escape');
        }
        await clickWorld({ page, position: { xMeters: -62, yMeters: 47 } });
        await atWall(page);
        await expect(canvas).toHaveAttribute('data-target-visible', 'true');
        await walk(page, [-60.1, 49]);
        await page.keyboard.down('w');
        await atWall(page);
        await page.keyboard.up('w');
        await page.screenshot({ path: testInfo.outputPath('edge.png') });
        await walk(page, [-62, 49]);
        await host.until(13);
        const zombie = { xMeters: -63, yMeters: 47.45 };
        await aimWorld({ page, position: zombie });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-flashlight-on', 'true');
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await expect(canvas).toHaveAttribute('data-zombies', northernZombie);
        await expect(canvas).not.toHaveAttribute('data-visible-zombies', northernZombie);
        // Look around the end of the wall from outside the listener's sight range.
        await walk(page, [-56, 49], [-56, 47]);
        await aimWorld({ page, position: zombie });
        await expect(canvas).toHaveAttribute('data-visible-zombies', northernZombie);
        await aimWorld({ page, position: mill.position });
        await expect(canvas).not.toHaveAttribute('data-visible-zombies', northernZombie);
        await expect(canvas).toHaveAttribute('data-base-site', 'sawmill-site:foundation');
        await page.screenshot({ path: testInfo.outputPath('light.png') });
        await walk(page, [-54, 44], ...road);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await expect(canvas).not.toHaveAttribute('data-obstacles', /"id":"north-1"/);
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(page.locator('#map-landmarks')).toContainText(mill.name);
        await walk(
            page,
            ...road.toReversed().slice(1),
            [-54, 44],
            [-56, 47],
            [-56, 50],
            [-61, 50],
            [-61, 53],
        );
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"north-0"/);
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"north-1"/);
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('build one gate, use both faces and come home through the open entrance after a crash', async ({
    page,
    context,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-gate-'));
    const path = join(directory, 'world.sqlite');
    const seed = new SoloWorldStore(path);
    seed.savePosition(deadwood.position, 0);
    seed.close();
    const canvas = page.locator('canvas');
    const reason = page.locator('#world-context-reason');
    const gate = /"id":"south-1"/;
    const install = tab => tab.getByRole('button', { name: 'Поставить калитку · 1 доска' });
    const toggle = async open => {
        await use(page, mill.position);
        const name = open ? 'Открыть калитку' : 'Закрыть калитку';
        await page.getByRole('button', { name }).click();
        await expect(page.locator('#world-context')).toBeHidden();
        if (open) await expect(canvas).not.toHaveAttribute('data-obstacles', gate);
        else await expect(canvas).toHaveAttribute('data-obstacles', gate);
    };
    const inventory = async grams => {
        await openInventory(page);
        await expect(page.locator('#inventory-message')).toContainText(`${grams} / 2000 г`);
        const boards = page.getByRole('button', { name: /^Переместить: Доска/ });
        const ids = await boards.evaluateAll(nodes => nodes.map(node => node.dataset.itemId));
        await page.locator('#toggle-inventory').click();
        return ids;
    };
    let host;
    try {
        host = await startSurvival(page, path, { fast: true });
        await clickEquipmentAction(page, 'Экипировать топор');
        await sawPair(page);
        await walk(page, [-61, 53]);
        await use(page, mill.position);
        await page.getByRole('button', { name: 'Осмотреть площадку' }).click();
        await page.getByRole('button', { name: 'Уложить основание' }).click();
        await expect(canvas).toHaveAttribute('data-base-site', 'sawmill-site:foundation');
        await use(page, mill.position);
        await expect(install(page)).toBeDisabled();
        await expect(reason).toContainText('Нужна 1 доска');
        await page.keyboard.press('Escape');
        await walk(page, [-51, 43], [-52, 37], [-54, 29]);
        await host.until(9);
        await sawPair(page);
        const ids = await inventory(1600);
        expect(ids).toHaveLength(2);
        await walk(page, [-61, 52]);
        await use(page, mill.position);
        await expect(install(page)).toBeDisabled();
        await expect(reason).toContainText('Проём занят');
        await page.keyboard.press('Escape');
        await walk(page, [-61, 53]);

        const second = await context.newPage();
        await second.goto(page.url());
        for (const tab of [page, second]) {
            await expect(tab.locator('canvas')).toHaveAttribute(
                'data-base-site',
                'sawmill-site:foundation',
            );
            await use(tab, mill.position);
            await expect(install(tab)).toBeEnabled();
            await expect(install(tab)).toHaveAccessibleDescription(
                'Шум стройки привлечёт зомби в радиусе 12 м.',
            );
        }
        await host.hold(true);
        await Promise.all([install(page).click(), install(second).click()]);
        await host.hold(false);
        for (const tab of [page, second]) {
            await expect(tab.locator('canvas')).toHaveAttribute('data-obstacles', gate);
            await expect(tab.locator('#world-context')).toBeHidden();
        }
        await second.close();
        expect(await inventory(1350)).toEqual(ids.slice(1));
        await clickWorld({ page, position: { xMeters: -61, yMeters: 51 } });
        await expect
            .poll(async () => Number(await page.getByRole('status').getAttribute('data-y-meters')))
            .toBeCloseTo(52.55, 7);
        await walk(page, [-61, 53]);
        await page.screenshot({ path: testInfo.outputPath('closed.png') });
        await toggle(true);
        await walk(page, [-61, 52]);
        await use(page, mill.position);
        await expect(page.getByRole('button', { name: 'Закрыть калитку' })).toBeDisabled();
        await expect(reason).toContainText('Проём занят');
        await page.keyboard.press('Escape');
        await walk(page, [-61, 51]);
        await toggle(false);
        await toggle(true);
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        saved.close();
        expect(saved.initialItemLocations.filter(row => row.type === 'gate')).toEqual([
            {
                type: 'gate',
                siteId: mill.id,
                item: { kind: 'plank', itemId: ids[0] },
                isOpen: true,
                revision: 3,
            },
        ]);
        expect(saved.initialWorld.position.yMeters).toBeCloseTo(51, 1);
        expect(saved.initialLootRestocks.get(deadwood.id)).toBeGreaterThan(
            saved.initialWorldTimeMs,
        );
        host = await startSurvival(page, path, { held: true, fast: true });
        expect((await host.hold(false)).worldTimeMs).toBe(saved.initialWorldTimeMs);
        const road = [61, 70, 79, 88, 97, 106, 115, 124, 130, 139, 148, 157, 163].map(y => [
            -54,
            y,
        ]);
        await walk(page, [-61, 54], ...road);
        await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await host.until(13);
        await page.reload();
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(page.locator('#map-landmarks')).toContainText(mill.name);
        await walk(page, ...road.toReversed().slice(1), [-61, 54], [-61, 53]);
        await expect(canvas).toHaveAttribute('data-daylight-phase', 'night');
        await aimWorld({ page, position: mill.position });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-flashlight-on', 'true');
        await use(page, mill.position);
        await expect(page.getByRole('button', { name: 'Закрыть калитку' })).toBeEnabled();
        await page.screenshot({ path: testInfo.outputPath('open.png') });
        await page.keyboard.press('Escape');
        await toggle(false);
        await toggle(true);
        await walk(page, [-61, 51]);
        expect(await inventory(1350)).toEqual(ids.slice(1));
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
