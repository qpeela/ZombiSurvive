import { baseSites, rainBarrel } from '@zombi-survive/content';
import type { BaseWalls, InventoryItem, WorldPosition } from '@zombi-survive/domain';
import type { RoofRainCommand } from '@zombi-survive/protocol';
import { hasRoofSupports, placeInventoryItem, roofRainStockAt } from '@zombi-survive/simulation';
import type { GameObjects, Scene } from 'phaser';

import { gutterReason } from './freight-station.js';

type Command = Omit<RoofRainCommand, 'protocolVersion' | 'inventoryVersion'>;
export type RoofRainTarget = {
    readonly kind: 'roof-rain';
    readonly id: string;
    readonly label: string;
    readonly position: WorldPosition;
    readonly actionLabel: string;
    readonly blockedReason: string | null;
    readonly command: Command | null;
};

const { rainMsPerServing, capacity } = rainBarrel;
const level = (stockMs: number) =>
    `${String(Math.floor(stockMs / rainMsPerServing))}/${String(capacity)}`;

export const roofRainTarget = ({
    walls,
    baseRevision,
    items,
    worldTimeMs,
    bottleId,
}: {
    readonly walls: BaseWalls;
    readonly baseRevision: number | undefined;
    readonly items: readonly InventoryItem[];
    readonly worldTimeMs: number;
    readonly bottleId?: string;
}): RoofRainTarget | undefined => {
    const { siteId, roofRain } = walls;
    if (roofRain === undefined || baseRevision === undefined) return;

    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined) return;

    const command = { type: 'roof-rain', siteId, baseRevision } as const;
    const target = { kind: command.type, position: site.roofRain.position };
    const id = `${site.roofRain.id}:${String(baseRevision)}`;
    const supported = hasRoofSupports(walls);
    if (roofRain === null) {
        const gutter = items.find(item => item.kind === 'gutter');
        let blockedReason = null;
        if (!supported) blockedReason = 'Сначала восстановите опоры крыши.';
        else if (gutter === undefined)
            blockedReason = 'Принесите водосток из сарая на товарной станции.';

        return {
            ...target,
            id: `${id}:install:${gutter?.itemId ?? ''}`,
            label: 'Сбор дождя с крыши · 1 порция за час дождя',
            actionLabel: 'Установить водосток',
            blockedReason,
            command:
                gutter === undefined
                    ? null
                    : { ...command, action: { kind: 'install', itemId: gutter.itemId } },
        };
    }

    const stockMs = roofRainStockAt(walls, worldTimeMs);
    const status = supported ? '' : ' · пролом, сбор остановлен';
    const label = `Водосток · техническая вода ${level(stockMs)}${status}`;
    const hasServing = stockMs >= rainMsPerServing;
    if (!hasServing && bottleId === undefined) {
        const drainRemainder = stockMs > 0;
        const percent = Math.floor((stockMs / rainMsPerServing) * 100);
        const progress = drainRemainder ? ` · ${String(percent)}% порции` : '';

        return {
            ...target,
            id: `${id}:detach:${String(drainRemainder)}`,
            label: label + progress,
            actionLabel: drainRemainder
                ? 'Слить остаток и снять водосток'
                : 'Снять пустой водосток',
            blockedReason: gutterReason(items, ''),
            command: { ...command, action: { kind: 'detach', drainRemainder } },
        };
    }

    const bottle = items.find(item => {
        const isEmptyBottle = item.kind === 'waterBottle' && item.servings === 0;
        const isSelected = bottleId === undefined || item.itemId === bottleId;

        return isEmptyBottle && isSelected;
    });
    const draw = { ...target, label, actionLabel: 'Набрать из водостока' };
    if (bottle?.kind !== 'waterBottle')
        return {
            ...draw,
            id: `${id}:full`,
            command: null,
            blockedReason: 'Нужна пустая бутылка в рюкзаке.',
        };

    const { itemId, cell } = bottle;
    const revision = bottle.revision ?? 0;
    const filled = placeInventoryItem({ items, item: { ...bottle, servings: 1 }, cell });
    let blockedReason = null;
    if (!hasServing) blockedReason = 'В ёмкости нет полной порции.';
    else if (filled === null) blockedReason = 'Слишком большой вес.';

    return {
        ...draw,
        id: `${id}:draw:${itemId}:${String(revision)}`,
        blockedReason,
        command: { ...command, action: { kind: 'draw', itemId, revision } },
    };
};

export const createRoofRainMarker = (
    scene: Scene,
): {
    readonly root: GameObjects.Container;
    readonly update: (walls: BaseWalls, worldTimeMs: number) => string;
} => {
    const slot = scene.add.graphics().lineStyle(2, 0x92bfcc, 0.8).strokeRect(-11, -9, 22, 18);
    const gutter = scene.add
        .graphics()
        .fillStyle(0x243330)
        .fillRect(-34, -39, 38, 7)
        .fillRect(-3, -33, 7, 28)
        .fillStyle(0xb1bdad)
        .fillRect(-34, -38, 37, 3)
        .fillRect(-2, -35, 3, 25)
        .fillStyle(0x131e22)
        .fillRect(-12, -10, 24, 23)
        .fillStyle(0x526561)
        .fillRect(-10, -8, 20, 19)
        .fillStyle(0x9aa998)
        .fillRect(-12, -10, 24, 3)
        .fillRect(-12, 6, 24, 2)
        .fillStyle(0x1d343b)
        .fillRect(-6, -6, 12, 16);
    const gauge = scene.add.rectangle(0, 10, 10, 16, 0x68c6e7).setOrigin(0.5, 1);
    const label = scene.add
        .text(8, -39, '', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#b8e4ed',
            backgroundColor: '#14282d',
        })
        .setOrigin(0, 0.5);
    const root = scene.add.container(0, 0, [slot, gutter, gauge, label]).setVisible(false);

    return {
        root,
        update: (walls, worldTimeMs) => {
            const installed = Boolean(walls.roofRain);
            const stockMs = roofRainStockAt(walls, worldTimeMs);
            const state = installed ? level(stockMs) : 'slot';
            slot.setVisible(!installed);
            gutter.setVisible(installed);
            gauge.setVisible(installed).setScale(1, stockMs / (capacity * rainMsPerServing));
            label.setText(installed ? `Водосток ${state}` : 'Место водостока');

            return state;
        },
    };
};
