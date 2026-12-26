const junction = Object.freeze({ xMeters: -113, yMeters: 78 });
const position = Object.freeze({ xMeters: -177, yMeters: 78 });

// Each v1 seam is a waypoint, including westbound and northbound crossings.
const fromSawmill = Object.freeze([
    Object.freeze({ xMeters: -66, yMeters: 54 }),
    Object.freeze({ xMeters: -76, yMeters: 51 }),
    Object.freeze({ xMeters: -86, yMeters: 52 }),
    Object.freeze({ xMeters: -96, yMeters: 52 }),
    Object.freeze({ xMeters: -105, yMeters: 52 }),
    Object.freeze({ xMeters: -113, yMeters: 53 }),
    Object.freeze({ xMeters: -114, yMeters: 61 }),
    Object.freeze({ xMeters: -115, yMeters: 69 }),
    junction,
] as const);

const fromFarmstead = Object.freeze([
    Object.freeze({ xMeters: -53, yMeters: 141 }),
    Object.freeze({ xMeters: -64, yMeters: 143 }),
    Object.freeze({ xMeters: -75, yMeters: 141 }),
    Object.freeze({ xMeters: -86, yMeters: 140 }),
    Object.freeze({ xMeters: -96, yMeters: 140 }),
    Object.freeze({ xMeters: -105, yMeters: 140 }),
    Object.freeze({ xMeters: -113, yMeters: 141 }),
    Object.freeze({ xMeters: -114, yMeters: 132 }),
    Object.freeze({ xMeters: -112, yMeters: 123 }),
    Object.freeze({ xMeters: -111, yMeters: 114 }),
    Object.freeze({ xMeters: -113, yMeters: 105 }),
    Object.freeze({ xMeters: -113, yMeters: 96 }),
    Object.freeze({ xMeters: -113, yMeters: 87 }),
    junction,
] as const);

const approach = Object.freeze([
    junction,
    Object.freeze({ xMeters: -122, yMeters: 80 }),
    Object.freeze({ xMeters: -132, yMeters: 79 }),
    Object.freeze({ xMeters: -142, yMeters: 77 }),
    Object.freeze({ xMeters: -151, yMeters: 78 }),
    Object.freeze({ xMeters: -160, yMeters: 78 }),
    Object.freeze({ xMeters: -170, yMeters: 78 }),
    position,
] as const);

// The two open ends of the shed flank the existing east wall in v1.
const shedFloor = Object.freeze({
    minXMeters: -318,
    minYMeters: -67,
    widthMeters: 3,
    heightMeters: 6,
});

export const freightStation = Object.freeze({
    id: 'freight-station',
    name: 'Товарная станция',
    position: Object.freeze({ xMeters: -320, yMeters: -64 }),
    chunkX: -5,
    chunkY: -1,
    floor: shedFloor,
    alarm: Object.freeze({
        position: Object.freeze({
            xMeters: shedFloor.minXMeters + shedFloor.widthMeters / 2,
            yMeters: shedFloor.minYMeters + shedFloor.heightMeters,
        }),
        noiseRadiusMeters: 14,
        noiseInterestTicks: 200,
    }),
    tracksEntrance: Object.freeze({ xMeters: -316.5, yMeters: -60 }),
    yardEntrance: Object.freeze({ xMeters: -316.5, yMeters: -68 }),
    gutter: Object.freeze({ xMeters: -315.5, yMeters: -62.5 }),
});

// The south wall of the v1 ruins forms the back of the house. Both paths are walkable.
export const foresterHouse = Object.freeze({
    id: 'forester-house',
    name: 'Дом лесника',
    position: Object.freeze({ xMeters: -304, yMeters: 205 }),
    chunkX: -5,
    chunkY: 3,
    floor: Object.freeze({ minXMeters: -323, minYMeters: 197.5, widthMeters: 6, heightMeters: 5 }),
    canopy: Object.freeze({
        minXMeters: -323,
        minYMeters: 202.5,
        widthMeters: 16,
        heightMeters: 4,
    }),
    fork: Object.freeze({ xMeters: -304, yMeters: 200 }),
    clearing: Object.freeze({ xMeters: -317, yMeters: 200 }),
    woodpile: Object.freeze({ xMeters: -307, yMeters: 205 }),
    porch: Object.freeze({ xMeters: -320, yMeters: 205 }),
    rack: Object.freeze({ xMeters: -320, yMeters: 198 }),
});

export const towerCache = Object.freeze({
    id: 'tower-cache',
    name: 'Путевой тайник',
    position: Object.freeze({ xMeters: position.xMeters + 5, yMeters: position.yMeters }),
    planks: 2,
    capacity: 2,
});

export const fireTower = Object.freeze({
    id: 'fire-tower',
    name: 'Пожарная вышка',
    position,
    fromSawmill,
    fromFarmstead,
    approach,
    // Both survey posts can be found before reading the tower map.
    destinations: Object.freeze([freightStation, foresterHouse] as const),
    signs: Object.freeze([
        Object.freeze({ xMeters: -67, yMeters: 52, arrow: '←' }),
        Object.freeze({ xMeters: -113, yMeters: 51, arrow: '↓' }),
        Object.freeze({ xMeters: -55, yMeters: 139, arrow: '←' }),
        Object.freeze({ xMeters: -113, yMeters: 143, arrow: '↑' }),
        Object.freeze({ xMeters: -109, yMeters: junction.yMeters, arrow: '←' }),
    ] as const),
});
