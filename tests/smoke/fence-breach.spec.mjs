import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood } from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

test('a gate delays the chase, then the zombie crosses the breach and the neighbour survives a crash', async ({
    page,
}, testInfo) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-breach-'));
    const path = join(directory, 'world.sqlite');
    const site = baseSites[0];
    const siteId = site.id;
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const plank = (time, index) => ({
        kind: 'plank',
        itemId: `deadwood:restock:${time}:plank:${index}`,
    });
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
        await page.getByRole('button', { name: 'Закрыть калитку' }).click();
        await untilTick(48);
        await expect(canvas).toHaveAttribute('data-obstacles', /"id":"south-1"/);
        await expect(canvas).not.toHaveAttribute('data-visible-zombies', new RegExp(zombieId));
        await inspect();
        await expect(target).toHaveText('Калитка · закрыта · Прочность 4/4');
        await untilTick(60);
        await expect(target).toContainText('Прочность 3/4');
        await untilTick(96);
        await expect(target).toContainText('Прочность 1/4');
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
