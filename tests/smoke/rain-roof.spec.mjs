import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood, restSettings } from '@zombi-survive/content';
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

const prepareHouse = (path, { underAttack = false, forBed = false, bleedingTicks = 0 } = {}) => {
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
    const hasRoof = underAttack || forBed;
    const materials = hasRoof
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
    const worldTimeMs = forBed && !underAttack ? 15 * hour : rain;
    seed.saveCombat(
        bleedingTicks > 0 ? { health: 100, cooldownTicks: 0, bleedingTicks } : seed.initialCombat,
        [...pack, ...boards, ...walls, ...materials],
        { xMeters: -61, yMeters: hasRoof ? 50.51 : 53 },
        undefined,
        undefined,
        zombies,
        {
            worldTimeMs,
            needs: {
                ...seed.initialNeeds,
                wetnessMs: 1_500_000,
                fatigueMs: forBed ? 14 * hour : 0,
            },
            restocks: new Map([[deadwood.id, hasRoof ? 24000 : 21000]]),
        },
    );
    seed.close();

    return worldTimeMs;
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
    prepareHouse(path);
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
    prepareHouse(path, { underAttack: true });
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

test('build a bed at night, wake at the gate and restart sleep after a host interruption', async ({
    page,
}, testInfo) => {
    test.setTimeout(60_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-bed-'));
    const path = join(directory, 'world.sqlite');
    prepareHouse(path, { forBed: true });
    const canvas = page.locator('canvas');
    const status = page.locator('#rest-status');
    const reason = page.locator('#world-context-reason');
    const sleep = page.getByRole('button', { name: 'Спать', exact: true });
    const remove = page.getByRole('button', { name: 'Разобрать лежанку · +1 доска' });
    const startSleep = async () => {
        await inspect(page, site.bedPosition);
        await sleep.click();
        await expect(page.getByRole('progressbar', { name: 'Сон' })).toHaveJSProperty(
            'max',
            restSettings.sleepDurationWorldMs,
        );
    };
    const toggleGate = async name => {
        await inspect(page);
        await page.getByRole('button', { name }).click();
        await expect(page.locator('#world-context')).toBeHidden();
    };
    let host;
    try {
        host = await startSurvival(page, path);
        await expect(page.locator('#daylight-label')).toContainText('Ночь');
        await expect(canvas).toHaveAttribute('data-base-bed', 'slot');
        await inspect(page, site.bedPosition);
        await page.getByRole('button', { name: 'Собрать лежанку · 2 доски (500 г)' }).click();
        await expect(canvas).toHaveAttribute('data-base-bed', 'built');
        await inspect(page, site.bedPosition);
        await expect(sleep).toBeDisabled();
        await expect(reason).toContainText('закройте калитку');
        await expect(remove).toBeEnabled();
        await page.screenshot({ path: testInfo.outputPath('bed-at-night.png') });
        await page.keyboard.press('Escape');
        await toggleGate('Закрыть калитку');
        await startSleep();
        await host.hold(true);
        await inspect(page, site.bedPosition);
        await expect(remove).toBeDisabled();
        await expect(reason).toContainText('Занятую лежанку нельзя разобрать');
        await page.keyboard.press('Escape');
        await host.hold(false);
        await toggleGate('Открыть калитку');
        await expect(status).toHaveText('Калитку открыли. Вы проснулись.');
        await toggleGate('Закрыть калитку');
        await startSleep();
        await host.stop('SIGKILL');

        const interrupted = new SoloWorldStore(path);
        interrupted.close();
        expect(interrupted.initialNeeds.fatigueMs).toBeGreaterThan(14 * hour);
        expect(interrupted.initialItemLocations.filter(row => row.type === 'bed')).toHaveLength(2);
        host = await startSurvival(page, path);
        await expect(canvas).toHaveAttribute('data-base-bed', 'built');
        await startSleep();
        const before = await host.hold(true);
        const end = before.worldTimeMs + restSettings.sleepDurationWorldMs;
        await host.until(Math.ceil((end / hour) * 16) / 16);
        await expect(status).toHaveText('Вы выспались.');
        const rested = await host.hold(true);
        expect(rested.needs.thirstMs).toBeGreaterThan(before.needs.thirstMs);
        expect(rested.needs.fatigueMs).toBeLessThan(5 * hour);
        await host.stop('SIGKILL');

        const saved = new SoloWorldStore(path);
        saved.close();
        expect(saved.initialNeeds.fatigueMs).toBeLessThan(5 * hour);
        expect(saved.initialLootRestocks.get(deadwood.id)).toBe(24000);
        host = await startSurvival(page, path);
        await inspect(page, site.bedPosition);
        await expect(sleep).toBeDisabled();
        await expect(reason).toContainText('12 игровых часов');
        await remove.click();
        await expect(canvas).toHaveAttribute('data-base-bed', 'slot');
        await inspect(page, site.bedPosition);
        await expect(page.getByRole('button', { name: /Собрать лежанку/ })).toBeDisabled();
        await expect(reason).toContainText('нужны 2 доски');
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

for (const { threat, before, after, message, blocked } of [
    {
        threat: 'breach',
        before: 110,
        after: 115,
        message: 'В ограде пролом. Вы проснулись.',
        blocked: 'Восстановите ограду',
    },
    {
        threat: 'bleeding',
        before: 59,
        after: 60,
        message: 'Сон прерван после получения урона.',
        blocked: 'В бою уснуть нельзя',
    },
]) {
    test(`base bed wakes the sleeper on ${threat} without fatigue relief`, async ({ page }) => {
        const directory = mkdtempSync(join(tmpdir(), 'zombi-bed-threat-'));
        const path = join(directory, 'world.sqlite');
        const wound = threat === 'bleeding';
        const start = prepareHouse(path, {
            underAttack: !wound,
            forBed: true,
            bleedingTicks: wound ? after : 0,
        });
        const canvas = page.locator('canvas');
        let host;
        try {
            host = await startSurvival(page, path, { held: true, wound });
            const until = tick => host.until((start + tick * 3000) / hour);
            await until(6);
            await inspect(page, site.bedPosition);
            await page.getByRole('button', { name: /Собрать лежанку/ }).click();
            await until(12);
            await expect(canvas).toHaveAttribute('data-base-bed', 'built');
            await inspect(page);
            await page.getByRole('button', { name: 'Закрыть калитку' }).click();
            await until(20);
            await inspect(page, site.bedPosition);
            const sleep = page.getByRole('button', { name: 'Спать', exact: true });
            await sleep.click();
            await until(before);
            await expect(page.getByRole('progressbar', { name: 'Сон' })).toBeVisible();
            await until(after);
            await expect(page.locator('#rest-status')).toHaveText(message);
            await expect(page.locator('#health')).toHaveJSProperty('value', wound ? 99 : 100);
            await expect(canvas).toHaveAttribute('data-base-roof', wound ? 'dry' : 'breached');
            await expect(canvas).toHaveAttribute('data-base-bed', 'built');
            await inspect(page, site.bedPosition);
            await expect(sleep).toBeDisabled();
            await expect(page.locator('#world-context-reason')).toContainText(blocked);
            expect((await host.hold(true)).needs.fatigueMs).toBeGreaterThan(14 * hour);
        } finally {
            await host?.stop();
            rmSync(directory, { recursive: true, force: true });
        }
    });
}
