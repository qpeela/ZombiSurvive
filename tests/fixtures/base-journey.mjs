import { expect, test } from '@playwright/test';
import {
    baseSites,
    deadwood,
    farmstead,
    sawmill,
    supplyChest,
    workshopWater,
} from '@zombi-survive/content';

import { SoloWorldStore } from '../../apps/server/dist/solo-world-store.js';
import { baseControls } from './base-controls.mjs';
import { openInventory } from './game-panels.mjs';
import { hour, startSurvival } from './survival-route.mjs';

export const [mill, farm] = baseSites;
const wood = [-54, 29];
const saw = [-51, 43];
const lane = [52, 62, 72, 82, 92, 102, 112, 122, 132, 140].map(y => [-54, y]);
const workshop = [
    [0, -10],
    [-14, -10],
    [-28, -10],
    [-42, -10],
    [-54, -10],
];
const fromWorkshop = [0, 10, 20, 29].map(y => [-54, y]);
export const point = (site, dx, dy) => [site.position.xMeters + dx, site.position.yMeters + dy];

const start = async route => {
    const { page, host, button, walk, use } = route;
    const status = page.getByRole('status');
    await host.advance();
    await expect(status).toHaveAttribute('data-x-meters', '0');
    await expect(status).toHaveAttribute('data-y-meters', '0');
    await expect(page.locator('#health')).toHaveJSProperty('value', 100);
    await expect(page.locator('#inventory')).toHaveText('Контейнер: предметов 4');

    await route.equip('Экипировать топор');
    await walk(...workshop, [-62, -10], [-62, -2], [-65, -2]);
    await openInventory(page);
    await button('Взять: Бутылка воды').click();
    await host.advance({ after: 'pickup-item' });
    await page.locator('#toggle-inventory').click();
    await walk([-60, 0]);
    await use({ item: 'Лом', action: 'Положить в ящик', after: 'store-item' });
    await walk([-62, -2], [-62, -10], workshop.at(-1), ...fromWorkshop);
};

const chop = async route => {
    await route.act({
        position: deadwood.position,
        name: 'Заготовить дрова',
        after: 'chop-firewood',
        ticks: 40,
    });
    await expect(route.page.locator('#deadwood-status')).toContainText('Следующая заготовка');
};

const harvestIntervalHours = 8.25;
export const sawFourBoards = async (route, firstHour) => {
    const { host, walk, act } = route;

    for (const time of [firstHour, firstHour + harvestIntervalHours]) {
        if (time > firstHour) await walk([-52, 37], wood);

        await host.until(time);
        await chop(route);
        await walk([-52, 37], saw);
        await act({
            position: sawmill.position,
            name: 'Распилить 1 связку дров',
            after: 'saw-firewood',
        });
    }
};

const clearSite = async (route, site) => {
    if (site === mill) {
        await route.walk([-59, 40]);
        await route.fight({ id: 'slow:-1,1:0,-24', retreat: [-57.8, 40] });
        await route.walk(saw);
    } else {
        await route.walk(...lane.slice(0, -2), [-54, 128], [-45, 128]);
        await route.fight({ id: 'slow:-1,2:24,0', retreat: [-46.2, 128] });
        await route.walk([-54, 128], ...lane.slice(-2));
    }
};

const foundationAndChest = async (route, site) => {
    const { walk, inspect, button, host, canvas, act, use } = route;
    if (site === mill) await walk(lane[0]);
    await walk(point(site, 0, 1));
    await inspect(site.position);
    await button('Осмотреть площадку').click();
    await button('Уложить основание').click();
    await host.advance({ after: 'lay-foundation' });
    await expect(canvas).toHaveAttribute('data-base-site', site.id + ':foundation');
    await walk(point(site, -1, -2));
    await act({
        position: site.chestSlots[0].position,
        name: /Собрать сундук/,
        after: 'build-chest',
    });
    await expect(canvas).toHaveAttribute('data-base-chest', 'west');
    await use({ item: 'Дубинка', action: 'Положить в сундук', after: 'store-in-chest' });
};

const road = site => (site === mill ? [lane[0]] : lane);
export const toWood = (route, site) => route.walk(...road(site).toReversed(), saw, [-52, 37], wood);
export const toHome = (route, site) => route.walk(...road(site), point(site, 0, 1));

