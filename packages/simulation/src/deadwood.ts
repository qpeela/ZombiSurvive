import { deadwood } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

import { playerHands, playerInventory } from './equipment.ts';
import { findInventorySpace } from './inventory.ts';
import { dropExpiredPlankBatches } from './sawmill.ts';

type ChoppingResult =
    | { readonly state: 'cancelled' | 'chopping' }
    | {
          readonly state: 'finished';
          readonly locations: readonly ItemLocation[];
          readonly readyAtWorldMs: number;
      };

/** The last deadline doubles as the pile revision, including after it has passed. */
export const stepChopping = ({
    locations,
    playerId,
    axeId,
    expectedReadyAtWorldMs,
    readyAtWorldMs,
    worldTimeMs,
    ticks,
}: {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly axeId: string;
    readonly expectedReadyAtWorldMs: number;
    readonly readyAtWorldMs: number;
    readonly worldTimeMs: number;
    readonly ticks: number;
}): ChoppingResult => {
    const isCurrent = expectedReadyAtWorldMs === readyAtWorldMs;
    const isReady = worldTimeMs >= readyAtWorldMs;
    if (!isCurrent || !isReady) return { state: 'cancelled' };

    const hands = playerHands(locations, playerId);
    if (hands?.kind !== 'axe' || hands.itemId !== axeId) return { state: 'cancelled' };

    const nextReadyAtWorldMs = worldTimeMs + deadwood.restockMs;
    if (!Number.isSafeInteger(nextReadyAtWorldMs)) return { state: 'cancelled' };

    const item = {
        kind: 'firewood',
        itemId: `${deadwood.id}:restock:${String(nextReadyAtWorldMs)}`,
    } as const;
    const cell = findInventorySpace({ items: playerInventory(locations, playerId), item });
    if (cell === null) return { state: 'cancelled' };

    if (ticks < deadwood.chopTicks) return { state: 'chopping' };

    return {
        state: 'finished',
        readyAtWorldMs: nextReadyAtWorldMs,
        locations: [
            ...dropExpiredPlankBatches(locations),
            { type: 'container', playerId, item, cell },
        ],
    };
};
