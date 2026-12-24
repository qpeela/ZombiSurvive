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

export const fireTower = Object.freeze({
    id: 'fire-tower',
    name: 'Пожарная вышка',
    position,
    fromSawmill,
    fromFarmstead,
    approach,
    // Both survey posts can be found before reading the tower map.
    destinations: Object.freeze([
        Object.freeze({
            id: 'freight-station',
            name: 'Товарная станция',
            position: Object.freeze({ xMeters: -320, yMeters: -64 }),
        }),
        Object.freeze({
            id: 'forester-house',
            name: 'Дом лесника',
            position: Object.freeze({ xMeters: -304, yMeters: 205 }),
        }),
    ] as const),
    signs: Object.freeze([
        Object.freeze({ xMeters: -67, yMeters: 52, arrow: '←' }),
        Object.freeze({ xMeters: -113, yMeters: 51, arrow: '↓' }),
        Object.freeze({ xMeters: -55, yMeters: 139, arrow: '←' }),
        Object.freeze({ xMeters: -113, yMeters: 143, arrow: '↑' }),
        Object.freeze({ xMeters: -109, yMeters: junction.yMeters, arrow: '←' }),
    ] as const),
});
