import { fireTower, towerCache } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import type { GameObjects, Scene } from 'phaser';

const chartOffset = { x: -36, y: -27 };

const drawTower = (scene: Scene): GameObjects.Container => {
    const frame = scene.add.graphics().fillStyle(0x101911, 0.7).fillEllipse(0, 0, 108, 27);
    // Splayed legs, crossed braces and a broken access ladder.
    for (const side of [-1, 1]) {
        frame
            .fillStyle(0x636058)
            .fillRect(side * 40 - 9, -5, 18, 12)
            .lineStyle(9, 0x33271e)
            .lineBetween(side * 40, 0, side * 24, -98)
            .lineStyle(5, 0xa07850)
            .lineBetween(side * 40, -3, side * 24, -98)
            .lineStyle(5, 0x785337)
            .lineBetween(side * 38, -9, -side * 32, -51)
            .lineBetween(side * 32, -51, -side * 25, -93)
            .fillStyle(0xc29d6b)
            .fillRect(side * 10 - 2, -95, 4, 97);
    }

    for (let step = 0; step < 9; step++) {
        if (step !== 2) frame.fillStyle(0x9a794f).fillRect(-9, -7 - step * 10, 18, 3);
    }

    // Weathered lookout cabin with broken panes, a rusted roof and a torn pennant.
    frame
        .fillStyle(0x31271e)
        .fillRect(-55, -103, 110, 11)
        .fillStyle(0xb68650)
        .fillRect(-54, -103, 108, 4)
        .fillStyle(0x572d25)
        .fillRect(-38, -145, 76, 42)
        .fillStyle(0xa65235)
        .fillRect(-36, -139, 72, 32)
        .fillStyle(0xe4c49a)
        .fillRect(-36, -119, 72, 6)
        .fillStyle(0x1b2625)
        .fillRect(-33, -137, 66, 17)
        .fillStyle(0x526962)
        .fillRect(-31, -135, 18, 14)
        .fillRect(13, -135, 18, 14)
        .fillStyle(0x96a691)
        .fillTriangle(-31, -135, -18, -135, -31, -126)
        .fillTriangle(13, -121, 13, -130, 20, -121)
        .fillStyle(0x855536)
        .fillRect(-12, -138, 3, 18)
        .fillRect(9, -138, 3, 18)
        .fillStyle(0x302620)
        .fillRect(-47, -146, 94, 6)
        .fillStyle(0x87432c)
        .fillTriangle(-46, -145, 46, -145, 0, -160)
        .fillStyle(0xc16e46)
        .fillTriangle(-46, -145, -9, -145, 0, -160)
        .fillStyle(0xc7ab83)
        .fillRect(-2, -186, 3, 28)
        .fillStyle(0xb0442c)
        .fillRect(1, -185, 16, 11)
        .fillRect(17, -185, 8, 4)
        .fillRect(17, -177, 4, 3);
    // A small pinned chart on the left brace, above the player's feet.
    const chart = scene.add
        .graphics()
        .setPosition(chartOffset.x, chartOffset.y)
        .fillStyle(0x39281e)
        .fillRect(-21, -16, 41, 32)
        .fillStyle(0xe4c589)
        .fillRect(-18, -13, 35, 26)
        .lineStyle(2, 0x865635)
        .lineBetween(9, 0, -8, -8)
        .lineBetween(9, 0, -8, 8)
        .fillStyle(0x5a4130)
        .fillRect(7, -2, 5, 5)
        .fillRect(-10, -10, 4, 4)
        .fillRect(-10, 6, 4, 4);
    const label = scene.add
        .text(0, 36, [fireTower.name, 'Схема · E'], {
            fontFamily: 'monospace',
            fontSize: '14px',
            align: 'center',
            color: '#ffe2b5',
            backgroundColor: '#30251c',
            padding: { x: 6, y: 3 },
        })
        .setOrigin(0.5);

    return scene.add.container(0, 0, [frame, chart, label]).setVisible(false);
};

