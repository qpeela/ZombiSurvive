import { freightStation, inventorySettings, itemDefinitions } from '@zombi-survive/content';
import type { InventoryItem, WorldPosition } from '@zombi-survive/domain';
import { findInventorySpace, inventoryWeightGrams } from '@zombi-survive/simulation';
import type { GameObjects, Scene } from 'phaser';

const { columns, rows, weightGrams } = itemDefinitions.gutter;
const size = `${String(columns)} × ${String(rows)}`;
export const gutterLabel = `Водосток · ${String(weightGrams)} г · ${size}`;

export const gutterReason = (items: readonly InventoryItem[], itemId: string): string | null => {
    const freeGrams = inventorySettings.maxWeightGrams - inventoryWeightGrams(items);
    if (freeGrams < weightGrams)
        return `Перегруз. Освободите ещё ${String(weightGrams - freeGrams)} г в рюкзаке.`;

    const cell = findInventorySpace({ items, item: { kind: 'gutter', itemId } });

    return cell === null ? `Освободите место ${size} в одном ряду.` : null;
};

/** The platform and ballast are walkable. Leave the v1 wall between the two openings. */
export const drawFreightStation = (
    graphics: GameObjects.Graphics,
    pixelsPerMeter: number,
): void => {
    const { floor, yardEntrance, tracksEntrance } = freightStation;
    const width = floor.widthMeters * pixelsPerMeter;
    const height = floor.heightMeters * pixelsPerMeter;
    const yard = (yardEntrance.yMeters - floor.minYMeters) * pixelsPerMeter;
    const tracks = (tracksEntrance.yMeters - floor.minYMeters) * pixelsPerMeter;
    const platform = width + pixelsPerMeter / 2;
    const rail = platform + 2 * pixelsPerMeter;
    graphics
        .save()
        .translateCanvas(
            480 + floor.minXMeters * pixelsPerMeter,
            270 + floor.minYMeters * pixelsPerMeter,
        );
    graphics
        .fillStyle(0x514b3d)
        .fillRect(-76, yard - 32, rail + 76, 64)
        .fillRect(0, tracks - 24, rail, 48)
        .fillStyle(0x3e4037)
        .fillRect(rail, -96, 76, height + 240);
    for (let y = -93; y < height + 144; y += 16) {
        graphics
            .fillStyle(0x282522)
            .fillRect(rail + 8, y, 60, 10)
            .fillStyle(0x795641)
            .fillRect(rail + 9, y, 58, 6)
            .fillStyle(0x91816a)
            .fillRect(rail + 2, y + 9, 4, 3)
            .fillRect(rail + 47, y + 11, 6, 3);
    }

    for (const x of [rail + 18, rail + 54]) {
        graphics
            .fillStyle(0x251f1e)
            .fillRect(x - 2, -96, 8, height + 240)
            .fillStyle(0x965e43)
            .fillRect(x, -96, 5, height + 240)
            .fillStyle(0xb9b8a4)
            .fillRect(x, -96, 2, height + 240);
    }

    for (const y of [-96, height + 132]) {
        graphics
            .fillStyle(0x291e1a)
            .fillRect(rail + 8, y, 60, 12)
            .fillStyle(0xb95236)
            .fillRect(rail + 10, y + 2, 56, 6)
            .fillStyle(0xebd2a2)
            .fillRect(rail + 19, y + 2, 9, 6)
            .fillRect(rail + 48, y + 2, 9, 6);
    }

    graphics.fillStyle(0x262b29).fillRect(platform, yard - 24, rail - platform, height + 96);
    for (let y = yard - 24; y < tracks + 24; y += 24) {
        graphics
            .fillStyle(0x777566)
            .fillRect(platform + 2, y, rail - platform - 4, 22)
            .fillStyle(0xa6a090)
            .fillRect(platform + 2, y, rail - platform - 4, 2)
            .fillStyle(0xe4b55c)
            .fillRect(rail - 10, y, 5, 16);
    }

    // Open-sided timber shed with a broken corrugated roof and two painted thresholds.
    graphics.fillStyle(0x322722).fillRect(0, 0, width, height);
    for (let y = 0; y < height; y += 12) {
        graphics
            .fillStyle(0x765540)
            .fillRect(0, y, width, 10)
            .fillStyle(0x997054)
            .fillRect(0, y, width, 2);
    }

    for (let y = 0; y < height; y += 8) {
        const length = y < 36 ? 36 : 14;
        graphics
            .fillStyle(0x592f29)
            .fillRect(-6, y, length, 8)
            .fillStyle(0xa45139)
            .fillRect(-6, y, length, 5)
            .fillStyle(0xc87851)
            .fillRect(-6, y, length, 2);
    }

    for (const [y, direction] of [
        [yard, 1],
        [tracks, -1],
    ] as const) {
        const x = width / 2;
        graphics
            .fillStyle(0xeac472)
            .fillRect(x - 3, y - 9, 6, 18)
            .fillTriangle(x - 11, y, x + 11, y, x, y + direction * 13);
        for (const edge of [4, width - 10]) {
            graphics
                .fillStyle(0x2d201d)
                .fillRect(edge, y + direction * 20 - 6, 12, 12)
                .fillStyle(0xc78b55)
                .fillRect(edge + 2, y + direction * 20 - 4, 8, 8);
        }
    }

    graphics.restore();
};

