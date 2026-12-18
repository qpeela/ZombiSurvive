import { fork } from 'node:child_process';

import { expect } from '@playwright/test';

import { movePlayerTo } from './game-controls.mjs';
import { openInventory } from './game-panels.mjs';

export const hour = 3_600_000;

export const startSurvival = async (page, path) => {
    const origin = 'http://127.0.0.1:3178';
    const env = { ...process.env, PORT: '3178', CLIENT_ORIGIN: origin, WORLD_SAVE_PATH: path };
    delete env.COOP_HOST;
    delete env.COOP_NETWORK;
    const child = fork('tests/fixtures/survival-clock-host.mjs', {
        env,
        execArgv: [],
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const exited = new Promise(resolve => child.once('exit', resolve));
    let output = '';
    for (const stream of [child.stdout, child.stderr])
        stream.on('data', data => {
            output += data.toString();
        });
    const stop = async (signal = 'SIGTERM') => {
        if (child.signalCode === null && child.exitCode === null) child.kill(signal);
        if (child.connected) child.disconnect();
        await exited;
    };
    try {
        await expect.poll(() => output).toContain('Local world ready');
        await page.goto(origin);
        await expect(page.getByRole('status')).toHaveAttribute('data-status', 'connected');
        await expect(page.locator('#world-time')).toHaveAttribute('data-world-ms', /^\d+$/);
    } catch (error) {
        await stop();
        throw error;
    }
    const until = async hours => {
        const worldTimeMs = hours * hour;
        child.send({ type: 'until', worldTimeMs });
        await expect
            .poll(
                async () => {
                    if (child.exitCode !== null) throw new Error(output);
                    return Number(await page.locator('#world-time').getAttribute('data-world-ms'));
                },
                { timeout: 180000 },
            )
            .toBeGreaterThanOrEqual(worldTimeMs);
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    };
    return { stop, until };
};

export const walk = async (page, ...waypoints) => {
    for (const [xMeters, yMeters] of waypoints) {
        await movePlayerTo({ page, position: { xMeters, yMeters } });
    }
};

export const useSupply = async (page, name, action) => {
    await openInventory(page);
    const item = page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });
    await expect(item.first()).toBeVisible();
    const before = await item.count();
    await item.first().press('Shift+F10');
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    await expect(item).toHaveCount(before - 1);
};

export const workshopToShop = async page => {
    await walk(
        page,
        [-62, -2],
        [-62, -10],
        ...[-51, -40, -29, -18, -7, 4, 15, 26, 37, 48, 59, 70, 74].map(x => [x, -10]),
        ...[0, 10, 20, 30, 40, 50, 54].map(y => [74, y]),
        [64, 54],
        [64, 63],
        [64, 65],
    );
};

export const shopToGarden = async page => {
    await walk(
        page,
        [64, 56],
        [64, 54],
        ...[53, 42, 31, 20, 9, -2, -13, -24, -35, -46, -57].map(x => [x, 54]),
        [-57, 63],
        [-57, 70],
    );
};
