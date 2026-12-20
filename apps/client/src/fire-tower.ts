import { fireTower } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import type { GameObjects, Scene } from 'phaser';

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
    const label = scene.add
        .text(0, 28, fireTower.name, {
            fontFamily: 'monospace',
            fontSize: '14px',
            color: '#ffe2b5',
            backgroundColor: '#30251c',
            padding: { x: 6, y: 3 },
        })
        .setOrigin(0.5);

    return scene.add.container(0, 0, [frame, label]).setVisible(false);
};

const rotation = { '←': 0, '↓': -90, '↑': 90 };
const drawSign = (scene: Scene, arrow: keyof typeof rotation) => {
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
    const direction = scene.add
        .graphics()
        .setPosition(0, -21)
        .setAngle(rotation[arrow])
        .fillStyle(0x382119)
        .fillTriangle(-10, 0, 1, -9, 1, 9)
        .fillRect(0, -3, 10, 6);
    const name = scene.add
        .text(0, 13, fireTower.name.split(' '), {
            fontFamily: 'monospace',
            fontSize: '14px',
            align: 'center',
            fontStyle: 'bold',
            color: '#fff2ca',
        })
        .setOrigin(0.5);
    const lettering = scene.add.container(0, 0, [direction, name]);
    const root = scene.add.container(0, 0, [board, lettering]).setDepth(0.5).setVisible(false);

    return { root, lettering };
};

export const createFireTowerMarkers = (
    scene: Scene,
    pixelsPerMeter: number,
): {
    readonly tower: GameObjects.Container;
    readonly signs: readonly (ReturnType<typeof drawSign> & {
        readonly position: (typeof fireTower.signs)[number];
    })[];
} => {
    const place = (root: GameObjects.Container, position: WorldPosition) =>
        root.setPosition(
            480 + position.xMeters * pixelsPerMeter,
            270 + position.yMeters * pixelsPerMeter,
        );
    const tower = place(drawTower(scene), fireTower.position);
    const signs = fireTower.signs.map(position => {
        const sign = drawSign(scene, position.arrow);
        place(sign.root, position);

        return { ...sign, position };
    });

    return { tower, signs };
};
