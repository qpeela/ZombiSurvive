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
    if (landmark.id === 'farmstead') {
        // A log farmhouse with a porch and an open path around the east wall.
        const houseWidth = width / 2;
        graphics.fillStyle(0x513a29).fillRect(x, y, houseWidth, height);
        for (let board = 0; board < 20; board++) {
            graphics
                .fillStyle(board % 3 === 0 ? 0x81624e : 0x735640)
                .fillRect(x + 4, y + board * 12 + 1, houseWidth - 8, 11);
        }

        graphics
            .fillStyle(0x362b20)
            .fillRect(entranceX - 30, y - 16, 60, 32)
            .fillStyle(0xae895b)
            .fillRect(entranceX - 27, y - 12, 54, 9)
            .fillRect(entranceX - 27, y, 54, 11)
            .fillStyle(0x653625)
            .fillRect(x + 59, y + 71, 108, 89)
            .lineStyle(3, 0xce9b61)
            .strokeRect(x + 65, y + 77, 96, 77);
        // A woven centrepiece and a work table with terracotta pots.
        for (const offset of [0, 27, 54]) {
            const centreX = x + 86 + offset;
            graphics
                .fillStyle(0xb67e48)
                .fillTriangle(centreX - 12, y + 116, centreX + 12, y + 116, centreX, y + 94)
                .fillTriangle(centreX - 12, y + 114, centreX + 12, y + 114, centreX, y + 136)
                .fillStyle(0x653625)
                .fillRect(centreX - 4, y + 111, 8, 8);
        }

        graphics
            .fillStyle(0x3f3023)
            .fillRect(x + 154, y + 12, 61, 38)
            .fillStyle(0xa98257)
            .fillRect(x + 157, y + 12, 55, 33);
        for (const offset of [168, 186, 202]) {
            graphics
                .fillStyle(0x773f2e)
                .fillRect(x + offset - 6, y + 24, 12, 13)
                .fillStyle(0xcc8254)
                .fillRect(x + offset - 8, y + 20, 16, 5)
                .fillStyle(0x456036)
                .fillRect(x + offset - 4, y + 9, 8, 11)
                .fillStyle(0x87a052)
                .fillRect(x + offset, y + 11, 8, 5);
        }

        for (const offset of [24, 64, 104]) {
            graphics
                .fillStyle(0x342f22)
                .fillEllipse(x + offset, y + 206, 39, 20)
                .fillStyle(0xaf9155)
                .fillEllipse(x + offset, y + 197, 34, 28)
                .fillRect(x + offset - 6, y + 178, 12, 8)
                .fillStyle(0x664627)
                .fillRect(x + offset - 5, y + 185, 10, 4)
                .fillStyle(0xdac27e)
                .fillRect(x + offset - 12, y + 194, 5, 9);
        }

        return;
    }

    if (landmark.id === 'west-home' || landmark.id === 'east-home') {
        const kitchen = landmark.id === 'west-home';
        const paint = kitchen ? 0x52847a : 0x995143;
        const trim = kitchen ? 0xb5c6a2 : 0xe4b67a;
        const street = x + width;
        if (kitchen) {
            graphics
                .fillStyle(0x696b60)
                .fillRect(street, y - 96, 96, height + 192)
                .fillStyle(0x3e4543)
                .fillRect(street + 14, y - 96, 68, height + 192);
            for (let offset = -92; offset < height + 80; offset += 32)
                graphics.fillStyle(0xbeb99a).fillRect(street + 47, y + offset, 3, 14);
        }

        // Floorboards, contrasting woven rugs and two open thresholds.
        graphics.fillStyle(0x443329).fillRect(x, y, width, height);
        for (let row = 0; row < 16; row++) {
            graphics
                .fillStyle(row % 3 === 0 ? 0x81624e : 0x735640)
                .fillRect(x + 3, y + row * 12 + 1, width - 6, 11);
        }

        const porchY = y + (kitchen ? 96 : 148);
        const porchX = kitchen ? street - 10 : x - 14;
        graphics
            .lineStyle(5, 0x342e29)
            .strokeRect(x, y, width, height)
            .fillStyle(paint)
            .fillRect(x + 42, y + 65, 78, 61)
            .lineStyle(2, trim)
            .strokeRect(x + 47, y + 70, 68, 51)
            .strokeRect(x + 74, y + 89, 14, 14)
            .fillStyle(0xab8861)
            .fillRect(entranceX - 19, y - 13, 38, 19)
            .fillRect(porchX, porchY - 16, 24, 32);
        const bedX = kitchen ? x + 10 : x + width - 49;
        graphics
            .fillStyle(0x332a24)
            .fillRect(bedX - 3, y + 9, 45, 73)
            .fillStyle(0xdac6a0)
            .fillRect(bedX, y + 12, 39, 65)
            .fillStyle(paint)
            .fillRect(bedX, y + 32, 39, 45)
            .fillStyle(trim)
            .fillRect(bedX, y + 36, 39, 5)
            .fillStyle(0xf6e6c6)
            .fillRect(bedX + 5, y + 15, 29, 12);
        if (kitchen) {
            graphics
                .fillStyle(0x39362b)
                .fillRect(x + 8, y + 146, 95, 36)
                .fillStyle(0xb9ab8a)
                .fillRect(x + 9, y + 147, 93, 30)
                .fillStyle(0x697f82)
                .fillRect(x + 18, y + 151, 34, 19)
                .fillStyle(0x343b3c)
                .fillCircle(x + 69, y + 162, 7)
                .fillCircle(x + 87, y + 162, 7);
        } else {
            for (let i = 0; i < 4; i++) {
                const potX = x + 92 + i * 18;
                graphics
                    .fillStyle(0xbb6d4c)
                    .fillRect(potX, y + 164, 14, 14)
                    .fillStyle(0x426542)
                    .fillCircle(potX + 6, y + 164, 9)
                    .fillStyle(0xa6bf68)
                    .fillRect(potX + 3, y + 157, 5, 7);
            }
        }

        return;
    }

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
