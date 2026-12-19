export type BaseWalls = {
    readonly siteId: string;
    readonly sectionIds: readonly string[];
    /** Absent on legacy hosts, null on a deck with an empty entrance. */
    readonly gate?: {
        readonly itemId: string;
        readonly isOpen: boolean;
        readonly revision: number;
    } | null;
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
