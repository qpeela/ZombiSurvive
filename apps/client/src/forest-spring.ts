import { forestSpring } from '@zombi-survive/content';
import type { WorldChunk, WorldPosition } from '@zombi-survive/domain';
import type { GameObjects, Scene } from 'phaser';

// Trails split at seams. The midpoint owns the section even when it starts on
// the eastern or southern edge, which belongs to the neighbouring chunk.
export const isTrailSectionInChunk = ({
    from,
    to,
    chunk,
}: {
    readonly from: WorldPosition;
    readonly to: WorldPosition;
    readonly chunk: WorldChunk;
}): boolean => {
    const midX = (from.xMeters + to.xMeters) / 2;
    const midY = (from.yMeters + to.yMeters) / 2;
    const isColumn = midX >= chunk.minXMeters && midX < chunk.minXMeters + chunk.sizeMeters;
    const isRow = midY >= chunk.minYMeters && midY < chunk.minYMeters + chunk.sizeMeters;

    return isColumn && isRow;
};

export const drawForestTrail = ({
    graphics,
    chunk,
    pixelsPerMeter,
    trail,
}: {
    graphics: GameObjects.Graphics;
    chunk: WorldChunk;
    pixelsPerMeter: number;
    trail: readonly WorldPosition[];
}): void => {
    for (const [index, from] of trail.entries()) {
        const to = trail[index + 1];
        if (to === undefined) break;

        if (!isTrailSectionInChunk({ from, to, chunk })) continue;

        const startX = 480 + from.xMeters * pixelsPerMeter;
        const startY = 270 + from.yMeters * pixelsPerMeter;
        const width = (to.xMeters - from.xMeters) * pixelsPerMeter;
        const height = (to.yMeters - from.yMeters) * pixelsPerMeter;
        const isHorizontal = Math.abs(width) > Math.abs(height);
        graphics
            .lineStyle(36, 0x49432c)
            .lineBetween(startX, startY, startX + width, startY + height)
            .lineStyle(26, 0x705839)
            .lineBetween(startX, startY, startX + width, startY + height)
            .fillStyle(0x705839)
            .fillCircle(startX, startY, 13);

        for (let step = 0; step < 12; step++) {
            const x = Math.round(startX + (width * step) / 12);
            const y = Math.round(startY + (height * step) / 12);
            const side = step % 2 === 0 ? 1 : -1;
            const acrossX = isHorizontal ? 0 : side;
            const acrossY = isHorizontal ? side : 0;
            graphics
                .fillStyle(0x9b8052)
                .fillRect(x + acrossX * 4, y + acrossY * 4, 5, 3)
                .fillStyle(0x493b29)
                .fillRect(x - acrossX * 9, y - acrossY * 9 + 6, 4, 3)
                .fillStyle(0x718147)
                .fillRect(x + acrossX * 20, y + acrossY * 20, 4, 5);

            if (step % 3 !== 2) continue;

            const offset = 52 + ((index + step) % 4) * 13;
            const treeX = x + acrossX * offset;
            const treeY = y + acrossY * offset + (isHorizontal ? 24 : 0);
            graphics
                .fillStyle(0x101f17, 0.7)
                .fillEllipse(treeX, treeY + 5, 42, 14)
                .fillStyle(0x75513a)
                .fillRect(treeX - 3, treeY - 6, 6, 13)
                .fillStyle(0x132d26)
                .fillTriangle(treeX, treeY - 37, treeX - 22, treeY, treeX + 22, treeY)
                .fillStyle(0x285039)
                .fillTriangle(treeX, treeY - 46, treeX - 18, treeY - 12, treeX + 18, treeY - 12)
                .fillStyle(0x558052)
                .fillTriangle(treeX, treeY - 50, treeX - 12, treeY - 25, treeX + 7, treeY - 25);
        }
    }
};

export const createSpringMarker = (scene: Scene): GameObjects.Container => {
    const pool = scene.add
        .graphics()
        .fillStyle(0x152521)
        .fillEllipse(0, 3, 60, 38)
        .fillStyle(0x307079)
        .fillEllipse(0, 2, 52, 30)
        .fillStyle(0x4ca09b)
        .fillEllipse(-2, 5, 42, 19);
    for (const [x, y] of [
        [-25, -5],
        [-17, -14],
        [-4, -15],
        [12, -14],
        [21, -8],
        [-21, 10],
        [14, 14],
    ] as const) {
        pool.fillStyle(0x364442)
            .fillRect(x - 7, y - 5, 15, 11)
            .fillStyle(0x788377)
            .fillRect(x - 6, y - 6, 12, 8)
            .fillStyle(0xb3b6a0)
            .fillRect(x - 5, y - 6, 8, 2);
    }

    pool.fillStyle(0x85e2dc)
        .fillRect(-3, -13, 7, 16)
        .fillStyle(0xc9f9e6)
        .fillRect(0, -11, 3, 13)
        .fillRect(-8, 3, 17, 2)
        .fillRect(-14, 8, 6, 2)
        .fillRect(12, 0, 4, 2);
    const label = scene.add
        .text(0, 33, forestSpring.name, {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#b5ebe6',
            backgroundColor: '#14282b',
        })
        .setOrigin(0.5);

    const sign = scene.add
        .text(-48, 57, 'К хутору ↙', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#f0d195',
            backgroundColor: '#30251c',
        })
        .setOrigin(0.5);

    return scene.add.container(0, 0, [pool, label, sign]).setVisible(false);
};
