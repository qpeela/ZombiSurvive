import type { GroundItem } from '@zombi-survive/domain';

import { supplyChest } from './base-sites.ts';
import { towerCache } from './fire-tower.ts';

/** New uses for existing ruins. Floors and markings leave collision geometry intact. */
export const militaryWarehouse = Object.freeze({
    id: 'military-warehouse',
    name: 'Военный склад',
    chunkX: 0,
    chunkY: -1,
    entrance: Object.freeze({ xMeters: -1, yMeters: -72 }),
    floor: Object.freeze({
        minXMeters: -5,
        minYMeters: -70,
        widthMeters: 10.5,
        heightMeters: 11.5,
    }),
    stock: Object.freeze([
        Object.freeze({ id: 'warehouse-pistol-1', kind: 'pistol', xMeters: -1, yMeters: -68 }),
        Object.freeze({ id: 'warehouse-ammo-1', kind: 'ammo9mm', xMeters: 1, yMeters: -68 }),
        Object.freeze({ id: 'warehouse-pistol-2', kind: 'pistol', xMeters: -1, yMeters: -63 }),
        Object.freeze({ id: 'warehouse-ammo-2', kind: 'ammo9mm', xMeters: 1, yMeters: -63 }),
    ] as const),
});

export const rainBarrel = Object.freeze({
    position: Object.freeze({ xMeters: -66.5, yMeters: -7 }),
    capacity: 4,
    rainMsPerServing: 60 * 60 * 1000,
});

export const workshopTap = Object.freeze({
    supplyDurationMs: 24 * 60 * 60 * 1000,
    position: Object.freeze({ xMeters: -64, yMeters: -2 }),
});

export const burner = Object.freeze({
    position: Object.freeze({ xMeters: -66.5, yMeters: 1 }),
    cookTicks: 40,
});

export const workshopHearth = Object.freeze({
    id: 'workshop-hearth',
    name: 'Дровяной очаг',
    position: Object.freeze({ xMeters: -59, yMeters: -10 }),
    burnDurationMs: 2 * 3_600_000,
    boilTicks: 40,
    dryTomatoTicks: 40,
    cookTicks: 40,
    warmthRadiusMeters: 2,
    warmingMultiplier: 3,
});

const workbenchPosition = Object.freeze({ xMeters: -61.5, yMeters: -2 });
export const workbench = Object.freeze({
    position: workbenchPosition,
    repairTicks: 40,
    baseRepair: 4,
    trainedRepair: 8,
    spare: Object.freeze({
        itemId: 'chunk-loot-v1:-1:0:spare-kit',
        kind: 'repairKit',
        position: Object.freeze({ xMeters: -61, yMeters: -2 }),
    } satisfies GroundItem),
    kit: Object.freeze({
        itemId: 'chunk-loot-v1:-1:0:repair-kit',
        kind: 'repairKit',
        position: workbenchPosition,
    } satisfies GroundItem),
});

export const sleepingBag = Object.freeze({
    id: 'workshop-bed',
    position: Object.freeze({ xMeters: -63, yMeters: 2.5 }),
});

export const workshopBench = Object.freeze({
    id: 'workshop-bench',
    position: Object.freeze({ xMeters: -63, yMeters: -8 }),
});

export const workshopCanopy = Object.freeze({
    minXMeters: -65,
    maxXMeters: -61,
    minYMeters: -10,
    maxYMeters: -7,
});

export const workshopRation = Object.freeze({
    itemId: 'chunk-loot-v1:-1:0:workshop-ration',
    kind: 'ration',
    position: Object.freeze({ xMeters: -63, yMeters: 0 }),
} satisfies GroundItem);

const workshopCratePosition = Object.freeze({ xMeters: -59.5, yMeters: 0 });