export const fence = [
    'north-0',
    'north-1',
    'north-2',
    'east-0',
    'east-1',
    'west-0',
    'west-1',
    'south-0',
    'south-2',
];
export const atWall = async (route, site, id) => {
    const { position, side } = site.sections.find(section => section.id === id);
    const dx = { west: 1, east: -1 }[side] ?? 0;
    const dy = { north: 1, south: -1 }[side] ?? 0;
    await route.walk([position.xMeters + dx, position.yMeters + dy]);

    return position;
};

export const gate = (route, site, isOpen) =>
    route.act({
        position: site.position,
        name: isOpen ? 'Открыть калитку' : 'Закрыть калитку',
        after: isOpen ? 'open-gate' : 'close-gate',
    });

export const installGate = async (route, site) => {
    await route.act({ position: site.position, name: /Поставить калитку/, after: 'build-gate' });
    await expect(route.canvas).toHaveAttribute('data-obstacles', /"id":"south-1"/);
};

const enclose = async (route, site, firstHour) => {
    const { walk, act, canvas } = route;
    await walk(point(site, 0, 1));

    // Two batches of two boards per trip. The last three boards pay for the gate and roof.
    for (const trip of [0, 1, 2]) {
        const offset = trip * 4;
        const time = firstHour + trip * 2 * harvestIntervalHours;

        await toWood(route, site);
        await sawFourBoards(route, time);
        await toHome(route, site);
        await walk(point(site, 0, -1));
        for (const id of fence.slice(offset, offset + 4)) {
            const position = await atWall(route, site, id);
            await act({ position, name: /Поставить стену/, after: 'build-wall' });
            await expect(canvas).toHaveAttribute('data-obstacles', new RegExp('"id":"' + id + '"'));
        }
        await walk(point(site, 0, -1));
        if (offset < 8) await walk(point(site, 0, 1));
    }
    await installGate(route, site);
    await act({ position: site.position, name: /Собрать крышу/, after: 'build-roof' });
    await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
};

export const leave = async (route, site) => {
    await route.walk(point(site, 0, -1));
    await gate(route, site, true);
    await route.walk(point(site, 0, 1));
    await gate(route, site, false);
};
export const enter = async (route, site) => {
    await route.walk(point(site, 0, 1));
    await gate(route, site, true);
    await route.walk(point(site, 0, -1));
    await gate(route, site, false);
};

const prepareYard = async (route, site) => {
    const { walk, act, canvas } = route;
    const { stonePile, yardHearth, potatoBed } = site;
    await leave(route, site);
    await walk(point(site, -2, 2.5));
    await act({ position: stonePile.position, name: /Собрать камни/, after: 'gather-stones' });
    await walk(point(site, 2, 2.5));
    await act({ position: yardHearth.position, name: /Сложить очаг/, after: 'build-hearth' });
    await expect(canvas).toHaveAttribute('data-yard-hearth', 'out');
    await walk(point(site, 6, 2.5));
    await act({ position: potatoBed.position, name: 'Разбить грядку', after: 'potato-bed' });
    await expect(canvas).toHaveAttribute('data-potato-bed', 'empty');
    await walk(point(site, 0, 1));
};

const growPotatoes = async (route, site) => {
    const { walk, act, use, canvas, host } = route;
    const { potatoBed } = site;
    const spring = [-51, 102];
    const toSpring = site === mill ? lane.slice(0, 5) : lane.slice(6).toReversed();
    await walk(...toSpring, spring);
    await use({ item: 'Бутылка воды', action: 'Пить', after: 'drink-water' });
    const fill = () =>
        use({ item: 'Пустая бутылка', action: 'Набрать из родника', after: 'collect-spring' });
    await fill();
    const row = farmstead.rows[0];
    await walk(...lane.slice(6, 8), [-54, 126]);
    await act({ position: row.position, name: 'Собрать картофель', after: 'harvest-potato' });
    if (site === mill) await walk(...lane.slice(5, 8).toReversed(), ...toSpring.toReversed());
    else await walk(...lane.slice(8));
    const atBed = () => walk(point(site, 0, 1), point(site, 6, 2.5));
    await atBed();
    await use({
        item: 'Картофель ·',
        action: 'Посадить картофель',
        confirm: 'Потратить клубень на посадку',
        after: 'potato-bed',
    });
    await expect(canvas).toHaveAttribute('data-potato-bed', 'dry');

    const water = async () => {
        await act({ position: potatoBed.position, name: /Полить · 1 порция/, after: 'potato-bed' });
        await expect(canvas).toHaveAttribute('data-potato-bed', 'wet');
    };
    await water();
    await walk(point(site, 0, 1), ...toSpring, spring);
    await fill();
    await walk(...toSpring.toReversed());
    await atBed();
    await host.until(94);
    await expect(canvas).toHaveAttribute('data-potato-bed', 'dry');
    await water();
    await host.until(113);
    await expect(canvas).toHaveAttribute('data-potato-bed', 'ready');
    await act({ position: potatoBed.position, name: /Собрать 2 клубня/, after: 'potato-bed' });
    await expect(canvas).toHaveAttribute('data-potato-bed', 'empty');
    await openInventory(route.page);
    await expect(route.pack('Картофель ·')).toHaveCount(2);
    await route.page.locator('#toggle-inventory').click();
};

