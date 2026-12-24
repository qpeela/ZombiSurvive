import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import { baseSites, deadwood, workshopCrate, workshopWater } from '@zombi-survive/content';
import {
    installedWalls,
    removeGutter,
    stationGutterId,
    transferWeapon,
} from '@zombi-survive/simulation';

import {
    chunkLootForKey,
    initialChunkLootLocation,
} from '../../apps/server/dist/saved-chunk-loot.js';
import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from '../fixtures/base-controls.mjs';
import { aimWorld } from '../fixtures/game-controls.mjs';
import { openInventory } from '../fixtures/game-panels.mjs';
import { hour, startSurvival } from '../fixtures/survival-route.mjs';

const [mill, farm] = baseSites;
const { id: siteId, roofRain, potatoBed, yardHearth } = mill;
const itemId = 'station-gutter:1';
const road = [58, 67, 76, 85, 94, 103, 112, 121, 130, 139, 148, 157, 163].map(y => [-54, y]);
const home = [-57, 54.5];
const plank = index => ({
    kind: 'plank',
    itemId: `deadwood:restock:${3000 * (1 + Math.floor(index / 2))}:plank:${1 + (index % 2)}`,
});

const prepare = (path, breached) => {
    const seed = new SoloWorldStore(path);
    const { playerId } = seed.initialWorld;
    const equipped = transferWeapon({
        locations: seed.initialItemLocations,
        playerId,
        type: 'equip-weapon',
        itemId: playerId + ':axe',
    });
    const pack = equipped.map(row =>
        row.type === 'container' && row.item.kind === 'crowbar'
            ? { type: 'storage', storageId: workshopCrate.id, item: row.item }
            : row,
    );
    const water = chunkLootForKey('-1,0').map(item =>
        item.itemId === workshopWater.item.itemId
            ? {
                  type: 'container',
                  playerId,
                  cell: { column: 3, row: 0 },
                  item: { kind: item.kind, itemId: item.itemId, servings: 0, revision: 1 },
              }
            : initialChunkLootLocation(item),
    );
    const supports = mill.sections.map((section, index) => {
        const item = plank(index + 2);
        if (breached) return { type: 'consumed', item };

        return section.isEntrance
            ? { type: 'gate', siteId, item, isOpen: true, revision: 1 }
            : { type: 'wall', siteId, item, sectionId: section.id };
    });
    const house = [
        { type: 'foundation', siteId, item: plank(0) },
        ...supports,
        { type: 'roof', siteId, item: plank(12) },
        { type: 'roof', siteId, item: plank(13) },
    ];
    const yard = breached
        ? [
              { type: 'foundation', siteId, item: plank(1) },
              {
                  type: 'roof-gutter',
                  siteId,
                  item: { kind: 'gutter', itemId },
                  collector: { stockMs: hour, worldTimeMs: 5 * hour },
              },
          ]
        : [
              {
                  type: 'potato-bed',
                  siteId,
                  item: plank(1),
                  potatoBed: { plantedAtWorldMs: 4 * hour },
              },
              { type: 'yard-hearth', siteId, item: mill.stonePile.item, hearthUntilWorldMs: 0 },
              {
                  type: 'container',
                  playerId,
                  cell: { column: 0, row: 2 },
                  item: { kind: 'firewood', itemId: 'deadwood:restock:24000' },
              },
          ];
    const locations = [...pack, ...water, ...house, ...yard];
    try {
        seed.saveCombat(
            seed.initialCombat,
            breached ? locations : removeGutter({ locations, itemId, playerId }),
            breached ? { xMeters: -61, yMeters: 53 } : { xMeters: home[0], yMeters: home[1] },
            undefined,
            undefined,
            undefined,
            {
                worldTimeMs: (breached ? 15 : 5.5) * hour,
                restocks: new Map([[deadwood.id, breached ? 21000 : 24000]]),
            },
        );
    } finally {
        seed.close();
    }
};

const read = path => {
    const saved = new SoloWorldStore(path);
    saved.close();
    const locations = saved.initialItemLocations;
    expect(stationGutterId(locations)).toBeNull();
    expect(locations.filter(row => row.item.kind === 'gutter')).toHaveLength(1);
    const gutter = locations.find(row => row.item.itemId === itemId);
    const bottle = locations.find(row => row.item.itemId === workshopWater.item.itemId).item;

    return { walls: installedWalls(locations), gutter, bottle, saved };
};

