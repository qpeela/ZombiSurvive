import {
    baseSites,
    fenceSettings,
    inventorySettings,
    itemDefinitions,
    pickupSettings,
} from '@zombi-survive/content';
import type {
    BaseWalls,
    InventoryCell,
    InventoryItem,
    ItemLocation,
    PlayerMovementState,
} from '@zombi-survive/domain';

import { canReachBed, installedWalls, nearbyWallSections } from './base-walls.ts';
import { playerInventory } from './equipment.ts';
import { findInventorySpace, inventoryWeightGrams } from './inventory.ts';
import { canReachChestSlot } from './supply-chest.ts';
import { distanceBetween } from './zombie-navigation.ts';

type DismantlingPlan =
    | { readonly refund: 0 | 1; readonly blocked: 'roof' | 'burning' | 'rack' }
    | { readonly refund: 0; readonly blocked: null }
    | {
          readonly refund: 1;
          readonly blocked:
              | 'gutter'
              | 'potato-bed'
              | 'hearth'
              | 'walls'
              | 'gate'
              | 'weight'
              | 'space'
              | 'chest'
              | 'contents'
              | 'bed'
              | 'occupied';
      }
    | { readonly refund: 1; readonly blocked: null; readonly cell: InventoryCell };

/** Preview and host use the same return policy. The host repeats it against staged items. */
export const planDismantling = ({
    walls,
    sectionId,
    items,
    worldTimeMs,
    isBedOccupied = false,
}: {
    readonly worldTimeMs?: number | undefined;
    readonly isBedOccupied?: boolean;
    readonly walls: BaseWalls;
    readonly sectionId: string;
    readonly items: readonly InventoryItem[];
}): DismantlingPlan | null => {
    if (sectionId === 'potato-bed') {
        if (walls.potatoBed === undefined || walls.potatoBed === null) return null;

        return { refund: 0, blocked: null };
    }

    if (sectionId === 'hearth') {
        const deadline = walls.yard?.hearthUntilWorldMs;
        if (deadline === undefined || deadline === null || worldTimeMs === undefined) return null;
        if (typeof walls.yard?.rackId === 'string') return { refund: 0, blocked: 'rack' };
        if (deadline > worldTimeMs) return { refund: 0, blocked: 'burning' };

        return { refund: 0, blocked: null };
    }

    if (sectionId === 'bed') {
        if (walls.hasBed !== true) return null;
        if (isBedOccupied) return { refund: 1, blocked: 'occupied' };
    } else if (sectionId === 'chest') {
        if (!walls.chest) return null;
        if (walls.chest.count > 0) return { refund: 1, blocked: 'contents' };
    } else if (sectionId === 'roof') {
        if (walls.hasRoof !== true) return null;
        if (walls.roofRain) return { refund: 1, blocked: 'gutter' };
    } else if (sectionId === 'foundation') {
        if (walls.hasRoof === true) return { refund: 1, blocked: 'roof' };
        if (walls.gate !== null) return { refund: 1, blocked: 'gate' };
        if (walls.sectionIds.length > 0) return { refund: 1, blocked: 'walls' };
        if (walls.chest) return { refund: 1, blocked: 'chest' };
        if (walls.hasBed === true) return { refund: 1, blocked: 'bed' };
        if (walls.yard?.stones === 'hearth') return { refund: 1, blocked: 'hearth' };
        if (walls.potatoBed !== undefined && walls.potatoBed !== null)
            return { refund: 1, blocked: 'potato-bed' };
    } else {
        const health = walls.health?.[sectionId];
        if (health === undefined) return null;
        const refund = health < fenceSettings.maxHealth ? 0 : 1;
        if (walls.hasRoof === true) return { refund, blocked: 'roof' };
        if (refund === 0) return { refund, blocked: null };
    }

    const weight = inventoryWeightGrams(items) + itemDefinitions.plank.weightGrams;
    if (weight > inventorySettings.maxWeightGrams) return { refund: 1, blocked: 'weight' };

    // An empty ID cannot match a carried item and release its cells during this fit check.
    const cell = findInventorySpace({ items, item: { kind: 'plank', itemId: '' } });

    return cell === null ? { refund: 1, blocked: 'space' } : { refund: 1, blocked: null, cell };
};

