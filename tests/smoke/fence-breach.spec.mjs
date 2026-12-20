import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood } from '@zombi-survive/content';
import { transferWeapon } from '@zombi-survive/simulation';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival, walk } from '../fixtures/survival-route.mjs';

const plank = (time, index) => ({
    kind: 'plank',
    itemId: `deadwood:restock:${time}:plank:${index}`,
});

test('a gate delays the chase, then the zombie crosses the breach and the neighbour survives a crash', async ({
    page,
}, testInfo) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-breach-'));
    const path = join(directory, 'world.sqlite');
    const site = baseSites[0];
    const siteId = site.id;
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const gate = plank(deadwood.restockMs, 1);
    const neighbour = {
        type: 'wall',
        siteId,
        sectionId: 'south-0',
        item: plank(deadwood.restockMs, 2),
    };
    const zombieId = 'slow:-1,1:0,-24';
    seed.saveCombat(
        seed.initialCombat,
        [
            ...seed.initialItemLocations,
            { type: 'foundation', siteId, item: plank(3000, 1) },
            { type: 'foundation', siteId, item: plank(3000, 2) },
            { type: 'gate', siteId, item: gate, isOpen: true, revision: 1 },
            neighbour,
        ],
        { xMeters: -61, yMeters: 53.2 },
        undefined,
        undefined,
        new Map([[zombieId, { xMeters: -61, yMeters: 49 }]]),
        { worldTimeMs: 0, restocks: new Map([[deadwood.id, deadwood.restockMs]]) },
    );
    seed.close();
    const canvas = page.locator('canvas');
    const target = page.locator('#world-context-target');
    const zombie = async () =>
        JSON.parse(await canvas.getAttribute('data-zombies')).find(
            row => row.zombieId === zombieId,
        );
    const inspect = async () => {
        await aimWorld({ page, position: site.position });
        await page.locator('#game').press('e');
    };
    let host;
    try {
        host = await startSurvival(page, path, { held: true });
        const untilTick = tick => host.until((tick * 3000) / hour);
        await untilTick(12);
        await expect.poll(zombie).toMatchObject({ targetPlayerId: playerId });
        await inspect();
        await expect(target).toHaveText('Калитка · открыта · Прочность 4/4');
        await expect(page.locator('#fence-noise-warning')).toBeHidden();
        await page.getByRole('button', { name: 'Закрыть калитку' }).click();
        await untilTick(48);
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"south-1"/);
        await expect(canvas).not.toHaveAttribute('data-visible-zombies', new RegExp(zombieId));
        await inspect();
        await expect(target).toHaveText('Калитка · закрыта · Прочность 4/4');
        // Press on a refundable gate. An intervening hit must not turn release into a discard.
        const dismantle = page.getByRole('button', { name: /Разобрать калитку/ });
        await expect(dismantle).toHaveText('Разобрать калитку · +1 доска');
        await dismantle.hover();
        await page.mouse.down();
        await untilTick(60);
        await expect(target).toContainText('Прочность 3/4');
        await expect(dismantle).toContainText('без возврата');
        await dismantle.hover();
        await page.mouse.up();
        await untilTick(96);
        await expect(target).toContainText('Прочность 1/4');
        await expect(page.getByRole('button', { name: /Починить до 4\/4/ })).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('нужна 1 доска');
        await expect(page.locator('#fence-noise-warning')).toContainText('Шум починки');
        await page.screenshot({ path: testInfo.outputPath('damaged-gate.png') });
        await untilTick(120);
        await expect(page.locator('#world-context')).toBeHidden();
        await expect(canvas).not.toHaveAttribute('data-obstacles', /"id":"south-1"/);
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"south-0"/);
        await expect.poll(zombie).toMatchObject({ targetPlayerId: playerId });
        expect((await zombie()).position.yMeters).toBeGreaterThan(site.position.yMeters);
        await inspect();
        await expect(
            page.getByRole('button', { name: 'Поставить калитку · 1 доска' }),
        ).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('Проём занят');
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        saved.close();
        expect(saved.initialItemLocations).toContainEqual({ type: 'consumed', item: gate });
        expect(saved.initialItemLocations).toContainEqual(neighbour);
        expect(saved.initialItemLocations.some(row => row.type === 'gate')).toBe(false);
        expect(saved.initialZombiePositions.get(zombieId).yMeters).toBeGreaterThan(
            site.position.yMeters,
        );
        expect(saved.initialWorldTimeMs).toBe(360000);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

const seedRepairs = ({ path, player, isOpen, listeners }) => {
    const { id: siteId } = baseSites[0];
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const equipment = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const spares = [1, 2].map(index => plank(deadwood.restockMs, index));
    const wall = { type: 'wall', siteId, sectionId: 'south-0' };
    const gate = { type: 'gate', siteId, isOpen, revision: isOpen ? 3 : 2 };
    seed.saveCombat(
        seed.initialCombat,
        [
            ...equipment,
            { type: 'foundation', siteId, item: plank(3000, 1) },
            { type: 'foundation', siteId, item: plank(3000, 2) },
            { ...wall, item: { ...plank(6000, 1), durability: 1 } },
            { ...gate, item: { ...plank(6000, 2), durability: 2 } },
            ...spares.map((item, index) => ({
                type: 'container',
                playerId,
                item,
                cell: { column: 2 * index, row: 0 },
            })),
        ],
        player,
        undefined,
        undefined,
        listeners,
        { worldTimeMs: 9000, restocks: new Map([[deadwood.id, deadwood.restockMs]]) },
    );
    seed.close();

    return { wall, gate, spares };
};

