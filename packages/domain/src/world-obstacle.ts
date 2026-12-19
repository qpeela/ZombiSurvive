export type BaseWalls = {
    readonly siteId: string;
    readonly sectionIds: readonly string[];
    /** Absent on older hosts. A breach disables shelter without uninstalling the roof. */
    readonly hasRoof?: boolean;
    /** Installed section IDs and 'gate'. Absent on hosts without fence damage. */
    readonly health?: Readonly<Record<string, number>>;
    /** Installed plank IDs by health key. Only damaged parts on repair-aware hosts. */
    readonly damagedPlanks?: Readonly<Record<string, string>>;
    /** Absent on legacy hosts, null on a deck with an empty entrance. */
    readonly gate?: {
        readonly itemId: string;
        readonly isOpen: boolean;
        readonly revision: number;
    } | null;
};

type Bounds = {
    readonly id: string;
    readonly minXMeters: number;
    readonly minYMeters: number;
    readonly maxXMeters: number;
    readonly maxYMeters: number;
};

export type WorldObstacle = Bounds & {
    readonly isTransparent?: true;
    readonly passesShots?: true;
    /** Original bounds before sealing a joint for sight and projectile tests. */
    readonly fenceSection?: Bounds & { readonly isEntrance: boolean };
};
