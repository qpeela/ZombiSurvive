import { baseSites, garden, itemDefinitions, potatoBedSources } from '@zombi-survive/content';
import type { BaseWalls, InventoryItem, PotatoBed, WorldPosition } from '@zombi-survive/domain';
import type { PotatoBedCommand } from '@zombi-survive/protocol';
import { cropStatus, growthMs, isFoodSpoiled, planPotatoHarvest } from '@zombi-survive/simulation';
import type { GameObjects, Scene } from 'phaser';

import type { Dismantling } from './base-site.js';
import { formatWorldTime } from './world-clock.js';

type BedCommand = Omit<PotatoBedCommand, 'protocolVersion' | 'inventoryVersion'>;
export type PotatoBedTarget = {
    readonly kind: 'potato-bed';
    readonly id: string;
    readonly label: string;
    readonly position: WorldPosition;
    readonly actionLabel: string;
    readonly blockedReason: string | null;
    readonly command: BedCommand | null;
    readonly dismantling?: Dismantling;
};

const labels = {
    slot: 'Место для грядки',
    empty: 'Пустая грядка',
    dry: 'Картофель · сухо',
    wet: 'Картофель · растёт',
    ready: 'Картофель · созрел',
};

const weight = String(potatoBedSources.length * itemDefinitions.potato.weightGrams);
const harvestReasons = {
    weight: `Урожай весит ${weight} г. Разгрузите рюкзак.`,
    space: 'Освободите две ячейки в рюкзаке.',
};

export const potatoBedTarget = ({
    walls,
    baseRevision,
    items,
    worldTimeMs,
}: {
    readonly walls: BaseWalls;
    readonly baseRevision: number | undefined;
    readonly items: readonly InventoryItem[];
    readonly worldTimeMs: number;
}): PotatoBedTarget | undefined => {
    const { potatoBed: bed, siteId } = walls;
    if (bed === undefined || baseRevision === undefined) return;

    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined) return;

    const command = { type: 'potato-bed', siteId, baseRevision } as const;
    const cropKey = bed === null || bed === 'empty' ? String(bed) : String(bed.plantedAtWorldMs);
    const target = {
        kind: command.type,
        id: `${site.potatoBed.id}:${String(baseRevision)}:${cropKey}`,
        position: site.potatoBed.position,
        blockedReason: null,
    };
    if (bed === null)
        return {
            ...target,
            label: labels.slot,
            actionLabel: 'Разбить грядку',
            command: { ...command, action: { kind: 'prepare' } },
        };

    const dismantling: Dismantling = {
        command: {
            type: 'dismantle-base',
            sectionId: 'potato-bed',
            siteId,
            baseRevision,
            ...(bed === 'empty' ? {} : { confirmCropAtWorldMs: bed.plantedAtWorldMs }),
        },
        disabled: false,
        reason: null,
        label: 'Убрать грядку',
    };
    if (bed === 'empty') {
        const hasSeed = items.some(
            item => item.kind === 'potato' && !isFoodSpoiled(item, worldTimeMs),
        );

        return {
            ...target,
            dismantling,
            label: 'Пустая грядка · правый клик по клубню в рюкзаке',
            actionLabel: 'Выбрать картофелину',
            command: null,
            blockedReason: hasSeed ? null : 'Нужна свежая картофелина. Ищите её на хуторе.',
        };
    }

    const status = cropStatus(bed, worldTimeMs);
    if (status === 'ready') {
        const { blocked } = planPotatoHarvest({ items, worldTimeMs });

        return {
            ...target,
            dismantling,
            label: labels.ready,
            actionLabel: `Собрать 2 клубня · ${weight}\u00a0г`,
            command: { ...command, action: { kind: 'harvest' } },
            blockedReason: blocked === null ? null : harvestReasons[blocked],
        };
    }

    const remaining = garden.maturityMs - growthMs(bed, worldTimeMs);
    const hours = String(Math.ceil(remaining / 3_600_000));
    const water = items.find(item => item.kind === 'waterBottle' && item.isRainwater === true);
    const revision = water?.kind === 'waterBottle' ? water.revision : undefined;
    const actionLabel = 'Полить · 1 порция технической воды';
    const growing = {
        ...target,
        dismantling,
        actionLabel,
        label: `${labels[status]} · осталось ${hours} ч роста`,
    };
    if (status === 'wet') {
        const wetMs = garden.moistureMs - (worldTimeMs - (bed.wateredAtWorldMs ?? worldTimeMs));
        const event = remaining <= wetMs ? 'Созреет' : 'Полить снова';
        const deadline = worldTimeMs + Math.min(remaining, wetMs);

        return {
            ...growing,
            command: null,
            blockedReason: `${event} · ${formatWorldTime(deadline)}`,
        };
    }

    if (water === undefined || revision === undefined)
        return {
            ...growing,
            command: null,
            blockedReason: walls.roofRain
                ? 'Рост остановлен. Наберите воду из водостока, родника или бочки.'
                : 'Рост остановлен. Наберите воду из родника или бочки.',
        };

    return {
        ...growing,
        id: `${target.id}:${water.itemId}:${String(revision)}`,
        command: { ...command, action: { kind: 'water', itemId: water.itemId, revision } },
    };
};

