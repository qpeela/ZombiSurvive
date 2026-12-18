import { clubDurability, clubMaxDurability, workbench } from '@zombi-survive/content';
import type { ItemLocation } from '@zombi-survive/domain';

/** null aborts the repair. During work neither input is reserved or changed. */
export const stepClubRepair = ({
    locations,
    playerId,
    itemId,
    kitId,
    durability,
    ticks,
}: {
    readonly locations: readonly ItemLocation[];
    readonly playerId: string;
    readonly itemId: string;
    readonly kitId: string;
    readonly durability: number;
    readonly ticks: number;
}): readonly ItemLocation[] | null => {
    const carried = (location: ItemLocation): boolean =>
        location.type === 'container' && location.playerId === playerId;
    const club = locations.find(location => carried(location) && location.item.itemId === itemId);
    const kit = locations.find(location => carried(location) && location.item.itemId === kitId);
    if (club?.item.kind !== 'club' || kit?.item.kind !== 'repairKit') return null;
    if (durability >= clubMaxDurability || clubDurability(club.item) !== durability) return null;
    if (ticks < workbench.repairTicks) return locations;

    const repaired = { ...club.item, durability: clubMaxDurability };
    const spent = kit.item;
    return locations.map((location): ItemLocation => {
        if (location === club && location.type === 'container')
            return { ...location, item: repaired };
        if (location === kit) return { type: 'consumed', item: spent };

        return location;
    });
};
