import { sawmill } from '@zombi-survive/content';
import type { GameObjects, Scene } from 'phaser';

export const createSawmillMarker = (
    scene: Scene,
): { root: GameObjects.Container; label: GameObjects.Text } => {
    const yard = scene.add.graphics().fillStyle(0x1b201a, 0.72).fillRect(-57, -29, 114, 66);
    for (let row = 0; row < 7; row++) {
        const y = row * 9 - 30;
        yard.fillStyle(row % 2 === 0 ? 0x705038 : 0x60432f)
            .fillRect(-55, y, 110, 8)
            .fillStyle(0x906445)
            .fillRect(-55, y, 110, 1)
            .fillStyle(0x382a22)
            .fillRect(-51, y + 3, 2, 2)
            .fillRect(49, y + 3, 2, 2);
    }

    // Log stack, sawhorses and a bright toothed blade on a fresh cut.
    for (const x of [-47, -38, -43]) {
        const y = x === -43 ? 13 : 21;
        yard.fillStyle(0x372319)
            .fillRect(x - 5, y - 40, 11, 42)
            .fillStyle(0x996137)
            .fillRect(x - 4, y - 39, 8, 39)
            .fillStyle(0xb78050)
            .fillRect(x - 3, y - 38, 2, 38)
            .fillStyle(0xe4b677)
            .fillCircle(x, y, 5)
            .fillStyle(0x865439)
            .fillCircle(x, y, 2);
    }
    for (const x of [-15, 26]) {
        yard.fillStyle(0x291f19)
            .fillRect(x - 5, -12, 12, 32)
            .fillStyle(0xa87242)
            .fillRect(x - 4, -14, 8, 29)
            .fillStyle(0xcb925c)
            .fillRect(x - 3, -13, 2, 28);
    }
    yard.fillStyle(0x3b291e)
        .fillRect(-28, -6, 74, 16)
        .fillStyle(0xe1b376)
        .fillRect(-28, -8, 74, 13)
        .fillStyle(0xffda92)
        .fillRect(-28, -8, 74, 3)
        .fillStyle(0xb47642)
        .fillRect(-20, 1, 21, 2)
        .fillRect(21, -2, 19, 1)
        .fillStyle(0x33231a)
        .fillRect(15, -8, 2, 9);
    const saw = scene.add
        .graphics()
        .setPosition(7, -5)
        .setAngle(-27)
        .fillStyle(0x303a3e)
        .fillRect(-21, -5, 41, 12)
        .fillStyle(0xa7babd)
        .fillRect(-20, -5, 40, 9)
        .fillStyle(0xf0f6ec)
        .fillRect(-20, -5, 40, 2);
    for (let x = -20; x < 20; x += 4) saw.fillTriangle(x, 4, x + 3, 4, x, 7);

    saw.fillStyle(0x502f1d)
        .fillRect(-33, -9, 15, 19)
        .fillStyle(0xd57836)
        .fillRect(-32, -8, 13, 16)
        .fillStyle(0x36271c)
        .fillRect(-28, -4, 5, 9);
    const label = scene.add
        .text(-55, -42, sawmill.name, {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#ffe2b5',
            backgroundColor: '#30251c',
        })
        .setOrigin(0, 0.5);

    return { root: scene.add.container(0, 0, [yard, saw, label]).setVisible(false), label };
};