export const chestItems = page =>
    page.locator('[data-storage-id="' + supplyChest.id + '"] button[data-item-id]');
export const ids = items =>
    items.evaluateAll(nodes => nodes.map(node => node.dataset.itemId).sort());

export const checkMap = async (route, guide) => {
    const { page, button } = route;
    await page.locator('#game').press('m');
    await button('Дом').click();
    await expect(button('Показать вход в дом')).toBeVisible();
    await expect(page.locator('#map-home-guide')).toHaveText(guide);
    await page.keyboard.press('Escape');
};

const storeHarvest = async route => {
    for (let i = 0; i < 2; i++) {
        await route.use({
            item: 'Картофель ·',
            action: 'Положить в сундук',
            after: 'store-in-chest',
        });
    }
};

const woodTrip = async (route, site) => {
    const { walk, host, act, canvas, page, pack } = route;
    await enter(route, site);
    await walk(point(site, -1, -2));
    await openInventory(page);
    const potatoes = await ids(pack('Картофель ·'));
    const playerId = await page.getByRole('status').getAttribute('data-player-id');
    const supplies = [...potatoes, playerId + ':club'].sort();
    expect(new Set(supplies).size).toBe(3);
    await storeHarvest(route);
    await expect.poll(() => ids(chestItems(page))).toEqual(supplies);

    await leave(route, site);
    await toWood(route, site);
    await host.until(115);
    await chop(route);
    if (site === farm) await expect(canvas).not.toHaveAttribute('data-world-chunks', /"chunkY":2/);
    await checkMap(route, site === farm ? /^↓ Юг · 110,[12] м$/ : /^↓ Юг · 24(,1)? м$/);
    await walk([-52, 37], saw);
    await toHome(route, site);
    await checkMap(route, /^↑ Север · 1 м$/);
    await walk(point(site, 2, 2.5));
    await act({
        position: site.yardHearth.position,
        name: /Разжечь очаг/,
        after: 'light-yard-hearth',
    });
    await expect(canvas).toHaveAttribute('data-yard-hearth', 'burning');
    await enter(route, site);
    await walk(point(site, -1, -2));
    await expect.poll(() => ids(chestItems(page))).toEqual(supplies);

    return supplies;
};

export const walkFromSpawn = async (route, site) => {
    await route.walk(...workshop, ...fromWorkshop, [-52, 37], saw);
    await toHome(route, site);
};

export const rebuildAtMill = async route => {
    await route.walk(...lane.toReversed(), saw);
    await clearSite(route, mill);
    await foundationAndChest(route, mill);
    await storeHarvest(route);
    await enclose(route, mill, 124);
};

