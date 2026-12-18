export type WorldObstacle = {
    readonly id: string;
    readonly isTransparent?: true;
    readonly passesShots?: true;
    readonly minXMeters: number;
    readonly minYMeters: number;
    readonly maxXMeters: number;
    readonly maxYMeters: number;
};
