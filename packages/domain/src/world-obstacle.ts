import type { PotatoBed } from './crop.ts';
import type { ChestSlot, RainCollector } from './inventory.ts';

export type BaseSleepThreat = 'roof' | 'perimeter' | 'gate';

export type BaseWalls = {
    readonly siteId: string;
    readonly sectionIds: readonly string[];
    /** Absent on older hosts. A breach disables shelter without uninstalling the roof. */
    readonly hasRoof?: boolean;
    /** Absent without a roof or on older hosts. Null means the gutter can be fitted. */
    readonly roofRain?: RainCollector | null;
    /** Absent on older hosts. The bed stays on the deck even without a roof. */
    readonly hasBed?: boolean;
    /** Absent on older hosts. Null before the plot is prepared. */
    readonly potatoBed?: PotatoBed | null;
    /** Absent on older hosts. Null means an empty fire pit, zero an unlit installation. */
    readonly yard?: {
        readonly hearthUntilWorldMs: number | null;
        /** Absent without a hearth or on older hosts. Null means the rack can be fitted. */
        readonly rackId?: string | null;
        readonly stones: 'pile' | 'pack' | 'chest' | 'crate' | 'corpse' | 'hearth';
    };
    /** Absent on older hosts. A null value offers both sites on this deck. */
    readonly chest?: { readonly slot: ChestSlot; readonly count: number } | null;
    /** Installed section IDs and 'gate'. Absent on hosts without fence damage. */
    readonly health?: Readonly<Record<string, number>>;
    /** Absent on hosts where installing and repairing the fence is silent. */
    readonly constructionNoiseRadiusMeters?: number;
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