export const workshopCrate = Object.freeze({
    id: 'workshop-crate',
    name: 'Ящик мастерской',
    capacity: 4,
    chunkX: -1,
    chunkY: 0,
    position: workshopCratePosition,
    cloth: Object.freeze({
        itemId: 'chunk-loot-v1:-1:0:crate-cloth',
        kind: 'cloth',
        position: workshopCratePosition,
    } satisfies GroundItem),
    tablet: Object.freeze({
        itemId: 'chunk-loot-v1:-1:0:water-tablet',
        kind: 'waterTablet',
        position: workshopCratePosition,
    } satisfies GroundItem),
    stock: Object.freeze({
        itemId: 'chunk-loot-v1:-1:0:crate-bandage',
        kind: 'bandage',
        position: workshopCratePosition,
    } satisfies GroundItem),
});

const groceryCratePosition = Object.freeze({ xMeters: 64, yMeters: 65.5 });
export const groceryCrate = Object.freeze({
    id: 'grocery-crate',
    name: 'Ящик магазина',
    position: groceryCratePosition,
    stock: Object.freeze([
        Object.freeze({
            itemId: 'chunk-loot-v1:1:1:grocery-ration',
            kind: 'ration',
            position: groceryCratePosition,
        }),
        Object.freeze({
            itemId: 'chunk-loot-v1:1:1:grocery-water',
            kind: 'waterBottle',
            servings: 1,
            position: groceryCratePosition,
        }),
    ] as const satisfies readonly GroundItem[]),
});

export const isGroceryStock = (itemId: string): boolean =>
    groceryCrate.stock.some(item => item.itemId === itemId);

export const groceryApple = Object.freeze({
    itemId: 'chunk-loot-v1:1:1:grocery-apple',
    kind: 'apple',
    harvestedAtWorldMs: 0,
    position: Object.freeze({ xMeters: 65, yMeters: 65.5 }),
} satisfies GroundItem);

export const groceryStore = Object.freeze({
    id: 'grocery-store',
    name: 'Продуктовый магазин',
    chunkX: 1,
    chunkY: 1,
    entrance: Object.freeze({ xMeters: 64, yMeters: 57 }),
    floor: Object.freeze({ minXMeters: 60, minYMeters: 60, widthMeters: 9.5, heightMeters: 9.5 }),
});

// Two open homes share the existing v1 ruins. The lane runs south from the workshop.
export const residentialStreet = Object.freeze([
    Object.freeze({
        id: 'west-home',
        name: 'Дом с кухней',
        chunkX: -1,
        chunkY: 1,
        entrance: Object.freeze({ xMeters: -71, yMeters: 57 }),
        floor: Object.freeze({ minXMeters: -73, minYMeters: 60, widthMeters: 7, heightMeters: 8 }),
    }),
    Object.freeze({
        id: 'east-home',
        name: 'Дом с садом',
        chunkX: -1,
        chunkY: 1,
        entrance: Object.freeze({ xMeters: -60.5, yMeters: 57 }),
        floor: Object.freeze({ minXMeters: -62, minYMeters: 60, widthMeters: 7, heightMeters: 8 }),
    }),
] as const);

export const deadwood = Object.freeze({
    id: 'deadwood',
    name: 'Валежник',
    position: Object.freeze({ xMeters: -54, yMeters: 29 }),
    chopTicks: 40,
    restockMs: 8 * 3_600_000,
});

const sawmillPosition = Object.freeze({ xMeters: -51, yMeters: 44 });
export const sawmill = Object.freeze({
    id: 'sawmill',
    name: 'Лесопилка',
    position: sawmillPosition,
    trail: Object.freeze([
        deadwood.position,
        Object.freeze({ xMeters: -53, yMeters: 32 }),
        Object.freeze({ xMeters: -52, yMeters: 36 }),
        Object.freeze({ xMeters: -51, yMeters: 40 }),
        sawmillPosition,
    ] as const),
    planksPerBundle: 2,
});

const gardenPosition = Object.freeze({ xMeters: -57, yMeters: 70 });
export const garden = Object.freeze({
    position: gardenPosition,
    moistureMs: 30 * 3_600_000,
    maturityMs: 48 * 3_600_000,
    seeds: Object.freeze({
        itemId: 'chunk-loot-v1:-1:1:tomato-seeds',
        kind: 'seeds',
        position: gardenPosition,
    } satisfies GroundItem),
});