const verifySave = ({ path, worldId, clock, supplies, boards }) => {
    const saved = new SoloWorldStore(path);
    saved.close();

    expect(saved.initialWorld.worldId).toBe(worldId);
    expect(saved.initialWorldTimeMs).toBe(clock.worldTimeMs);
    expect(saved.initialNeeds).toEqual(clock.needs);
    expect(saved.initialCombat.health).toBe(100);

    const locations = saved.initialItemLocations;
    const installed = locations.filter(row => 'siteId' in row);
    expect(installed.every(row => row.siteId === mill.id)).toBe(true);
    const parts = type => installed.filter(row => row.type === type);
    expect(
        parts('wall')
            .map(row => row.sectionId)
            .sort(),
    ).toEqual(fence.toSorted());
    expect(parts('gate')).toMatchObject([{ isOpen: false }]);
    expect(parts('roof')).toHaveLength(2);
    expect(parts('chest')).toHaveLength(2);

    const stock = locations.filter(row => row.storageId === supplyChest.id);
    expect(stock.map(row => row.item.itemId).sort()).toEqual(supplies);
    const food = stock.filter(row => row.item.kind === 'potato');
    expect(food.map(row => row.item.harvestedAtWorldMs)).toEqual([
        113 * hour + 3000,
        113 * hour + 3000,
    ]);

    const planks = locations.filter(row => row.item.kind === 'plank');
    if (boards) {
        expect(saved.initialCombat.lifeRevision).toBe(1);
        expect(saved.initialCorpses).toHaveLength(1);
        const body = locations.filter(row => row.corpseId === saved.initialCorpses[0].corpseId);
        expect(body.map(row => row.item.itemId).sort()).toEqual(
            [saved.initialWorld.playerId + ':knife', workshopWater.item.itemId].sort(),
        );
        expect(parts('yard-hearth')).toHaveLength(0);
        expect(parts('potato-bed')).toHaveLength(0);
        expect(planks.filter(row => row.type === 'container')).toHaveLength(0);
        expect(installed.filter(row => row.item.kind === 'plank')).toHaveLength(16);
        expect(
            [...parts('foundation'), ...parts('chest')].map(row => row.item.itemId).sort(),
        ).toEqual(boards);
    } else {
        expect(saved.initialCombat.lifeRevision ?? 0).toBe(0);
        expect(saved.initialCorpses).toHaveLength(0);
        expect(parts('bed')).toHaveLength(2);
        expect(parts('yard-hearth')).toHaveLength(1);
        expect(parts('potato-bed')).toMatchObject([{ potatoBed: 'empty' }]);
        expect(planks).toHaveLength(20);
        expect(planks.filter(row => row.type === 'container')).toHaveLength(1);
        expect(planks.filter(row => row.type === 'consumed')).toHaveLength(1);
    }
};

const checkRestored = async ({ route, clock, supplies, site }) => {
    const { host, page, walk, inspect, canvas } = route;
    expect(await host.hold(true)).toEqual(clock);
    await host.advance();
    await expect(canvas).toHaveAttribute('data-base-roof', 'dry');
    await expect(canvas).toHaveAttribute('data-base-chest', 'west');
    await inspect(mill.position);
    await expect(page.locator('#world-context-target')).toHaveText(
        'Калитка · закрыта · Прочность 4/4',
    );
    await page.keyboard.press('Escape');
    await walk([-62, 50]);
    await openInventory(page);
    await expect.poll(() => ids(chestItems(page))).toEqual(supplies);
    const freshness = site === farm ? 'испорчено' : 'свежее';
    await expect(page.getByText('Картофель · ' + freshness, { exact: true })).toHaveCount(2);
    await page.locator('#toggle-inventory').click();
    if (site !== farm) return;

    await leave(route, mill);
    await walk(...lane, [-48, 140]);
    await expect(canvas).toHaveAttribute('data-base-site', farm.id + ':stake');
    const obstacles = JSON.parse(await canvas.getAttribute('data-obstacles'));
    const barriers = obstacles.filter(row => row.fenceSection);
    expect(barriers.map(row => row.position)).toEqual(
        mill.sections.map(section => section.position),
    );
    await checkMap(route, /^↑ Север · (88,9|89) м$/);
    await walk([-48, 134], [-48, 137], [-52, 137], [-44, 137]);
};

export const playAtBase = async ({ page, testInfo, site }, play) => {
    page.setDefaultTimeout(10_000);
    const path = testInfo.outputPath('world.sqlite');
    let host = await startSurvival(page, path, { stepped: true });
    try {
        const worldId = await page.getByRole('status').getAttribute('data-world-id');
        const route = baseControls(page, host);
        await test.step('Build from the starting equipment and eight bundles', async () => {
            await start(route);
            await sawFourBoards(route, 1);
            await clearSite(route, site);
            await foundationAndChest(route, site);
            await enclose(route, site, 17.5);
        });
        await test.step('Prepare the yard and harvest the crop after two waterings', async () => {
            await prepareYard(route, site);
            await growPotatoes(route, site);
        });
        const supplies =
            await test.step('Store the harvest and follow the map back with firewood', () =>
                woodTrip(route, site));

        const boards = await play(route, supplies);
        const clock = await host.hold(true);
        await host.stop();
        verifySave({ path, worldId, clock, supplies, boards });
        host = await startSurvival(page, path, { stepped: true });
        await test.step('Check the restored house and terrain', () =>
            checkRestored({ route: baseControls(page, host), clock, supplies, site }));
    } finally {
        await host.stop();
    }
};
