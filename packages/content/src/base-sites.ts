import type { WorldPosition } from '@zombi-survive/domain';

const span = 2;
const thickness = 0.4;
export const fenceSettings = Object.freeze({
    maxHealth: 4,
    hitIntervalTicks: 20,
    noiseRadiusMeters: 12,
    noiseInterestTicks: 160,
});
export const roofSettings = Object.freeze({ planks: 2 });
export const potatoBedSources = Object.freeze(['potato-bed-1', 'potato-bed-2']);
export const baseBed = Object.freeze({ planks: 2 });
export const supplyChest = Object.freeze({
    id: 'supply-chest',
    name: 'Сундук для припасов',
    planks: 2,
    capacity: 4,
});

export const foundation = Object.freeze({
    widthMeters: 3 * span,
    heightMeters: 2 * span,
    planks: 2,
});

// The survey stake marks the middle of the future south entrance.
const planSite = ({
    id,
    name,
    position,
}: {
    readonly id: string;
    readonly name: string;
    readonly position: WorldPosition;
}) => {
    const { xMeters, yMeters } = position;
    const { widthMeters, heightMeters } = foundation;
    const left = xMeters - widthMeters / 2;
    const top = yMeters - heightMeters;
    const chestSlot = (side: 'west' | 'east') => {
        const offset = side === 'west' ? -widthMeters / 4 : widthMeters / 4;

        return Object.freeze({
            side,
            position: Object.freeze({ xMeters: xMeters + offset, yMeters: top + heightMeters / 2 }),
        });
    };
    const section = (side: 'north' | 'south' | 'east' | 'west', index: number) => {
        const isVertical = side === 'west' || side === 'east';
        const offset = (index + 0.5) * span;
        const edgeX = side === 'west' ? left : left + widthMeters;
        const edgeY = side === 'north' ? top : yMeters;
        const x = isVertical ? edgeX : left + offset;
        const y = isVertical ? top + offset : edgeY;
        const halfWidth = (isVertical ? thickness : span) / 2;
        const halfHeight = (isVertical ? span : thickness) / 2;

        return Object.freeze({
            id: `${side}-${String(index)}`,
            number: index + 1,
            side,
            isEntrance: side === 'south' && index === 1,
            position: Object.freeze({ xMeters: x, yMeters: y }),
            minXMeters: x - halfWidth,
            maxXMeters: x + halfWidth,
            minYMeters: y - halfHeight,
            maxYMeters: y + halfHeight,
        });
    };

    return Object.freeze({
        id,
        name,
        position: Object.freeze(position),
        footprint: Object.freeze({
            id,
            minXMeters: left - thickness / 2,
            minYMeters: top - thickness / 2,
            maxXMeters: left + widthMeters + thickness / 2,
            maxYMeters: yMeters + thickness / 2,
        }),
        floor: Object.freeze({ minXMeters: left, minYMeters: top, widthMeters, heightMeters }),
        stonePile: Object.freeze({
            item: Object.freeze({ kind: 'hearthStones', itemId: `${id}:stones` } as const),
            position: Object.freeze({ xMeters: xMeters - span, yMeters: yMeters + 3.5 }),
        }),
        yardHearth: Object.freeze({
            id: `${id}:hearth`,
            name: 'Очаг во дворе',
            position: Object.freeze({ xMeters: xMeters + span, yMeters: yMeters + 3.5 }),
        }),
        roofRain: Object.freeze({
            id: `${id}:roof-rain`,
            position: Object.freeze({
                xMeters: xMeters + widthMeters / 2 + 1.25,
                yMeters: yMeters + 1.5,
            }),
        }),
        potatoBed: Object.freeze({
            id: `${id}:potato-bed`,
            position: Object.freeze({ xMeters: xMeters + 3 * span, yMeters: yMeters + 2.5 }),
        }),
        bedPosition: Object.freeze({ xMeters, yMeters: top + heightMeters / 2 }),
        chestSlots: Object.freeze([chestSlot('west'), chestSlot('east')] as const),
        sections: Object.freeze([
            ...[0, 1, 2].map(index => section('north', index)),
            ...[0, 1, 2].map(index => section('south', index)),
            ...[0, 1].map(index => section('east', index)),
            ...[0, 1].map(index => section('west', index)),
        ]),
    });
};

export const baseSites = Object.freeze([
    planSite({
        id: 'sawmill-site',
        name: 'Площадка у лесопилки',
        position: { xMeters: -61, yMeters: 52 },
    }),
    planSite({
        id: 'farmstead-site',
        name: 'Площадка у хутора',
        position: { xMeters: -48, yMeters: 139 },
    }),
] as const);

export type BaseSite = (typeof baseSites)[number];
