import { expect } from '@playwright/test';
import { movementSettings, zombieSettings } from '@zombi-survive/content';

import { aimWorld, clickWorld } from './game-controls.mjs';
import { clickEquipmentAction, openInventory } from './game-panels.mjs';

export const zombieStep = zombieSettings.speedMetersPerSecond / movementSettings.ticksPerSecond;

export const baseControls = (page, host) => {
    const canvas = page.locator('#game canvas');
    const status = page.getByRole('status');
    const button = name => page.getByRole('button', { name, exact: true });
    const pack = name => page.getByRole('button', { name: new RegExp('^Переместить: ' + name) });
    const position = async () =>
        status.evaluate(node => ({
            x: Number(node.dataset.xMeters),
            y: Number(node.dataset.yMeters),
        }));
    const walk = async (...waypoints) => {
        for (const [xMeters, yMeters] of waypoints) {
            const { x, y } = await position();
            const meters = Math.hypot(x - xMeters, y - yMeters);
            if (meters < 0.1) continue;

            await clickWorld({ page, position: { xMeters, yMeters } });
            // A CSS pixel can cover several centimetres. Walk to the actual clicked point
            // so a pending movement cannot interrupt the next action.
            const target = await page
                .locator('#game canvas[data-target-visible="true"]')
                .evaluate(node => ({
                    xMeters: Number(node.dataset.targetX),
                    yMeters: Number(node.dataset.targetY),
                }));
            expect(Math.hypot(target.xMeters - xMeters, target.yMeters - yMeters)).toBeLessThan(
                0.1,
            );

            // The client renews its target at 10 Hz. Each input lasts at most ten steps.
            let end;
            for (let batch = 0; batch < 12; batch++) {
                await host.advance({ ticks: 10, after: 'movement-target', target });
                end = await position();
                if (Math.hypot(end.x - target.xMeters, end.y - target.yMeters) < 1e-6) break;
            }
            expect(
                Math.hypot(end.x - target.xMeters, end.y - target.yMeters),
                JSON.stringify({ target, end }),
            ).toBeLessThan(1e-6);

            await page.waitForFunction(({ x, y }) => {
                const { cameraX, cameraY, targetVisible } =
                    globalThis.document.querySelector('#game canvas').dataset;
                const settled = Math.hypot(cameraX - x * 24, cameraY - y * 24) < 1;

                return targetVisible === 'false' && settled;
            }, end);
        }
    };

    const inspect = async position => {
        await aimWorld({ page, position });
        await page.locator('#game').press('e');
        await expect(page.locator('#world-context')).toBeVisible();
    };

    const act = async ({ position, name, after, ticks }) => {
        await inspect(position);
        await button(name).click();
        await host.advance({ after, ticks });
    };

    const use = async ({ item, action, confirm, after }) => {
        await openInventory(page);
        await pack(item).first().press('Shift+F10');
        await page.getByRole('menuitem', { name: action, exact: true }).click();
        if (confirm) await page.getByRole('menuitem', { name: confirm, exact: true }).click();
        await host.advance({ after });
        await page.locator('#toggle-inventory').click();
    };

    const zombies = async () => JSON.parse(await canvas.getAttribute('data-zombies'));
    const strike = async () => {
        await page.locator('#game').press('f');
        await host.advance({ after: 'melee-attack' });
    };

    const fight = async ({ id, retreat }) => {
        const { x, y } = await position();
        const zombie = (await zombies()).find(row => row.zombieId === id);
        expect(zombie.targetPlayerId).toBeTruthy();
        const distance = Math.hypot(zombie.position.xMeters - x, zombie.position.yMeters - y);
        const approach = Math.ceil((distance - 1.45) / zombieStep);
        if (approach > 0) await host.advance({ ticks: approach });
        // Back off between the two axe swings to interrupt the zombie's attack.
        await strike();
        await walk(retreat);
        await host.advance({ ticks: 15 });
        await strike();
        await expect(canvas).not.toHaveAttribute('data-zombies', new RegExp(id));
        await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    };

    const equip = async name => {
        await clickEquipmentAction(page, name);
        await host.advance({ after: 'equip-weapon' });
    };

    return { page, host, equip, canvas, button, pack, walk, act, use, fight, inspect, zombies };
};
