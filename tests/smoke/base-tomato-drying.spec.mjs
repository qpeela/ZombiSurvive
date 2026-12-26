import { expect, test } from '@playwright/test';
import { baseSites, deadwood, garden, supplyChest, workshopHearth } from '@zombi-survive/content';
import { rackItemId } from '@zombi-survive/domain';
import {
    foresterRackId,
    startTomatoRegrowth,
    takeDryingRack,
    transferWeapon,
} from '@zombi-survive/simulation';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const [mill] = baseSites;
const { id: siteId, yardHearth, stonePile } = mill;
const { position } = yardHearth;
const harvest = 62 * hour;
const start = 72 * hour;
const rackId = rackItemId(1);
const fruitId = garden.seeds.itemId;
const road = [58, 67, 76, 85, 94, 103, 112, 121, 130, 139, 148, 157, 163].map(y => [-54, y]);

// The same ten-hour-old tomato in each world. No edits after the host starts.
const prepare = (path, hearthUntilWorldMs = 0) => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const equipped = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    }).map(row =>
        row.type === 'container' && row.item.kind === 'crowbar'
            ? { type: 'storage', storageId: supplyChest.id, item: row.item }
            : row,
    );
    const fruit = {
        type: 'container',
        playerId,
        cell: { column: 0, row: 0 },
        item: { kind: 'tomato', itemId: fruitId, harvestedAtWorldMs: harvest },
    };
    const field = chunkLootForKey('-1,1').map(item =>
        item.itemId === fruitId ? fruit : initialChunkLootLocation(item),
    );
    const boards = (type, batch) =>
        [1, 2].map(index => ({
            type,
            siteId,
            ...(type === 'chest' && { slot: 'east' }),
            item: { kind: 'plank', itemId: `deadwood:restock:${batch}:plank:${index}` },
        }));
    const item = { kind: 'firewood', itemId: 'deadwood:restock:9000' };
    const locations = [
        ...equipped,
        ...field,
        startTomatoRegrowth(harvest),
        ...boards('foundation', 3000),
        ...boards('chest', 6000),
        { type: 'yard-hearth', siteId, item: stonePile.item, hearthUntilWorldMs },
        hearthUntilWorldMs > 0
            ? { type: 'consumed', item }
            : { type: 'container', playerId, cell: { column: 2, row: 2 }, item },
    ];

    try {
        seed.saveCombat(
            seed.initialCombat,
            takeDryingRack({ locations, itemId: rackId, playerId }),
            { xMeters: -59, yMeters: 55 },
            undefined,
            undefined,
            undefined,
            { worldTimeMs: start, restocks: new Map([[deadwood.id, 9000]]) },
        );
    } finally {
        seed.close();
    }
};

const read = path => {
    const saved = new SoloWorldStore(path);
    saved.close();
    const rows = saved.initialItemLocations;
    expect(foresterRackId(rows)).toBeNull();
    const racks = rows.filter(row => row.item.kind === 'dryingRack');
    expect(racks).toMatchObject([{ item: { itemId: rackId } }]);
    const fruit = rows.find(row => row.item.itemId === fruitId);
    expect(fruit.item.harvestedAtWorldMs).toBe(harvest);

    return { rack: racks[0], fruit, worldTimeMs: saved.initialWorldTimeMs };
};

const install = async controls => {
    await controls.host.advance();
    await controls.act({ position, name: 'Установить решётку', after: 'install-rack' });
};

const light = controls =>
    controls.act({ position, name: /Разжечь очаг/, after: 'light-yard-hearth' });

const dry = async ({ page, pack, host }) => {
    await openInventory(page);
    await pack('Томат').press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Высушить томат' }).click();
    await host.advance({ after: 'dry-tomato' });
    await expect(page.locator('#hearth-status')).toContainText('Сушка томата');
};

