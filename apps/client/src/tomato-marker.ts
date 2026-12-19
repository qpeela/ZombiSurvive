import type { GameObjects, Scene } from 'phaser';

export const createTomatoMarker = (
    scene: Scene,
): {
    readonly root: GameObjects.Container;
    readonly wetSoil: GameObjects.Graphics;
    readonly fruit: GameObjects.Graphics;
} => {
    const wetSoil = scene.add
        .graphics()
        .fillStyle(0x261d1e, 0.8)
        .fillEllipse(0, 6, 34, 14)
        .fillStyle(0x818e94)
        .fillRect(-11, 6, 5, 2)
        .fillRect(5, 8, 3, 2);
    const bush = scene.add
        .graphics()
        .fillStyle(0x1e2c1a)
        .fillRect(-2, -17, 5, 24)
        .fillStyle(0x809844)
        .fillRect(-1, -17, 2, 22);
    for (const [x, y] of [
        [-8, -9],
        [6, -15],
        [-5, -19],
        [7, -4],
        [-7, -1],
    ] as const) {
        bush.fillStyle(0x29461c)
            .fillRect(x - 5, y - 2, 12, 7)
            .fillStyle(0x62913b)
            .fillRect(x - 5, y - 4, 10, 6)
            .fillStyle(0xacc85c)
            .fillRect(x - 3, y - 4, 5, 2);
    }

    const fruit = scene.add
        .graphics()
        .fillStyle(0x882813)
        .fillRect(1, -12, 10, 11)
        .fillStyle(0xe04428)
        .fillRect(0, -11, 12, 8)
        .fillStyle(0xff9b54)
        .fillRect(2, -10, 3, 3)
        .fillStyle(0x465f23)
        .fillRect(3, -13, 6, 3);
    const root = scene.add.container(0, 0, [wetSoil, bush, fruit]).setVisible(false);

    return { root, wetSoil, fruit };
};
