import { foresterHouse } from '@zombi-survive/content';
import type { WorldPosition } from '@zombi-survive/domain';
import type { GameObjects, Scene } from 'phaser';

// The deck abuts the existing stone wall. Keep the two painted thresholds open.
export const drawForesterHouse = (graphics: GameObjects.Graphics, pixelsPerMeter: number): void => {
    const { floor, canopy, clearing, porch, fork, woodpile, position } = foresterHouse;
    const width = floor.widthMeters * pixelsPerMeter;
    const height = floor.heightMeters * pixelsPerMeter;
    const doorY = (clearing.yMeters - floor.minYMeters) * pixelsPerMeter;
    const doorX = (porch.xMeters - floor.minXMeters) * pixelsPerMeter;

    graphics
        .save()
        .translateCanvas(
            480 + floor.minXMeters * pixelsPerMeter,
            270 + floor.minYMeters * pixelsPerMeter,
        );
    const forkX = (fork.xMeters - floor.minXMeters) * pixelsPerMeter;
    const signY = (position.yMeters - floor.minYMeters) * pixelsPerMeter;
    const pileX = (woodpile.xMeters - floor.minXMeters) * pixelsPerMeter;
    graphics
        .lineStyle(26, 0x705839)
        .lineBetween(forkX, doorY, pileX, signY)
        .lineBetween(pileX, signY, forkX, signY)
        .fillStyle(0x705839)
        .fillCircle(forkX, doorY, 13)
        .fillStyle(0x30231c)
        .fillRect(0, 0, width, height);
    for (let y = 0; y < height; y += 12) {
        const joint = 36 + ((y * 3) % 80);
        graphics
            .fillStyle(0x815b3a)
            .fillRect(0, y, width, 11)
            .fillStyle(0xb28958)
            .fillRect(0, y, width, 2)
            .fillStyle(0x4c3522)
            .fillRect(joint, y, 2, 11)
            .fillRect(joint - 4, y + 4, 2, 2)
            .fillRect(joint + 4, y + 4, 2, 2);
    }

    // Gable beyond the old stone wall, with a split cedar roof and an attic vent.
    const ridge = width / 2;
    graphics
        .fillStyle(0x2a211e)
        .fillRect(9, -64, 21, 48)
        .fillStyle(0x95573d)
        .fillRect(12, -62, 15, 42)
        .fillStyle(0xbb8359)
        .fillRect(7, -66, 25, 6)
        .fillStyle(0x432d24)
        .fillTriangle(-8, -12, ridge, -66, width + 8, -12);
    for (let row = 0; row < 6; row++) {
        const half = 13 + row * 10;
        graphics.fillStyle(0x905534).fillRect(ridge - half, -54 + row * 7, half * 2, 5);
    }

    graphics
        .lineStyle(13, 0x1b2b26)
        .lineBetween(-10, -14, ridge + 3, -68)
        .lineBetween(ridge - 3, -68, width + 10, -14)
        .lineStyle(6, 0x67866e)
        .lineBetween(-12, -19, ridge + 2, -73)
        .lineBetween(ridge - 2, -73, width + 12, -19)
        .fillStyle(0xd0a76d)
        .fillRect(ridge - 13, -46, 26, 24)
        .fillStyle(0x212d29)
        .fillRect(ridge - 10, -43, 8, 17)
        .fillRect(ridge + 2, -43, 8, 17);

    // Cutaway eaves and a shuttered window.
    for (let y = 0; y < height; y += 10) {
        const length = y < 28 ? 41 : 18;
        graphics
            .fillStyle(0x192b29)
            .fillRect(-4, y, length, 10)
            .fillStyle(0x436454)
            .fillRect(-4, y, length, 7)
            .fillStyle(0x829679)
            .fillRect(-4, y, length, 2);
    }

    graphics
        .fillStyle(0x382a22)
        .fillRect(width - 39, 0, 39, 26)
        .fillStyle(0x92ada5)
        .fillRect(width - 35, 3, 11, 18)
        .fillRect(width - 20, 3, 11, 18)
        .fillStyle(0xc89359)
        .fillRect(width - 41, 22, 43, 4)
        .fillRect(width - 39, 10, 39, 3)
        .fillStyle(0xedd28a)
        .fillRect(width - 4, doorY - 18, 5, 36)
        .fillTriangle(width + 6, doorY, width + 20, doorY - 11, width + 20, doorY + 11)
        .fillRect(doorX - 18, height - 4, 36, 4)
        .restore();

    const span = canopy.widthMeters * pixelsPerMeter;
    const depth = canopy.heightMeters * pixelsPerMeter;
    graphics
        .save()
        .translateCanvas(
            480 + canopy.minXMeters * pixelsPerMeter,
            270 + canopy.minYMeters * pixelsPerMeter,
        );
    graphics
        .fillStyle(0x152621)
        .fillRect(0, 0, span, depth)
        .fillStyle(0x41392a)
        .fillRect(2, 2, span - 4, depth - 4)
        .fillStyle(0x79613e)
        .fillRect(doorX - 17, 0, 34, 64)
        .fillRect(doorX - 17, 43, span - doorX + 17, 33)
        .fillStyle(0xedd28a)
        .fillTriangle(doorX, 7, doorX - 11, 21, doorX + 11, 21);
    for (let x = 0; x < span; x += 24) {
        if (Math.abs(x + 12 - doorX) <= 24) continue;

        graphics
            .fillStyle(0x233d34)
            .fillRect(x, 0, 24, 21)
            .fillStyle(0x547460)
            .fillRect(x, 0, 21, 17)
            .fillStyle(0x91aa87)
            .fillRect(x, 0, 4, 17);
    }

    for (let x = 6; x < span; x += 92) {
        graphics
            .fillStyle(0x211c16)
            .fillRect(x, 7, 11, 32)
            .fillStyle(0xc0905a)
            .fillRect(x + 2, 8, 6, 27);
    }

    // Split logs under the low eave, with the ends of two staggered rows exposed.
    for (let x = 10; x < span - 14; x += 14) {
        for (const [offset, y] of [
            [0, depth - 7],
            [7, depth - 17],
        ] as const) {
            graphics
                .fillStyle(0x34251c)
                .fillCircle(x + offset, y, 8)
                .fillStyle(0xb47943)
                .fillCircle(x + offset, y, 6)
                .fillStyle(0xe4b972)
                .fillCircle(x + offset, y, 4)
                .fillStyle(0x87542b)
                .fillRect(x + offset, y - 2, 2, 3);
        }
    }

    graphics.restore();
};