test('repair the wall outside and the open gate inside, then recover both after a crash', async ({
    page,
}, testInfo) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-repair-'));
    const path = join(directory, 'world.sqlite');
    const { position } = baseSites[0];
    const { wall, gate, spares } = seedRepairs({
        path,
        player: { xMeters: -63, yMeters: 53 },
        isOpen: true,
    });
    const target = page.locator('#world-context-target');
    const repair = page.getByRole('button', { name: 'Починить до 4/4 · 1 доска' });
    const inspect = async (xMeters, label) => {
        await aimWorld({ page, position: { ...position, xMeters } });
        await page.locator('#game').press('e');
        await expect(target).toHaveText(label);
    };
    const checkPack = async grams => {
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(page.locator('#inventory-message')).toContainText(`${grams} / 2000 г`);
        await page.locator('#toggle-inventory').click();
    };
    let host;
    try {
        host = await startSurvival(page, path, { fast: true });
        await checkPack(1600);
        await inspect(-63, 'Юг · секция 1 · Прочность 1/4');
        await page.screenshot({ path: testInfo.outputPath('repair.png') });
        await repair.click();
        await expect(target).toContainText('Прочность 4/4');
        await expect(repair).toBeHidden();
        await checkPack(1350);
        await walk(page, [-61, 53], [-61, 51]);
        await inspect(-61, 'Калитка · открыта · Прочность 2/4');
        await expect(repair).toHaveAccessibleDescription(
            'Шум починки привлечёт зомби в радиусе 12 м.',
        );
        await expect(page.getByRole('button', { name: 'Закрыть калитку' })).toBeEnabled();
        await repair.click();
        await expect(page.locator('#world-context')).toBeHidden();
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        saved.close();
        expect(saved.initialItemLocations).toContainEqual({ ...wall, item: spares[0] });
        expect(saved.initialItemLocations).toContainEqual({ ...gate, item: spares[1] });
        expect(saved.initialLootRestocks.get(deadwood.id)).toBe(deadwood.restockMs);
        host = await startSurvival(page, path, { held: true, fast: true });
        expect((await host.hold(false)).worldTimeMs).toBe(saved.initialWorldTimeMs);
        await inspect(-61, 'Калитка · открыта · Прочность 4/4');
        await expect(repair).toBeHidden();
        await expect(page.locator('#fence-noise-warning')).toBeHidden();
        await checkPack(1100);
        await walk(page, [-63, 51]);
        await inspect(-63, 'Юг · секция 1 · Прочность 4/4');
        await expect(repair).toBeHidden();
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('only completed repairs attract listeners to the worked part, without strikes or restart replay', async ({
    page,
}) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-repair-noise-'));
    const path = join(directory, 'world.sqlite');
    const { position } = baseSites[0];
    const wall = 'slow:-1,1:0,-24';
    const gate = 'slow:-1,1:0,0';
    const outside = 'slow:-1,1:24,0';
    const listeners = new Map([
        [wall, { xMeters: -63, yMeters: 64 }],
        [gate, { xMeters: -61, yMeters: 64 }],
        [outside, { xMeters: -60, yMeters: 64 }],
    ]);
    const { spares } = seedRepairs({
        path,
        player: { xMeters: -62, yMeters: 51 },
        isOpen: false,
        listeners,
    });
    const read = async id =>
        JSON.parse(await page.locator('canvas').getAttribute('data-zombies')).find(
            row => row.zombieId === id,
        );
    const inspect = async xMeters => {
        await aimWorld({ page, position: { ...position, xMeters } });
        await page.locator('#game').press('e');
        await expect(
            page.getByText('Шум починки привлечёт зомби в радиусе 12 м.'),
        ).toBeInViewport();
    };
    const repair = page.getByRole('button', { name: /Починить до 4\/4/ });
    let host;
    const untilTick = tick => host.until((tick * 3000) / hour);
    try {
        host = await startSurvival(page, path, { held: true });
        await untilTick(10);
        await inspect(-63);
        await expect(repair).toBeEnabled();
        await page.keyboard.press('Escape');
        await untilTick(30);
        expect((await read(wall)).position).toEqual(listeners.get(wall));
        await inspect(-63);
        await repair.click();
        await untilTick(80);
        await expect.poll(async () => (await read(wall)).position.yMeters).toBeLessThan(62);
        expect((await read(gate)).position).toEqual(listeners.get(gate));
        const stopped = await read(wall);
        await host.stop('SIGKILL');

        host = await startSurvival(page, path, { held: true });
        await untilTick(100);
        expect(await read(wall)).toEqual(stopped);
        await inspect(-61);
        await repair.click();
        await untilTick(320);
        await expect
            .poll(() => read(gate))
            .toMatchObject({
                targetPlayerId: null,
                position: { xMeters: -61, yMeters: expect.closeTo(52.55) },
            });
        expect((await read(outside)).position).toEqual(listeners.get(outside));
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        saved.close();
        const parts = saved.initialItemLocations.filter(
            row => row.type === 'gate' || row.type === 'wall',
        );
        expect(parts.map(part => part.item)).toEqual(spares);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