test('rain while the home chunk is unloaded waters potatoes and boils in the yard', async ({
    page,
}, testInfo) => {
    test.setTimeout(120_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-roof-rain-'));
    const path = join(directory, 'world.sqlite');
    let host;
    try {
        prepare(path, false);
        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        const outward = baseControls(page, host);
        const level = value => expect(outward.canvas).toHaveAttribute('data-roof-rain', value);
        const position = roofRain.position;
        await level('slot');
        await outward.act({ position, name: 'Установить водосток', after: 'roof-rain' });
        await level('0/4');
        await expect(page.locator('#map-landmarks')).toContainText(
            'Место для водостока у лесопилки',
        );
        await outward.walk([-61, 53]);
        await outward.inspect(mill.position);
        await expect(outward.button('Снять крышу · +1 доска')).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText(
            'Сначала снимите водосток',
        );
        await page.keyboard.press('Escape');
        await outward.walk(home, ...road);
        await expect(outward.canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":1/);
        await level('hidden');
        await expect(outward.canvas).toHaveAttribute('data-weather', 'rain');
        await host.until(8);
        await host.stop();
        const away = read(path);
        expect(away.gutter.type).toBe('roof-gutter');
        expect(away.saved.initialWorldTimeMs).toBe(8 * hour);

        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        const { walk, inspect, act, button, canvas, use } = baseControls(page, host);
        await walk(...road.slice(0, -1).toReversed(), home);
        await level('2/4');
        await inspect(position);
        await page.screenshot({ path: testInfo.outputPath('stock.png') });
        await button('Набрать из водостока').click();
        await host.advance({ after: 'roof-rain' });
        await level('1/4');
        await inspect(position);
        await expect(button('Набрать из водостока')).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('Нужна пустая бутылка');
        await page.keyboard.press('Escape');
        await walk([-55, 55]);
        await act({ position: potatoBed.position, name: /Полить · 1 порция/, after: 'potato-bed' });
        await expect(canvas).toHaveAttribute('data-potato-bed', 'wet');
        await walk(home);
        await use({ item: 'Пустая бутылка', action: 'Набрать из водостока', after: 'roof-rain' });
        await level('0/4');
        await walk([-59, 55]);
        await act({
            position: yardHearth.position,
            name: /Разжечь очаг/,
            after: 'light-yard-hearth',
        });
        await use({ item: 'Техническая вода', action: 'Вскипятить на очаге', after: 'boil-water' });
        await host.advance({ ticks: 40 });
        await walk(home);
        await act({ position, name: 'Слить остаток и снять водосток', after: 'roof-rain' });
        await level('slot');
        await host.stop('SIGKILL');

        const after = read(path);
        expect(after.gutter.type).toBe('container');
        expect(after.walls.roofRain).toBeNull();
        expect(after.walls.potatoBed.wateredAtWorldMs).toBeGreaterThan(8 * hour);
        expect(after.bottle).toMatchObject({ servings: 1, revision: 5 });
        expect(after.bottle.isRainwater).toBeUndefined();
        expect(after.saved.initialRainCollector.stockMs).toBe(0);
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});

test('draw the last serving after a breach, recover the gutter and move the deck to the farm', async ({
    page,
}) => {
    test.setTimeout(90_000);
    const directory = mkdtempSync(join(tmpdir(), 'zombi-roof-move-'));
    const path = join(directory, 'world.sqlite');
    let host;
    try {
        prepare(path, true);
        host = await startSurvival(page, path, { stepped: true });
        await host.advance();
        const { walk, inspect, act, button, canvas, pack } = baseControls(page, host);
        const position = roofRain.position;
        await expect(canvas).toHaveAttribute('data-roof-rain', 'hidden');
        await aimWorld({ page, position });
        await page.locator('#game').press('l');
        await expect(canvas).toHaveAttribute('data-roof-rain', '1/4');
        await host.until(18);
        await walk(home);
        await expect(canvas).toHaveAttribute('data-weather', 'rain');
        await inspect(position);
        await expect(page.locator('#world-context-target')).toContainText('1/4 · пролом');
        await button('Набрать из водостока').click();
        await host.advance({ after: 'roof-rain' });
        await act({ position, name: 'Снять пустой водосток', after: 'roof-rain' });
        await inspect(position);
        await expect(button('Установить водосток')).toBeDisabled();
        await expect(page.locator('#world-context-reason')).toContainText('опоры крыши');
        await page.keyboard.press('Escape');
        await walk([-61, 53]);
        await act({ position: mill.position, name: /Снять крышу/, after: 'dismantle-base' });
        await act({
            position: mill.position,
            name: /Разобрать основание/,
            after: 'dismantle-base',
        });
        await expect(canvas).toHaveAttribute('data-roof-rain', 'hidden');
        await walk(...road.slice(0, 9), [-48, 140]);
        await inspect(farm.position);
        await button('Осмотреть площадку').click();
        await button('Уложить основание').click();
        await host.advance({ after: 'lay-foundation' });
        await expect(canvas).toHaveAttribute('data-base-site', 'farmstead-site:foundation');
        await openInventory(page);
        await expect(pack('Водосток')).toHaveAttribute('data-item-id', itemId);
        await host.stop('SIGKILL');

        const after = read(path);
        expect(after.gutter.type).toBe('container');
        expect(after.walls.siteId).toBe(farm.id);
        expect(after.walls.hasRoof).toBe(false);
        expect(after.bottle).toMatchObject({ servings: 1, revision: 2, isRainwater: true });
    } finally {
        await host?.stop();
        rmSync(directory, { recursive: true, force: true });
    }
});
