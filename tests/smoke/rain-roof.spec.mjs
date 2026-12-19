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

const [site] = baseSites;
const siteId = site.id;
const rain = 4 * hour;
const plank = index => ({
    kind: 'plank',
    itemId: `deadwood:restock:${3000 * (1 + Math.floor(index / 2))}:plank:${1 + (index % 2)}`,
});

const prepareHouse = (path, underAttack) => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const pack = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const boards = [0, 1].map(index => ({ type: 'foundation', siteId, item: plank(index) }));
    const walls = site.sections
        .filter(section => !section.isEntrance)
        .map((section, index) => ({
            type: 'wall',
            siteId,
            sectionId: section.id,
            item: plank(index + 2),
        }));
    const carried = (index, column, row) => ({
        type: 'container',
        playerId,
        item: plank(index),
        cell: { column, row },
    });
    const materials = underAttack
        ? [
              { type: 'gate', siteId, item: plank(11), isOpen: true, revision: 1 },
              { type: 'roof', siteId, item: plank(12) },
              { type: 'roof', siteId, item: plank(13) },
              carried(14, 0, 0),
              carried(15, 2, 0),
          ]
        : [carried(11, 0, 2), carried(12, 0, 0), carried(13, 2, 0)];
    const zombies = underAttack
        ? new Map([['slow:-1,1:0,-24', { xMeters: -61, yMeters: 55 }]])
        : undefined;
    seed.saveCombat(
        seed.initialCombat,
        [...pack, ...boards, ...walls, ...materials],
        { xMeters: -61, yMeters: underAttack ? 50.51 : 53 },
        undefined,
        undefined,
        zombies,
        {
            worldTimeMs: rain,
            needs: { ...seed.initialNeeds, wetnessMs: 1_500_000 },
            restocks: new Map([[deadwood.id, underAttack ? 24000 : 21000]]),
        },
    );
    seed.close();
};

const inspect = async (page, position = site.position) => {
    await aimWorld({ page, position });
    await page.locator('#game').press('e');
    await expect(page.locator('#world-context')).toBeVisible();
};

test('build, cross the open threshold in one shower, restart and take down the roof first', async ({
    page,
}, testInfo) => {
    test.setTimeout(60_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-roof-'));
    const path = join(directory, 'world.sqlite');
    prepareHouse(path, false);
    const canvas = page.locator('canvas');
    const reason = page.locator('#world-context-reason');
    const build = page.getByRole('button', { name: 'Собрать крышу · 2 доски (500 г)' });
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(canvas).toHaveAttribute('data-weather', 'rain');
        await inspect(page);
        await expect(build).toBeDisabled();
        await expect(reason).toContainText('все стены и калитка');
        await page.getByRole('button', { name: /Поставить калитку/ }).click();
        await expect(page.locator('#world-context')).toBeHidden();
        await inspect(page);
        await build.click();
        await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
        await openInventory(page);
        await expect(page.locator('#inventory-message')).toContainText('1100 / 2000 г');
        await page.locator('#toggle-inventory').click();
        await inspect(page);
        await page.getByRole('button', { name: 'Открыть калитку' }).click();
        await expect(canvas).not.toHaveAttribute('data-obstacles', /"id":"south-1"/);

        const checkRain = async (y, rate) => {
            await host.hold(false);
            await walk(page, [-61, y]);
            const before = await host.hold(true);
            await host.until((Math.floor((before.worldTimeMs * 16) / hour) + 2) / 16);
            const after = await host.hold(true);
            await expect(canvas).toHaveAttribute('data-weather', 'rain');
            await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
            expect(after.needs.wetnessMs - before.needs.wetnessMs).toBe(
                rate * (after.worldTimeMs - before.worldTimeMs),
            );
        };
        await checkRain(52.15, 1);
        await checkRain(51.85, -2);
        await expect(canvas).toHaveAttribute('data-player-visible', 'true');
        await page.screenshot({ path: testInfo.outputPath('open-threshold.png') });
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        saved.close();
        expect(saved.initialItemLocations.filter(row => row.type === 'roof')).toHaveLength(2);
        expect(saved.initialItemLocations.find(row => row.type === 'gate').isOpen).toBe(true);

        host = await startSurvival(page, path, { fast: true });
        await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
        await walk(page, [-61, 50], [-63, 50]);
        await inspect(page, { xMeters: -64, yMeters: 49 });
        await expect(page.getByRole('button', { name: /Разобрать стену/ })).toBeDisabled();
        await expect(reason).toContainText('Сначала снимите крышу');
        await page.keyboard.press('Escape');
        await walk(page, [-61, 51]);
        await inspect(page);
        await page.getByRole('button', { name: 'Снять крышу · +1 доска' }).click();
        await expect(canvas).toHaveAttribute('data-base-roof', '');
        await inspect(page);
        await expect(build).toBeDisabled();
        await expect(reason).toContainText('нужны 2 доски');
        await expect(page.getByRole('button', { name: /Разобрать калитку/ })).toBeEnabled();
        await page.keyboard.press('Escape');
        await openInventory(page);
        await expect(page.locator('#inventory-message')).toContainText('1350 / 2000 г');
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('a chasing zombie breaks the gate, rain gets in until the gate is replaced', async ({
    page,
}, testInfo) => {
    const directory = mkdtempSync(join(tmpdir(), 'zombi-roof-breach-'));
    const path = join(directory, 'world.sqlite');
    prepareHouse(path, true);
    const canvas = page.locator('canvas');
    let host;
    try {
        host = await startSurvival(page, path, { held: true });
        const until = async tick => {
            await host.until((rain + tick * 3000) / hour);
            return (await host.hold(true)).needs.wetnessMs;
        };
        await until(12);
        await inspect(page);
        await page.getByRole('button', { name: 'Закрыть калитку' }).click();
        await until(110);
        await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
        const exposed = await until(115);
        await expect(canvas).toHaveAttribute('data-base-roof', 'breached');
        await inspect(page);
        await expect(page.locator('#world-context-reason')).toContainText('пропускает дождь');
        const install = page.getByRole('button', { name: /Поставить калитку/ });
        await expect(install).toBeDisabled();
        await page.screenshot({ path: testInfo.outputPath('breached.png') });
        // The pursuer has moved inside and cleared the threshold.
        expect(await until(130)).toBe(exposed + 15 * 3000);
        await install.click();
        await until(135);
        await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
        const sheltered = await until(136);
        expect(await until(138)).toBe(sheltered - 2 * 6000);
        await host.stop('SIGKILL');
        const saved = new SoloWorldStore(path);
        saved.close();
        const rows = saved.initialItemLocations;
        expect(rows.filter(row => row.type === 'roof').map(row => row.item)).toEqual([
            plank(12),
            plank(13),
        ]);
        expect(rows.find(row => row.type === 'gate').item).toEqual(plank(14));
        expect(rows).toContainEqual({ type: 'consumed', item: plank(11) });
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
