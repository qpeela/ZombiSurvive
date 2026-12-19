import { baseSites, inventorySettings, itemDefinitions } from '@zombi-survive/content';
import type { BaseWalls, InventoryItem, WorldPosition } from '@zombi-survive/domain';
import type { YardHearthCommand } from '@zombi-survive/protocol';
import { findInventorySpace, inventoryWeightGrams } from '@zombi-survive/simulation';

import { type Dismantling, dismantlingAction } from './base-site.js';

export type YardAction = {
    readonly kind: YardHearthCommand['type'];
    readonly id: string;
    readonly command: Omit<YardHearthCommand, 'protocolVersion' | 'inventoryVersion'>;
    readonly blockedReason: string | null;
    readonly dismantling?: Dismantling | undefined;
};

const stoneHints = {
    pile: 'Соберите камни слева от места для очага.',
    pack: 'Камни уже в рюкзаке.',
    chest: 'Заберите камни из сундука на настиле.',
    crate: 'Заберите камни из ящика мастерской.',
    corpse: 'Камни остались в теле. Заберите их или дождитесь исчезновения тела.',
    hearth: 'Очаг уже сложен.',
};

type Target = YardAction & {
    readonly label: string;
    readonly position: WorldPosition;
    readonly item: null;
};

export const yardActions = ({
    walls,
    baseRevision,
    items,
    worldTimeMs,
    ignitionReason,
}: {
    readonly walls: BaseWalls;
    readonly baseRevision: number | undefined;
    readonly items: readonly InventoryItem[];
    readonly worldTimeMs: number;
    readonly ignitionReason: string | null;
}): readonly Target[] => {
    const { yard, siteId } = walls;
    if (yard === undefined || baseRevision === undefined) return [];

    const site = baseSites.find(candidate => candidate.id === siteId);
    if (site === undefined) return [];

    const { stonePile, yardHearth } = site;
    const target = (type: YardAction['kind'], itemId: string) => ({
        kind: type,
        command: { type, itemId, siteId, baseRevision },
        id: `${siteId}:${String(baseRevision)}:${itemId}`,
        item: null,
    });

    if (yard.hearthUntilWorldMs !== null) {
        const bundle = items.find(item => item.kind === 'firewood');

        return [
            {
                ...target('light-yard-hearth', bundle?.itemId ?? ''),
                position: yardHearth.position,
                label: yardHearth.name,
                blockedReason: ignitionReason,
                dismantling: dismantlingAction({
                    walls,
                    baseRevision,
                    section: 'hearth',
                    items,
                    worldTimeMs,
                }),
            },
        ];
    }

    const stones = items.find(item => item.kind === 'hearthStones');
    const build = {
        ...target('build-hearth', stones?.itemId ?? ''),
        position: yardHearth.position,
        label: 'Место для очага',
        blockedReason: stones === undefined ? stoneHints[yard.stones] : null,
    };
    if (yard.stones !== 'pile') return [build];

    const weight = inventoryWeightGrams(items) + itemDefinitions.hearthStones.weightGrams;
    let blockedReason = null;
    if (stones !== undefined) blockedReason = stoneHints.pack;
    else if (weight > inventorySettings.maxWeightGrams)
        blockedReason = 'Камни слишком тяжёлые. Разгрузите рюкзак.';
    else if (findInventorySpace({ items, item: stonePile.item }) === null)
        blockedReason = 'Освободите одну ячейку в рюкзаке.';

    return [
        build,
        {
            ...target('gather-stones', stonePile.item.itemId),
            position: stonePile.position,
            label: 'Камни для очага',
            blockedReason,
        },
    ];
};
