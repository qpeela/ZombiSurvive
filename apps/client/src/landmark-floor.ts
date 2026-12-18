import type { worldLandmarks } from '@zombi-survive/content';
import type { GameObjects } from 'phaser';

export const drawLandmarkFloor = ({
    graphics,
    landmark,
    x,
    y,
    width,
    height,
    entranceX,
}: {
    readonly graphics: GameObjects.Graphics;
    readonly landmark: (typeof worldLandmarks)[number];
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly entranceX: number;
}): void => {
    if (landmark.id === 'grocery-store') {
        // Faded chequered tiles, a striped shopfront and two short displays.
        graphics.fillStyle(0x536560).fillRect(x, y, width, height);
        const tile = width / 12;
        for (let row = 0; row < 12; row++) {
            for (let column = row % 2; column < 12; column += 2) {
                graphics
                    .fillStyle(0x69766a)
                    .fillRect(x + column * tile, y + row * tile, tile, tile);
            }
        }

        graphics
            .lineStyle(3, 0x353c34)
            .strokeRect(x, y, width, height)
            .fillStyle(0x342f2b)
            .fillRect(entranceX - 55, y, 110, 23);
        for (let index = 0; index < 9; index++) {
            const stripeX = entranceX - 54 + index * 12;
            const paint = index % 2 === 0 ? 0xac4936 : 0xdec99d;
            graphics
                .fillStyle(paint)
                .fillRect(stripeX, y, 12, 14)
                .fillRect(stripeX + 1, y + 14, 10, 4);
        }

        for (const offset of [24, width - 58]) {
            const left = x + offset;
            graphics
                .fillStyle(0x313934)
                .fillRect(left - 3, y + 50, 40, 104)
                .fillStyle(0x947d58)
                .fillRect(left, y + 50, 34, 98);
            const colors = [0xc3a247, 0x91452e, 0x6a8a45, 0x45646b];
            colors.forEach((color, index) => {
                const top = y + 54 + index * 24;
                graphics.fillStyle(0x483e33).fillRect(left + 3, top, 28, 18);
                for (const column of [5, 14, 23]) {
                    graphics
                        .fillStyle(color)
                        .fillRect(left + column, top + 3, 6, 12)
                        .fillStyle(0xc9bb92)
                        .fillRect(left + column, top + 5, 6, 3);
                }
            });
        }

        return;
    }

    const isWarehouse = landmark.id === 'military-warehouse';
    const concrete = isWarehouse ? 0x575f4c : 0x63605a;
    const paint = isWarehouse ? 0xb1bc87 : 0xba865b;
    graphics
        .fillStyle(concrete)
        .fillRect(x, y, width, height)
        .lineStyle(2, 0x313c31)
        .strokeRect(x, y, width, height)
        .lineBetween(x, y + height / 2, x + width, y + height / 2)
        .lineBetween(x + width / 2, y, x + width / 2, y + height)
        .fillStyle(paint)
        .fillRect(entranceX - 22, y + 2, 44, 4);
    if (isWarehouse) {
        graphics.lineStyle(2, paint);
        for (const column of [0.16, 0.66]) {
            graphics.strokeRect(x + width * column, y + height * 0.3, width * 0.18, height * 0.49);
            graphics.lineBetween(
                x + width * column,
                y + height * 0.54,
                x + width * (column + 0.18),
                y + height * 0.54,
            );
        }

        return;
    }

    graphics
        .fillStyle(0x3a3f39)
        .fillRect(x + width * 0.35, y + height * 0.2, width * 0.38, height * 0.58)
        .lineStyle(3, paint);
    for (const column of [0.36, 0.69]) {
        graphics.lineBetween(
            x + width * column,
            y + height * 0.25,
            x + width * column,
            y + height * 0.74,
        );
    }
};