const springPosition = Object.freeze({ xMeters: -51, yMeters: 102 });
export const forestSpring = Object.freeze({
    id: 'forest-spring',
    name: 'Родник',
    position: springPosition,
    bottlePosition: Object.freeze({
        xMeters: springPosition.xMeters + 1.25,
        yMeters: springPosition.yMeters,
    }),
    trail: Object.freeze([
        Object.freeze({ xMeters: -57, yMeters: 72 }),
        Object.freeze({ xMeters: -53, yMeters: 79 }),
        Object.freeze({ xMeters: -55, yMeters: 87 }),
        Object.freeze({ xMeters: -51, yMeters: 96 }),
        springPosition,
    ] as const),
});

// The old ruins occupy the west half of the yard. Both furrows are east of the wall.
export const farmstead = Object.freeze({
    id: 'farmstead',
    name: 'Хутор',
    chunkX: -1,
    chunkY: 2,
    entrance: Object.freeze({ xMeters: -64, yMeters: 121 }),
    floor: Object.freeze({ minXMeters: -69, minYMeters: 123, widthMeters: 19, heightMeters: 10 }),
    trail: Object.freeze([
        Object.freeze({ xMeters: -53, yMeters: 110 }),
        Object.freeze({ xMeters: -56, yMeters: 117 }),
        Object.freeze({ xMeters: -57, yMeters: 123 }),
    ] as const),
    // Two rows supply two 30-hour meals per cycle. The garden covers late trips.
    maturityMs: 60 * 3_600_000,
    rows: Object.freeze([
        Object.freeze({
            id: 'potato-north',
            name: 'Северный ряд',
            position: Object.freeze({ xMeters: -54, yMeters: 126 }),
        }),
        Object.freeze({
            id: 'potato-south',
            name: 'Южный ряд',
            position: Object.freeze({ xMeters: -54, yMeters: 130 }),
        }),
    ] as const),
});

const fridgePosition = Object.freeze({ xMeters: -69.5, yMeters: 67 });
export const fridge = Object.freeze({
    id: 'kitchen-fridge',
    name: 'Холодильник',
    position: fridgePosition,
    capacity: 4,
    agingDivisor: 4,
    powerDurationMs: 36 * 60 * 60 * 1000,
    stock: Object.freeze({
        itemId: 'chunk-loot-v1:-1:1:fridge-apple',
        kind: 'apple',
        harvestedAtWorldMs: 0,
        position: fridgePosition,
    } satisfies GroundItem),
});

export const storageName = (id: string): string => {
    if (id === supplyChest.id) return supplyChest.name;
    if (id === towerCache.id) return towerCache.name;
    if (id === fridge.id) return fridge.name;

    return id === groceryCrate.id ? groceryCrate.name : workshopCrate.name;
};

export const worldLandmarks = Object.freeze([
    ...residentialStreet,
    farmstead,
    groceryStore,
    militaryWarehouse,
    Object.freeze({
        id: 'repair-workshop',
        name: 'Ремонтная мастерская',
        chunkX: -1,
        chunkY: 0,
        entrance: Object.freeze({ xMeters: -65, yMeters: -6 }),
        floor: Object.freeze({
            minXMeters: -69,
            minYMeters: -4,
            widthMeters: 10.5,
            heightMeters: 9.5,
        }),
    }),
] as const);

export const workshopDoor = Object.freeze({
    maxHealth: 4,
    barricadeHealth: 6,
    hitIntervalTicks: 20,
    noiseRadiusMeters: 9,
    noiseInterestTicks: 120,
    position: Object.freeze({ xMeters: -65, yMeters: -4 }),
    obstacle: Object.freeze({
        id: 'workshop-door',
        minXMeters: -66.5,
        maxXMeters: -63.5,
        minYMeters: -4.2,
        maxYMeters: -3.8,
    }),
});

export const workshopWindow = Object.freeze({
    position: Object.freeze({ xMeters: -60, yMeters: 5.25 }),
    obstacle: Object.freeze({
        id: 'workshop-window',
        isTransparent: true,
        minXMeters: -61,
        maxXMeters: -59,
        minYMeters: 5.05,
        maxYMeters: 5.45,
    }),
    landingOffsetMeters: 1,
});