export const createForesterMarkers = (
    scene: Scene,
    pixelsPerMeter: number,
): {
    readonly clearing: GameObjects.Text;
    readonly canopy: GameObjects.Text;
    readonly hooks: GameObjects.Container;
    readonly grate: GameObjects.Graphics;
    readonly label: GameObjects.Text;
} => {
    const { rack, clearing, woodpile } = foresterHouse;
    const caption = (position: WorldPosition, text: string, offset: number) =>
        scene.add
            .text(
                480 + position.xMeters * pixelsPerMeter,
                270 + position.yMeters * pixelsPerMeter + offset,
                text,
                {
                    fontFamily: 'monospace',
                    fontSize: '13px',
                    color: '#ffe6ad',
                    backgroundColor: '#192720',
                    padding: { x: 5, y: 3 },
                },
            )
            .setDepth(12)
            .setOrigin(0.5)
            .setVisible(false);
    const pins = scene.add.graphics();
    for (const x of [-14, 14]) {
        pins.fillStyle(0x281e17)
            .fillRect(x - 4, -15, 8, 12)
            .fillStyle(0xe6b46b)
            .fillRect(x - 2, -13, 4, 8);
    }

    const grate = scene.add
        .graphics()
        .fillStyle(0x172221)
        .fillRect(-20, -10, 40, 25)
        .lineStyle(2, 0xc3e6df)
        .strokeRect(-18, -9, 36, 22);
    for (let x = -12; x <= 12; x += 6) grate.fillStyle(0x91bfc1).fillRect(x - 1, -8, 2, 20);

    grate.fillStyle(0xe0ece1).fillRect(-18, 1, 36, 2);
    const hooks = scene.add
        .container(480 + rack.xMeters * pixelsPerMeter, 270 + rack.yMeters * pixelsPerMeter, [
            pins,
            grate,
        ])
        .setVisible(false);

    return {
        clearing: caption(clearing, '← Домик · просека', -61).setOrigin(0, 0.5),
        canopy: caption(woodpile, '← Навес у поленницы', 53).setOrigin(1, 0.5),
        hooks,
        grate,
        label: caption(rack, '', -105),
    };
};