test('a dried harvest keeps its original deadline in the chest across unloading and a host restart', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('dried.sqlite');
    prepare(path);
    let host = await startSurvival(page, path, { stepped: true });
    const details = page.locator('#item-details');
    const storage = page.locator('[data-storage-id="' + supplyChest.id + '"]');
    const closePack = () => page.locator('#toggle-inventory').click();
    const hint = page.locator('#world-context-reason');
    const remove = page.getByRole('button', { name: /Разобрать очаг/ });

    try {
        const outward = baseControls(page, host);
        await install(outward);
        await openInventory(page);
        await outward.pack('Томат').hover();
        await expect(details).toContainText('Испортится · День 4 · 10:00');
        await outward.pack('Томат').press('Shift+F10');
        const action = page.getByRole('menuitem', { name: 'Высушить томат' });
        await expect(action).toBeDisabled();
        await expect(action).toHaveAccessibleDescription(/Разожгите очаг/);
        await page.keyboard.press('Escape');
        await closePack();
        await light(outward);
        await dry(outward);
        await outward.button('Прервать сушку').click();
        await host.advance({ after: 'cancel-cooking', ticks: workshopHearth.dryTomatoTicks });
        await expect(outward.pack('Томат')).toHaveAttribute('data-item-id', fruitId);
        await dry(outward);
        await closePack();
        await outward.act({ position, name: 'Снять решётку', after: 'detach-rack' });
        await host.advance({ ticks: workshopHearth.dryTomatoTicks });
        await openInventory(page);
        await expect(outward.pack('Решётка')).toHaveAttribute('data-item-id', rackId);
        await expect(outward.pack('Томат')).toHaveAttribute('data-item-id', fruitId);
        await expect(outward.button('Прервать сушку')).toBeHidden();
        await closePack();
        await outward.act({ position, name: 'Установить решётку', after: 'install-rack' });
        await dry(outward);
        await host.advance({ ticks: workshopHearth.dryTomatoTicks - 2 });
        await expect(outward.pack('Томат')).toBeVisible();
        await host.advance();
        const dried = outward.pack('Сушёный томат · 1 × 1 · 30 г');
        await expect(dried).toHaveAttribute('data-item-id', fruitId);
        await dried.hover();
        await expect(details).toContainText('Испортится · День 5 · 22:00');
        await page.screenshot({ path: testInfo.outputPath('dried-card.png') });
        await closePack();

        await outward.walk([-59.5, 50]);
        await outward.use({
            item: 'Сушёный томат',
            action: 'Положить в сундук',
            after: 'store-in-chest',
        });
        await expect(storage).toContainText('Сушёный томат · свежее');
        await outward.walk([-57, 54.5], ...road);
        await expect(outward.canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await host.until(74.5);
        // Flush the accelerated world clock even if the real-time checkpoint hasn't run.
        await host.stop();
        const away = read(path);
        expect(away.worldTimeMs).toBe(74.5 * hour);
        expect(away.rack.type).toBe('hearth-rack');
        expect(away.fruit).toMatchObject({ type: 'storage', storageId: supplyChest.id });

        host = await startSurvival(page, path, { stepped: true });
        const home = baseControls(page, host);
        expect((await host.hold(true)).worldTimeMs).toBe(away.worldTimeMs);
        await host.advance();
        await home.walk(...road.slice(0, -1).toReversed(), [-57, 54.5], [-59.5, 50]);
        await expect(storage).toContainText('Сушёный томат · свежее');
        await home.button('Взять: Сушёный томат').click();
        await host.advance({ after: 'take-from-chest' });
        await openInventory(page);
        await expect(dried).toHaveAttribute('data-item-id', fruitId);
        await dried.hover();
        await expect(details).toContainText('Испортится · День 5 · 22:00');
        const before = await host.hold(true);
        await home.use({ item: 'Сушёный томат', action: 'Съесть', after: 'eat-dried-tomato' });
        const after = await host.hold(true);
        expect(after.needs.hungerMs).toBeLessThan(before.needs.hungerMs);
        await home.walk([-59, 55]);
        await home.inspect(position);
        await expect(remove).toBeDisabled();
        await expect(hint).toContainText('снимите решётку');
        await page.screenshot({ path: testInfo.outputPath('rack.png') });
        await home.button('Снять решётку').click();
        await host.advance({ after: 'detach-rack' });
        await home.act({ position, name: /Разобрать очаг/, after: 'dismantle-base' });
        await expect(home.canvas).toHaveAttribute('data-yard-hearth', 'slot');
        await host.stop('SIGKILL');
        const final = read(path);
        expect(final.rack.type).toBe('container');
        expect(final.fruit).toMatchObject({ type: 'consumed', item: { kind: 'dried-tomato' } });
    } finally {
        await host.stop();
    }
});

for (const expires of ['tomato', 'fire']) {
    test(`drying stops when the ${expires} expires without spending the fruit`, async ({
        page,
    }, testInfo) => {
        test.setTimeout(60_000);
        page.setDefaultTimeout(10_000);
        const path = testInfo.outputPath(expires + '.sqlite');
        const spoils = expires === 'tomato';
        prepare(path, spoils ? 0 : start + 60_000);
        const host = await startSurvival(page, path, { stepped: true });
        try {
            const controls = baseControls(page, host);
            await install(controls);
            if (spoils) {
                await light(controls);
                // Fifteen ticks before spoilage. The later ignition stays lit at that boundary.
                await host.until(73.9875);
            }

            await dry(controls);
            await host.advance({ ticks: spoils ? 14 : workshopHearth.dryTomatoTicks });
            if (spoils)
                await expect(controls.canvas).toHaveAttribute('data-yard-hearth', 'burning');
            await expect(controls.button('Прервать сушку')).toBeHidden();
            const fruit = controls.pack('Томат');
            await expect(fruit).toHaveAttribute('data-item-id', fruitId);
            await fruit.hover();
            await expect(page.locator('#item-details')).toContainText(
                spoils ? 'Испорчено' : 'Свежее',
            );
            await fruit.press('Shift+F10');
            const action = page.getByRole('menuitem', { name: 'Высушить томат' });
            if (spoils) {
                await expect(action).toHaveCount(0);
                await expect(page.getByRole('menuitem', { name: 'Съесть' })).toBeDisabled();
            } else {
                await expect(action).toBeDisabled();
                await expect(action).toHaveAccessibleDescription(/Разожгите очаг/);
            }
            if (spoils) await host.until(74.5);
            await host.stop();
            const saved = read(path);
            if (spoils) expect(saved.worldTimeMs).toBe(74.5 * hour);
            expect(saved.fruit).toMatchObject({ type: 'container', item: { kind: 'tomato' } });
            expect(saved.rack.type).toBe('hearth-rack');
        } finally {
            await host.stop();
        }
    });
}