const createAlarm = (scene: Scene, pixelsPerMeter: number) => {
    const { alarm, floor } = freightStation;
    const halfWidth = (floor.widthMeters * pixelsPerMeter) / 2;
    const cord = scene.add.graphics();
    const fallen = scene.add.graphics();
    for (const edge of [-halfWidth, halfWidth]) {
        cord.fillStyle(0x211c19)
            .fillRect(edge - 4, -7, 8, 13)
            .fillStyle(0xd0995a)
            .fillRect(edge - 2, -6, 4, 10)
            .fillStyle(0xffda8c)
            .fillRect(edge - 2, -6, 4, 3);
    }

    cord.fillStyle(0x241e1a)
        .fillRect(-halfWidth, -3, 2 * halfWidth, 5)
        .fillStyle(0xffda8c)
        .fillRect(-halfWidth, -2, 2 * halfWidth, 2);
    const cans = [
        { x: -18, y: 3, stripe: 0xc04931 },
        { x: 0, y: 6, stripe: 0x407f79 },
        { x: 18, y: 3, stripe: 0xc04931 },
    ];
    for (const { x, y, stripe } of cans) {
        cord.fillStyle(0xffda8c).fillRect(x - 1, 0, 2, y);
        for (const graphic of [cord, fallen]) {
            graphic.save();
            if (graphic === cord) graphic.translateCanvas(x, y);
            else graphic.translateCanvas(x - 4, 13 - y).rotateCanvas(x === 0 ? 1.8 : -1.3);

            graphic
                .fillStyle(0x1e1d1b)
                .fillRect(-6, -1, 12, 15)
                .fillStyle(0x868a80)
                .fillRect(-5, 0, 10, 12)
                .fillStyle(stripe)
                .fillRect(-5, 3, 10, 6)
                .fillStyle(0xfff0cc)
                .fillRect(-5, 0, 10, 2)
                .fillRect(-5, 10, 10, 2)
                .fillRect(-3, 1, 2, 8)
                .restore();
        }
    }

    const root = scene.add
        .container(
            480 + alarm.position.xMeters * pixelsPerMeter,
            270 + alarm.position.yMeters * pixelsPerMeter,
            [cord, fallen],
        )
        .setVisible(false);

    return { root, cord, fallen };
};

export const createStationMarkers = (
    scene: Scene,
    pixelsPerMeter: number,
): {
    readonly yardSign: GameObjects.Text;
    readonly tracksSign: GameObjects.Text;
    readonly alarm: ReturnType<typeof createAlarm>;
    readonly bracket: GameObjects.Container;
    readonly pipe: GameObjects.Graphics;
    readonly label: GameObjects.Text;
} => {
    const text = (position: WorldPosition, name: string, offset: number) =>
        scene.add
            .text(
                480 + position.xMeters * pixelsPerMeter,
                270 + position.yMeters * pixelsPerMeter + offset,
                name,
                {
                    fontFamily: 'monospace',
                    fontSize: '13px',
                    color: '#ffebbd',
                    backgroundColor: '#29241d',
                    padding: { x: 4, y: 2 },
                },
            )
            .setOrigin(0.5)
            .setDepth(0.5)
            .setVisible(false);
    const { yardEntrance, tracksEntrance, gutter } = freightStation;
    const yardSign = text(yardEntrance, 'Грузовой сарай · двор', -54);
    // The light test uses the cord, but the caption below it can fall outside the beam.
    const tracksSign = text(tracksEntrance, 'Вход с путей', 35).setDepth(12);
    const clips = scene.add
        .graphics()
        .fillStyle(0x231e1a)
        .fillRect(-9, -15, 20, 6)
        .fillRect(-9, 10, 20, 6)
        .fillStyle(0xd2984e)
        .fillRect(-8, -14, 18, 3)
        .fillRect(-8, 11, 18, 3);
    const pipe = scene.add
        .graphics()
        .fillStyle(0x192726)
        .fillRect(-7, -21, 14, 42)
        .fillStyle(0x7cadac)
        .fillRect(-5, -20, 10, 40)
        .fillStyle(0xdaf6df)
        .fillRect(-4, -20, 3, 40)
        .fillStyle(0x527276)
        .fillRect(2, -19, 3, 38)
        .fillStyle(0xb7d8ca)
        .fillRect(-7, -20, 14, 4)
        .fillRect(-7, 16, 14, 4);
    const bracket = scene.add
        .container(480 + gutter.xMeters * pixelsPerMeter, 270 + gutter.yMeters * pixelsPerMeter, [
            clips,
            pipe,
        ])
        .setVisible(false);

    return {
        yardSign,
        tracksSign,
        alarm: createAlarm(scene, pixelsPerMeter),
        bracket,
        pipe,
        label: text(gutter, '', -34),
    };
};
