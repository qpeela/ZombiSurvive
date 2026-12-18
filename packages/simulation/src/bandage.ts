import { medicalOutpost } from '@zombi-survive/content';
import {
    type BleedingState,
    type ItemLocation,
    type PlayerHealth,
    restockPointId,
} from '@zombi-survive/domain';

import { playerWounds } from './bleeding.ts';

type BandageInput = {
    readonly locations: readonly ItemLocation[];
    readonly player: PlayerHealth & BleedingState;
    readonly itemId: string;
    readonly woundId?: number;
};

/** A concrete owned item is consumed once; no health is restored. */
export const useBandage = ({
    locations,
    player,
    itemId,
    woundId,
}: BandageInput): {
    readonly locations: readonly ItemLocation[];
    readonly player: PlayerHealth & BleedingState;
} => {
    const isWoundedAndAlive = player.health > 0 && player.bleedingTicks > 0;
    const bandage = locations.find(location => {
        const isOwned = location.type === 'container' && location.playerId === player.playerId;
        const isBandage = location.item.kind === 'bandage' && location.item.itemId === itemId;

        return isOwned && isBandage;
    });

    if (!isWoundedAndAlive || bandage === undefined) {
        return { locations, player };
    }

    const wounds = playerWounds(player);
    const selected = wounds.find(wound => {
        const isTarget = woundId === undefined || wound.id === woundId;

        return isTarget && wound.status === 'bleeding';
    });
    if (selected === undefined) return { player, locations };

    const treated = wounds.map(wound =>
        wound === selected ? { ...wound, status: 'bandaged' as const } : wound,
    );
    const stillBleeding = treated.some(wound => wound.status === 'bleeding');

    return {
        locations: locations.flatMap(location => {
            if (location !== bandage) return [location];

            const pointId = restockPointId(itemId) ?? itemId;
            // Keep durable world instances in the manifest, just like spent ammo packs.
            return pointId === medicalOutpost.bandageItemId
                ? [{ type: 'consumed' as const, item: { itemId, kind: 'bandage' as const } }]
                : [];
        }),
        player: {
            ...player,
            ...(player.wounds === undefined ? {} : { wounds: treated }),
            bleedingTicks: stillBleeding ? player.bleedingTicks : 0,
        },
    };
};
