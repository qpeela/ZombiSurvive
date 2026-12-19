import { farmstead, itemDefinitions } from '@zombi-survive/content';
import type { InventoryItem } from '@zombi-survive/domain';
import type { PickupSnapshot } from '@zombi-survive/protocol';
import { findInventorySpace } from '@zombi-survive/simulation';
import type { GameObjects, Scene } from 'phaser';

import { formatWorldTime } from './world-clock';

type Row = (typeof farmstead.rows)[number];
export type PotatoRow = Row & { readonly readyAtWorldMs: number };

export const readPotatoRows = (rows: PickupSnapshot['potatoRows']): readonly PotatoRow[] =>
    rows?.flatMap(({ rowId, readyAtWorldMs }) => {
        const row = farmstead.rows.find(candidate => candidate.id === rowId);

        return row === undefined ? [] : [{ ...row, readyAtWorldMs }];
    }) ?? [];

export const potatoHarvestReason = ({
    readyAtWorldMs,
    worldTimeMs,
    items,
}: {
    readonly readyAtWorldMs: number;
    readonly worldTimeMs: number;
    readonly items: readonly InventoryItem[];
}): string | null => {
    if (worldTimeMs < readyAtWorldMs)
        return `Следующий урожай · ${formatWorldTime(readyAtWorldMs)}`;

    const item = { kind: 'potato', itemId: 'potato', harvestedAtWorldMs: worldTimeMs } as const;
    if (findInventorySpace({ items, item }) === null) {
        const { columns, rows, weightGrams } = itemDefinitions.potato;

        return `Освободите место в рюкзаке · ${String(columns)} × ${String(rows)} · ${String(weightGrams)} г`;
    }

    return null;
};

export const createPotatoMarker = (
    scene: Scene,
): {
    readonly root: GameObjects.Container;
    readonly crop: GameObjects.Graphics;
    readonly label: GameObjects.Text;
} => {
    const soil = scene.add
        .graphics()
        .fillStyle(0x261e18)
        .fillRect(-57, -15, 114, 35)
        .fillStyle(0x65432c)
        .fillRect(-54, -13, 108, 29)
        .fillStyle(0x92603e)
        .fillRect(-54, -10, 108, 5)
        .fillStyle(0x422b1f)
        .fillRect(-54, 6, 108, 7);
    const crop = scene.add.graphics();
    for (const x of [-40, -20, 0, 20, 40]) {
        soil.fillStyle(0x38261e)
            .fillEllipse(x, 0, 15, 10)
            .fillStyle(0xb38251)
            .fillRect(x - 6, 8, 8, 4)
            .fillStyle(0x94a350)
            .fillRect(x - 3, -4, 4, 5);
        crop.fillStyle(0x20331d)
            .fillRect(x - 9, -11, 18, 12)
            .fillStyle(0x526d32)
            .fillRect(x - 10, -13, 10, 8)
            .fillRect(x + 1, -14, 9, 10)
            .fillStyle(0x89a446)
            .fillRect(x - 6, -18, 11, 9)
            .fillRect(x - 9, -13, 5, 3)
            .fillStyle(0xdacb92)
            .fillRect(x + 2, -17, 4, 4)
            .fillStyle(0xbb7233)
            .fillEllipse(x, 6, 16, 10)
            .fillStyle(0xe4b55e)
            .fillEllipse(x - 1, 4, 13, 8)
            .fillStyle(0x87502e)
            .fillRect(x - 4, 2, 2, 2)
            .fillRect(x + 2, 5, 2, 2);
    }

    const label = scene.add
        .text(0, -32, '', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#f3db9c',
            backgroundColor: '#25271c',
        })
        .setOrigin(0.5);
    const root = scene.add.container(0, 0, [soil, crop, label]).setVisible(false);

    return { root, crop, label };
};
