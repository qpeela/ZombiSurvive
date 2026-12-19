export type BaseWalls = {
    readonly siteId: string;
    readonly sectionIds: readonly string[];
};

export type WorldObstacle = {
    readonly id: string;
    readonly isTransparent?: true;
    readonly passesShots?: true;
    readonly minXMeters: number;
    readonly minYMeters: number;
    readonly maxXMeters: number;
    readonly maxYMeters: number;
};
