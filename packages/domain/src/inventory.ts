import type { CropGrowth, PotatoBed } from './crop.ts';
import type {
    AmmoStack,
    AppleItem,
    BandageItem,
    DriedTomatoItem,
    FirewoodItem,
    GroundItem,
    Item,
    PotatoItem,
    PotatoStewItem,
    RationItem,
    RepairKit,
    SeedsItem,
    StewItem,
    TomatoItem,
    WaterTablet,
} from './item.ts';
import type { PlayerId } from './movement.ts';

export type InventoryCell = { readonly column: number; readonly row: number };
export type InventoryItem = Item & { readonly cell: InventoryCell };
export type ChestSlot = 'west' | 'east';
export const isChestSlot = (value: unknown): value is ChestSlot =>
    value === 'west' || value === 'east';
export type InventorySettings = {
    readonly columns: number;
    readonly rows: number;
    readonly maxWeightGrams: number;
};

type Plank = Extract<Item, { kind: 'plank' }>;
/** Old installations have full durability until the first impact. */
type InstalledPlank = Plank & { readonly durability?: number };

export type RainCollector = { readonly stockMs: number; readonly worldTimeMs: number };

export type RoofRainAction =
    | { readonly kind: 'install'; readonly itemId: string }
    | { readonly kind: 'draw'; readonly itemId: string; readonly revision: number }
    | { readonly kind: 'detach'; readonly drainRemainder: boolean };

export type ItemLocation =
    | {
          readonly type: 'roof-gutter';
          readonly siteId: string;
          readonly item: Extract<Item, { kind: 'gutter' }>;
          readonly collector: RainCollector;
      }
    | {
          readonly type: 'hearth-rack';
          readonly siteId: string;
          readonly item: Extract<Item, { kind: 'dryingRack' }>;
      }
    | {
          readonly type: 'yard-hearth';
          readonly siteId: string;
          readonly item: Extract<Item, { kind: 'hearthStones' }>;
          readonly hearthUntilWorldMs: number;
      }
    | {
          readonly type: 'tower-cache';
          readonly siteId: string;
          readonly item: Plank;
      }
    | {
          readonly type: 'bed';
          readonly siteId: string;
          readonly item: Plank;
      }
    | {
          readonly type: 'chest';
          readonly siteId: string;
          readonly slot: ChestSlot;
          readonly item: Plank;
      }
    | {
          readonly type: 'gate';
          readonly siteId: string;
          readonly item: InstalledPlank;
          readonly isOpen: boolean;
          readonly revision: number;
      }
    | {
          readonly type: 'wall';
          readonly siteId: string;
          readonly sectionId: string;
          readonly item: InstalledPlank;
      }
    | {
          readonly type: 'roof';
          readonly siteId: string;
          readonly item: Plank;
      }
    | {
          readonly type: 'foundation';
          readonly siteId: string;
          readonly item: Plank;
      }
    | {
          /** Still a foundation plank. A distinct type keeps older hosts from dropping the plot. */
          readonly type: 'potato-bed';
          readonly siteId: string;
          readonly potatoBed: PotatoBed;
          readonly item: Plank;
      }
    | (CropGrowth & { readonly type: 'planted'; readonly item: SeedsItem })
    | {
          readonly type: 'consumed';
          readonly item:
              | AmmoStack
              | AppleItem
              | TomatoItem
              | DriedTomatoItem
              | PotatoItem
              | PotatoStewItem
              | StewItem
              | BandageItem
              | FirewoodItem
              | Plank
              | RationItem
              | RepairKit
              | WaterTablet;
      }
    | { readonly type: 'expired'; readonly item: Item }
    | { readonly type: 'storage'; readonly item: Item; readonly storageId: string }
    | { readonly type: 'corpse'; readonly item: Item; readonly corpseId: string }
    | { readonly type: 'hands'; readonly item: Item; readonly playerId: PlayerId }
    | { readonly type: 'ground'; readonly item: GroundItem }
    | {
          readonly type: 'container';
          readonly item: Item;
          readonly playerId: PlayerId;
          readonly cell: InventoryCell;
      };