const drawCache = (scene: Scene) => {
    const site = scene.add.graphics().lineStyle(2, 0xdcc28b);
    for (const x of [-1, 1]) {
        for (const y of [-1, 1]) {
            site.lineBetween(x * 18, y * 10, x * 10, y * 10).lineBetween(
                x * 18,
                y * 10,
                x * 18,
                y * 4,
            );
        }
    }

    const box = scene.add
        .graphics()
        .fillStyle(0x101911, 0.7)
        .fillEllipse(0, 7, 48, 13)
        .fillStyle(0x39281e)
        .fillRect(-19, -15, 38, 26)
        .fillStyle(0x94613a)
        .fillRect(-17, -4, 34, 13)
        .fillStyle(0xce9b61)
        .fillRect(-17, -13, 34, 7)
        .fillStyle(0x4b5148)
        .fillRect(-13, -13, 4, 22)
        .fillRect(9, -13, 4, 22)
        .fillStyle(0xffdf9a)
        .fillRect(-3, -6, 6, 6);
    const label = scene.add
        .text(0, -34, '', {
            fontFamily: 'monospace',
            fontSize: '14px',
            color: '#ffe2b5',
            backgroundColor: '#30251c',
            padding: { x: 5, y: 3 },
        })
        .setOrigin(0.5);
    const root = scene.add.container(0, 0, [site, box, label]).setDepth(0.5).setVisible(false);

    return { root, site, box, label };
};

const rotation = { '←': 0, '↓': -90, '↑': 90 };
type Sign = (typeof fireTower.signs)[number] | (typeof fireTower.destinations)[number];
const drawSign = (scene: Scene, sign: Sign) => {
    const board = scene.add
        .graphics()
        .fillStyle(0x151d17, 0.7)
        .fillEllipse(0, 48, 36, 10)
        .fillStyle(0x39281e)
        .fillRect(-6, 30, 12, 20)
        .fillStyle(0xb17e48)
        .fillRect(-4, 34, 5, 13)
        .fillStyle(0x271e18)
        .fillRect(-43, -37, 86, 76)
        .fillStyle(0xb38955)
        .fillRect(-41, -35, 82, 70)
        .fillStyle(0x552d22)
        .fillRect(-39, -33, 78, 66)
        .fillStyle(0xedbe6b)
        .fillRect(-39, -33, 78, 24);
    const symbol = scene.add.graphics().setPosition(0, -21).fillStyle(0x382119);
    if ('arrow' in sign) {
        symbol
            .setAngle(rotation[sign.arrow])
            .fillTriangle(-10, 0, 1, -9, 1, 9)
            .fillRect(0, -3, 10, 6);
    } else {
        symbol.fillRect(-6, -6, 12, 12).setAngle(45).fillStyle(0xedbe6b).fillRect(-2, -2, 4, 4);
    }

    const title = 'name' in sign ? sign.name : fireTower.name;
    const name = scene.add
        .text(0, 13, title.split(' '), {
            fontFamily: 'monospace',
            fontSize: '14px',
            align: 'center',
            fontStyle: 'bold',
            color: '#fff2ca',
        })
        .setOrigin(0.5);
    const lettering = scene.add.container(0, 0, [symbol, name]);
    const root = scene.add.container(0, 0, [board, lettering]).setDepth(0.5).setVisible(false);

    return { root, lettering };
};

export const createFireTowerMarkers = (
    scene: Scene,
    pixelsPerMeter: number,
): {
    readonly tower: GameObjects.Container;
    readonly cache: ReturnType<typeof drawCache>;
    readonly chartPosition: WorldPosition;
    readonly signs: readonly (ReturnType<typeof drawSign> & {
        readonly position: WorldPosition;
        readonly arrow: keyof typeof rotation | undefined;
    })[];
} => {
    const place = (root: GameObjects.Container, position: WorldPosition) =>
        root.setPosition(
            480 + position.xMeters * pixelsPerMeter,
            270 + position.yMeters * pixelsPerMeter,
        );
    const tower = place(drawTower(scene), fireTower.position);
    const cache = drawCache(scene);
    place(cache.root, towerCache.position);
    const chartPosition = {
        xMeters: fireTower.position.xMeters + chartOffset.x / pixelsPerMeter,
        yMeters: fireTower.position.yMeters + chartOffset.y / pixelsPerMeter,
    };
    const signs = [...fireTower.signs, ...fireTower.destinations].map(board => {
        const sign = drawSign(scene, board);
        const position = 'position' in board ? board.position : board;
        const arrow = 'arrow' in board ? board.arrow : undefined;
        place(sign.root, position);

        return { ...sign, position, arrow };
    });

    return { tower, cache, chartPosition, signs };
};