export const dismantleBase = ({
    confirmCropAtWorldMs,
    player,
    siteId,
    sectionId,
    locations,
    worldTimeMs,
    isBedOccupied = false,
}: {
    readonly worldTimeMs?: number | undefined;
    readonly isBedOccupied?: boolean;
    readonly confirmCropAtWorldMs?: number;
    readonly player: PlayerMovementState;
    readonly siteId: string;
    readonly sectionId: string;
    readonly locations: readonly ItemLocation[];
}): readonly ItemLocation[] => {
    const walls = installedWalls(locations);
    if (walls?.siteId !== siteId) return locations;

    const isEntrance = sectionId === 'gate' || sectionId === 'foundation' || sectionId === 'roof';
    if (sectionId === 'hearth' || sectionId === 'potato-bed') {
        const site = baseSites.find(candidate => candidate.id === siteId);
        if (site === undefined) return locations;

        const target = sectionId === 'hearth' ? site.yardHearth : site.potatoBed;
        if (distanceBetween(player.position, target.position) > pickupSettings.rangeMeters)
            return locations;
    } else if (sectionId === 'bed') {
        if (!canReachBed(walls, player.position)) return locations;
    } else if (sectionId === 'chest') {
        if (!walls.chest) return locations;
        if (!canReachChestSlot({ walls, slot: walls.chest.slot, from: player.position }))
            return locations;
    } else {
        const inReach = nearbyWallSections(walls, player.position, 'inspect').some(section =>
            isEntrance ? section.isEntrance : !section.isEntrance && section.id === sectionId,
        );
        if (!inReach) return locations;
    }

    const { playerId } = player;
    const plan = planDismantling({
        walls,
        sectionId,
        isBedOccupied,
        worldTimeMs,
        items: playerInventory(locations, playerId),
    });
    if (plan === null || plan.blocked !== null) return locations;

    if (sectionId === 'potato-bed') {
        const bed = walls.potatoBed;
        if (bed === null || bed === undefined) return locations;

        const expected = bed === 'empty' ? undefined : bed.plantedAtWorldMs;
        if (confirmCropAtWorldMs !== expected) return locations;

        return locations.map(location => {
            if (location.type !== 'potato-bed') return location;

            return { type: 'foundation', siteId, item: location.item };
        });
    }

    // Removing the unique installation makes its stones available at their source again.
    if (sectionId === 'hearth')
        return locations.filter(location => location.type !== 'yard-hearth');

    // Keep the original batch IDs. Only the first board of a pair can be reused.
    let returned = false;

    return locations.map(location => {
        if (
            location.type !== 'foundation' &&
            location.type !== 'bed' &&
            location.type !== 'chest' &&
            location.type !== 'roof' &&
            location.type !== 'gate' &&
            location.type !== 'wall'
        )
            return location;

        const part = location.type === 'wall' ? location.sectionId : location.type;
        if (part !== sectionId || location.siteId !== siteId) return location;

        const item = { kind: 'plank', itemId: location.item.itemId } as const;
        if (plan.refund === 0 || returned) return { type: 'consumed', item };

        returned = true;
        return { type: 'container', playerId, item, cell: plan.cell };
    });
};

export const discardPlank = ({
    playerId,
    itemId,
    locations,
}: {
    readonly playerId: string;
    readonly itemId: string;
    readonly locations: readonly ItemLocation[];
}): readonly ItemLocation[] => {
    const board = locations.find(location => location.item.itemId === itemId);
    if (board?.type !== 'container' || board.playerId !== playerId) return locations;

    const { item } = board;
    if (item.kind !== 'plank') return locations;

    return locations.map(location => (location === board ? { type: 'consumed', item } : location));
};
