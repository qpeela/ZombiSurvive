import { deadwood } from '@zombi-survive/content';
import type { GameObjects, Scene } from 'phaser';

export const createDeadwoodMarker = (
    scene: Scene,
): {
    readonly root: GameObjects.Container;
    readonly label: GameObjects.Text;
    readonly sign: GameObjects.Text;
    readonly branches: GameObjects.Graphics;
} => {
    const undergrowth = scene.add.graphics();
    for (const [x, y] of [
        [-45, -2],
        [-33, -24],
        [37, -16],
    ] as const) {
        undergrowth
            .fillStyle(0x101f17, 0.6)
            .fillEllipse(x, y + 6, 26, 10)
            .fillStyle(0x6e5136)
            .fillRect(x - 2, y - 6, 4, 14)
            .fillStyle(0x1b382a)
            .fillTriangle(x, y - 19, x - 13, y + 3, x + 13, y + 3)
            .fillStyle(0x375d3e)
            .fillTriangle(x, y - 23, x - 10, y - 5, x + 10, y - 5)
            .fillStyle(0x628052)
            .fillTriangle(x, y - 25, x - 6, y - 12, x + 4, y - 12);
    }

    const stump = scene.add
        .graphics()
        .fillStyle(0x121e17, 0.65)
        .fillEllipse(0, 6, 48, 16)
        .fillStyle(0x473025)
        .fillRect(-18, -6, 14, 14)
        .fillStyle(0x90623a)
        .fillRect(-16, -5, 3, 12)
        .fillRect(-10, -5, 3, 11)
        .fillStyle(0xe4b879)
        .fillEllipse(-11, -6, 15, 8)
        .fillStyle(0xa67246)
        .fillEllipse(-11, -6, 8, 4)
        .fillStyle(0xc39561)
        .fillRect(5, 8, 4, 2)
        .fillRect(12, 4, 3, 2);
    const branches = scene.add.graphics();
    for (const [x, y, rise] of [
        [-11, 6, -12],
        [-6, -8, 14],
        [-8, 3, -4],
    ] as const) {
        const endX = x + 27;
        const endY = y + rise;
        branches
            .lineStyle(8, 0x39271e)
            .lineBetween(x, y, endX, endY)
            .lineStyle(5, 0x92603e)
            .lineBetween(x, y, endX, endY)
            .lineStyle(2, 0xd09b5f)
            .lineBetween(x, y - 2, endX, endY - 2)
            .lineBetween(x + 13, y + rise / 2, x + 20, y + rise / 2 - 7)
            .fillStyle(0xf0cd91)
            .fillCircle(endX, endY, 3);
    }

    const label = scene.add
        .text(0, -26, deadwood.name, {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#e8dcb8',
            backgroundColor: '#202b25',
        })
        .setOrigin(0.5);
    const sign = scene.add
        .text(63, 48, 'К лесопилке ↘', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#f0d195',
            backgroundColor: '#30251c',
        })
        .setOrigin(0.5);
    const root = scene.add
        .container(0, 0, [undergrowth, stump, branches, label, sign])
        .setVisible(false);

    return { root, branches, label, sign };
};
