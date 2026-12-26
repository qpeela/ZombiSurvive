import { workshopHearth } from '@zombi-survive/content';
import type { GameObjects, Scene } from 'phaser';

export const createHearthMarker = (
    scene: Scene,
    pixelsPerMeter: number,
): {
    readonly root: GameObjects.Container;
    readonly label: GameObjects.Text;
    readonly slot: GameObjects.Graphics;
    readonly stones: GameObjects.Graphics;
    readonly glow: GameObjects.Graphics;
    readonly flame: GameObjects.Graphics;
    readonly rack: GameObjects.Graphics;
} => {
    const radius = workshopHearth.warmthRadiusMeters * pixelsPerMeter;
    const glow = scene.add
        .graphics()
        .fillStyle(0xff9a34, 0.13)
        .fillCircle(0, 0, radius)
        .fillCircle(0, 0, radius * 0.7)
        .fillCircle(0, 0, radius * 0.45);
    const slot = scene.add
        .graphics()
        .fillStyle(0x132222, 0.75)
        .fillEllipse(0, 0, 34, 22)
        .lineStyle(2, 0x9bd5c3)
        .strokeEllipse(0, 0, 34, 22)
        .lineBetween(-5, 0, 5, 0)
        .lineBetween(0, -5, 0, 5)
        .setVisible(false);
    const stones = scene.add.graphics().fillStyle(0x231e19).fillEllipse(0, 2, 36, 24);
    for (const [x, y] of [
        [-14, 0],
        [-10, -6],
        [-3, -9],
        [5, -8],
        [12, -5],
        [14, 2],
        [9, 8],
        [1, 10],
        [-7, 9],
        [-13, 6],
    ] as const) {
        stones
            .fillStyle(0x524c44)
            .fillRect(x - 4, y - 2, 8, 6)
            .fillStyle(0xa6a090)
            .fillRect(x - 3, y - 3, 6, 4)
            .fillStyle(0xc9bf9f)
            .fillRect(x - 3, y - 3, 4, 1);
    }

    stones.fillStyle(0x796054).fillRect(-7, 1, 12, 3).fillRect(-3, -3, 10, 2);
    const flame = scene.add
        .graphics()
        .fillStyle(0xc94b22)
        .fillRect(-9, 0, 18, 5)
        .fillStyle(0xf57921)
        .fillRect(-7, -9, 4, 12)
        .fillRect(-4, -6, 10, 10)
        .fillRect(3, -12, 5, 12)
        .fillRect(-2, -16, 5, 12)
        .fillStyle(0xffba39)
        .fillRect(-4, -4, 9, 7)
        .fillRect(-2, -11, 4, 11)
        .fillStyle(0xffef99)
        .fillRect(-2, -3, 5, 6)
        .fillRect(5, -18, 2, 2)
        .fillRect(-7, -14, 2, 2);
    const rack = scene.add.graphics().setVisible(false);
    rack.fillStyle(0x302b28).fillRect(-16, -12, 3, 18).fillRect(13, -12, 3, 18);
    rack.fillStyle(0xe4d1ad).fillRect(-16, -12, 32, 2).fillRect(-16, -3, 32, 2);
    for (let x = -14; x <= 14; x += 4) {
        rack.fillStyle(0x423e37).fillRect(x, -10, 2, 7);
        rack.fillStyle(0xcfc1a6).fillRect(x, -10, 1, 7);
    }

    const label = scene.add
        .text(0, -31, workshopHearth.name, {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#ffe1a3',
            backgroundColor: '#29221b',
        })
        .setOrigin(0.5);
    const root = scene.add
        .container(0, 0, [glow, slot, stones, flame, rack, label])
        .setVisible(false);

    return { root, label, slot, stones, glow, flame, rack };
};

export const createStoneMarker = (
    scene: Scene,
): {
    readonly root: GameObjects.Container;
    readonly label: GameObjects.Text;
} => {
    const rocks = scene.add.graphics().fillStyle(0x15211d, 0.7).fillEllipse(0, 4, 36, 16);
    for (const [x, y] of [
        [-12, 0],
        [-4, -5],
        [5, -4],
        [11, 3],
        [-7, 6],
        [3, 5],
    ] as const) {
        rocks
            .fillStyle(0x383c3e)
            .fillRect(x - 5, y - 2, 10, 7)
            .fillStyle(0x92948c)
            .fillRect(x - 4, y - 3, 8, 6)
            .fillStyle(0xdcd3b3)
            .fillRect(x - 3, y - 3, 5, 2);
    }

    const label = scene.add
        .text(0, -27, 'Камни', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#ffe1a3',
            backgroundColor: '#29221b',
        })
        .setOrigin(0.5);

    return { root: scene.add.container(0, 0, [rocks, label]).setVisible(false), label };
};