export const createPotatoBedMarker = (
    scene: Scene,
): {
    readonly root: GameObjects.Container;
    readonly update: (bed: PotatoBed | null, worldTimeMs: number, isNorth: boolean) => string;
} => {
    const slot = scene.add.graphics().lineStyle(2, 0xd5b87c, 0.8).strokeRect(-28, -10, 56, 20);
    const soil = scene.add
        .graphics()
        .fillStyle(0x261e18)
        .fillRect(-29, -12, 58, 25)
        .fillStyle(0x65432c)
        .fillRect(-26, -10, 52, 20)
        .fillStyle(0x91603d)
        .fillRect(-26, -8, 52, 4)
        .fillRect(-26, 2, 52, 4);
    const wet = scene.add
        .graphics()
        .fillStyle(0x221b1d, 0.65)
        .fillRect(-26, -10, 52, 20)
        .fillStyle(0x95afb8)
        .fillRect(-21, 6, 6, 2)
        .fillRect(5, 2, 4, 2);
    const sprouts = scene.add.graphics();
    const crop = scene.add.graphics();
    for (const x of [-12, 12]) {
        sprouts
            .fillStyle(0x243b20)
            .fillRect(x - 2, -10, 4, 13)
            .fillStyle(0x5c833c)
            .fillRect(x - 9, -10, 9, 6)
            .fillStyle(0x95b453)
            .fillRect(x, -14, 8, 7);
        crop.fillStyle(0x395729)
            .fillRect(x - 10, -15, 21, 10)
            .fillStyle(0x89a446)
            .fillRect(x - 6, -18, 12, 8)
            .fillStyle(0xbb7233)
            .fillEllipse(x, 5, 16, 10)
            .fillStyle(0xf1bd67)
            .fillEllipse(x - 1, 3, 13, 8)
            .fillStyle(0x87502e)
            .fillRect(x - 4, 2, 2, 2)
            .fillRect(x + 2, 5, 2, 2);
    }

    const label = scene.add
        .text(0, 0, '', {
            fontFamily: 'monospace',
            fontSize: '12px',
            color: '#f3db9c',
            backgroundColor: '#25271c',
        })
        .setOrigin(0.5);
    const root = scene.add
        .container(0, 0, [slot, soil, wet, sprouts, crop, label])
        .setVisible(false);

    return {
        root,
        update: (bed, worldTimeMs, isNorth) => {
            const state = bed === null ? 'slot' : bed;
            const status = typeof state === 'string' ? state : cropStatus(state, worldTimeMs);
            slot.setVisible(status === 'slot');
            soil.setVisible(status !== 'slot');
            wet.setVisible(status === 'wet');
            sprouts.setVisible(status === 'dry' || status === 'wet');
            crop.setVisible(status === 'ready');
            label.setText(labels[status]).setPosition(14, isNorth ? 25 : -30);

            return status;
        },
    };
};
