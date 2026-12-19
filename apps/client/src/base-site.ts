import {
    type BaseSite,
    baseSites,
    fenceSettings,
    foundation,
    itemDefinitions,
    pickupSettings,
    roofSettings,
} from '@zombi-survive/content';
import type { BaseWalls, InventoryItem, WorldPosition } from '@zombi-survive/domain';
import type {
    BuildRoofCommand,
    DismantleBaseCommand,
    RepairFenceCommand,
} from '@zombi-survive/protocol';
import { hasRoofSupports, overlapsObstacle, planDismantling } from '@zombi-survive/simulation';
import type { GameObjects, Scene } from 'phaser';

import { isWithinPickupRange } from './nearby-loot.js';

const { widthMeters, heightMeters, planks } = foundation;
const weightGrams = planks * itemDefinitions.plank.weightGrams;
export const foundationCost = `Основание ${String(widthMeters)} × ${String(heightMeters)} м · ${String(planks)} доски (${String(weightGrams)} г)`;

export const nearbyBaseSite = (position: WorldPosition): BaseSite | undefined =>
    baseSites.find(site => isWithinPickupRange(position, site.position));

export const foundationReason = ({
    site,
    position,
    count,
    foundationSiteId,
    blockedSiteId,
}: {
    readonly site: BaseSite;
    readonly position: WorldPosition;
    readonly count: number;
    readonly foundationSiteId: string | null | undefined;
    readonly blockedSiteId: string | undefined;
}): string | null => {
    if (foundationSiteId === undefined) return 'Для укладки обновите хост.';
    if (foundationSiteId !== null) {
        const built = baseSites.find(candidate => candidate.id === foundationSiteId);

        return `Основание уже уложено · ${built?.name ?? 'Другой участок'}`;
    }

    if (count < planks) return `Нужны ${String(planks)} доски в рюкзаке.`;
    if (!isWithinPickupRange(position, site.position) || overlapsObstacle(position, site.footprint))
        return 'Встаньте перед южным входом, за контуром.';
    if (site.id === blockedSiteId) return 'Площадка занята. Освободите место для настила.';

    return null;
};

// Inspect from the stake, then walk around the footprint without leaving the preview.
export const isNearPlan = (site: BaseSite, position: WorldPosition): boolean => {
    const { minXMeters, minYMeters } = site.floor;
    const { xMeters, yMeters } = position;
    const dx = Math.max(0, minXMeters - xMeters, xMeters - minXMeters - widthMeters);
    const dy = Math.max(0, minYMeters - yMeters, yMeters - minYMeters - heightMeters);

    return Math.hypot(dx, dy) <= pickupSettings.rangeMeters;
};

const colors = { free: 0x9fe5b0, occupied: 0xff876f, hidden: 0x89958d, built: 0xffd387 };
const entranceLabels = { free: 'свободен', occupied: 'занят', hidden: 'вне обзора' };
type Section = BaseSite['sections'][number];
type Slot = { readonly section: Section; readonly state: keyof typeof entranceLabels };

const directions = { north: 'Север', south: 'Юг', west: 'Запад', east: 'Восток' };
export type FenceRepair = Omit<RepairFenceCommand, 'protocolVersion' | 'inventoryVersion'>;

/** Undefined hides the action, null offers it with a missing-plank explanation. */
export const fenceRepair = ({
    walls,
    section,
    plankId,
}: {
    readonly walls: BaseWalls;
    readonly section: Section;
    readonly plankId: string | undefined;
}): FenceRepair | null | undefined => {
    const sectionId = section.isEntrance ? 'gate' : section.id;
    const targetId = walls.damagedPlanks?.[sectionId];
    const durability = walls.health?.[sectionId];
    if (targetId === undefined || durability === undefined) return;
    if (plankId === undefined) return null;

    return {
        type: 'repair-fence',
        siteId: walls.siteId,
        sectionId,
        targetId,
        durability,
        itemId: plankId,
        ...(section.isEntrance && walls.gate ? { gateRevision: walls.gate.revision } : {}),
    };
};

export type Dismantling = {
    readonly command: Omit<DismantleBaseCommand, 'protocolVersion' | 'inventoryVersion'>;
    readonly label: string;
    readonly disabled: boolean;
    readonly reason: string | null;
};

const plank = itemDefinitions.plank;
const partNames = { wall: 'стену', gate: 'калитку', foundation: 'основание', roof: 'крышу' };
const blockedReasons = {
    roof: 'Сначала снимите крышу у южного входа.',
    gate: 'Сначала разберите калитку.',
    walls: 'Чтобы снять основание, разберите все стены.',
    weight: `Доска весит ${String(plank.weightGrams)} г. Разгрузите рюкзак.`,
    space: `Для возврата доски освободите в рюкзаке место ${String(plank.columns)} × ${String(plank.rows)}.`,
};

export type RoofAssembly = {
    readonly command: Omit<BuildRoofCommand, 'protocolVersion' | 'inventoryVersion'>;
    readonly reason: string | null;
};

const roofBoards = String(roofSettings.planks);
export const roofCost = `Собрать крышу · ${roofBoards}\u00a0доски (${String(roofSettings.planks * plank.weightGrams)}\u00a0г)`;

export const roofAssembly = ({
    walls,
    baseRevision,
    boards,
}: {
    readonly walls: BaseWalls;
    readonly baseRevision: number | undefined;
    readonly boards: readonly InventoryItem[];
}): RoofAssembly | undefined => {
    if (walls.hasRoof !== false || baseRevision === undefined) return;

    const plankIds = boards.slice(0, roofSettings.planks).map(board => board.itemId);
    let reason = null;
    if (!hasRoofSupports(walls)) reason = 'Для крыши нужны все стены и калитка.';
    else if (plankIds.length < roofSettings.planks)
        reason = `Для крыши нужны ${roofBoards} доски в рюкзаке.`;

    return {
        command: { type: 'build-roof', siteId: walls.siteId, baseRevision, plankIds },
        reason,
    };
};

export const dismantlingAction = ({
    walls,
    section,
    baseRevision,
    items,
}: {
    readonly walls: BaseWalls;
    readonly section: Section;
    readonly baseRevision: number | undefined;
    readonly items: readonly InventoryItem[];
}): Dismantling | undefined => {
    if (baseRevision === undefined) return;

    const support = walls.gate === null ? 'foundation' : 'gate';
    const entrance = walls.hasRoof === true ? 'roof' : support;
    const sectionId = section.isEntrance ? entrance : section.id;
    const plan = planDismantling({ walls, sectionId, items });
    if (plan === null) return;

    const part = section.isEntrance ? entrance : 'wall';
    const refund = plan.refund === 0 ? 'без возврата' : '+1\u00a0доска';
    let hint = null;
    if (part === 'gate') hint = 'Основание снимается после калитки и стен.';
    if (part === 'roof') {
        hint = hasRoofSupports(walls)
            ? 'Крыша защищает от дождя. Для разборки ограды снимите крышу.'
            : 'Крыша пропускает дождь. Восстановите ограду.';
    }

    return {
        command: { type: 'dismantle-base', siteId: walls.siteId, sectionId, baseRevision },
        label: `${part === 'roof' ? 'Снять' : 'Разобрать'} ${partNames[part]} · ${refund}`,
        reason: plan.blocked === null ? hint : blockedReasons[plan.blocked],
        disabled: plan.blocked !== null,
    };
};

export const fenceCondition = (health: number | undefined): string =>
    health === undefined ? '' : ` · Прочность ${String(health)}/${String(fenceSettings.maxHealth)}`;

export const wallTitle = (section: Section, health?: number): string => {
    const name = `${directions[section.side]} · секция ${String(section.number)}`;

    return health === undefined
        ? `${name} · ${String(itemDefinitions.plank.weightGrams)} г`
        : name + fenceCondition(health);
};

export const nearestDeckPoint = (
    { footprint }: BaseSite,
    player: WorldPosition,
): WorldPosition => ({
    xMeters: Math.max(footprint.minXMeters, Math.min(footprint.maxXMeters, player.xMeters)),
    yMeters: Math.max(footprint.minYMeters, Math.min(footprint.maxYMeters, player.yMeters)),
});

export const inspectSections = ({
    site,
    visibleOccupants,
    canSee,
}: {
    readonly site: BaseSite;
    readonly visibleOccupants: readonly WorldPosition[];
    readonly canSee: (position: WorldPosition) => boolean;
}): readonly Slot[] =>
    site.sections.map(section => {
        if (!canSee(section.position)) return { section, state: 'hidden' };

        const isOccupied = visibleOccupants.some(position => overlapsObstacle(position, section));

        return { section, state: isOccupied ? 'occupied' : 'free' };
    });

const describeSlots = (slots: readonly Slot[]): string => {
    const entrance = slots.find(slot => slot.section.isEntrance);
    const gate = entranceLabels[entrance?.state ?? 'hidden'];
    const walls = slots.filter(slot => !slot.section.isEntrance);
    const free = walls.filter(slot => slot.state === 'free').length;
    const occupied = walls.filter(slot => slot.state === 'occupied').length;
    const hidden = walls.length - free - occupied;
    const unseen = hidden > 0 ? ` · вне обзора ${String(hidden)}` : '';

    return `Вход ${gate} · Секции ━ свободно ${String(free)} · × занято ${String(occupied)}${unseen}`;
};

const badgeOffsets = { north: [0, -19], south: [0, 19], east: [19, 0], west: [-19, 0] } as const;
const drawSlot = (
    graphics: GameObjects.Graphics,
    { section, state }: { section: Section; state: keyof typeof colors },
    scale: number,
): void => {
    const { xMeters, yMeters } = section.position;
    const x = xMeters * scale;
    const y = yMeters * scale;
    const width = Math.round((section.maxXMeters - section.minXMeters) * scale) - 4;
    const height = Math.round((section.maxYMeters - section.minYMeters) * scale) - 4;
    const color = colors[state];
    if (section.isEntrance) {
        for (const edge of [x - width / 2 + 3, x + width / 2 - 3]) {
            graphics
                .lineStyle(3, color)
                .lineBetween(edge - 5, y + 17, edge, y + 11)
                .lineBetween(edge, y + 11, edge + 5, y + 17)
                .lineBetween(edge, y + 11, edge, y + 27);
        }
    } else {
        graphics
            .fillStyle(0x10201e)
            .fillRect(x - width / 2 - 2, y - height / 2 - 2, width + 4, height + 4)
            .fillStyle(color, state === 'hidden' ? 0.4 : 1)
            .fillRect(x - width / 2, y - height / 2, width, height);
    }

    if (state === 'occupied') {
        const [dx, dy] = badgeOffsets[section.side];
        const badgeX = x + dx;
        const badgeY = y + dy;
        graphics
            .fillStyle(0x441d1a)
            .fillRect(badgeX - 9, badgeY - 9, 18, 18)
            .lineStyle(3, color)
            .lineBetween(badgeX - 5, badgeY - 5, badgeX + 5, badgeY + 5)
            .lineBetween(badgeX - 5, badgeY + 5, badgeX + 5, badgeY - 5);
    }
};

const drawWall = (drawing: GameObjects.Graphics, section: Section, scale: number): void => {
    const left = Math.round(section.minXMeters * scale);
    const top = Math.round(section.minYMeters * scale);
    const width = Math.round((section.maxXMeters - section.minXMeters) * scale);
    const height = Math.round((section.maxYMeters - section.minYMeters) * scale);
    const horizontal = width > height;
    const length = Math.max(width, height);
    const depth = Math.min(width, height);
    const timber = (
        offset: number,
        inset: number,
        span: number,
        thickness: number,
        color: number,
    ) => {
        drawing.fillStyle(color);
        if (horizontal) drawing.fillRect(left + offset, top + inset, span, thickness);
        else drawing.fillRect(left + inset, top + offset, thickness, span);
    };

    drawing.fillStyle(0x17130f, 0.6).fillRect(left, top + 4, width + 2, height);
    timber(0, -1, length, depth + 2, 0x281b15);
    for (let offset = 0; offset < length; offset += 8) {
        const face = offset % 16 === 0 ? 0xb77b46 : 0x956039;
        timber(offset, 0, 7, depth - 1, face);
        timber(offset, 0, 7, 2, 0xe7b874);
        timber(offset + 2, 3, 2, 2, 0x4a3728);
    }

    for (const end of [0, length - 5]) {
        timber(end, -2, 5, depth + 4, 0x34261c);
        timber(end + 1, -1, 3, depth + 1, 0x865638);
        timber(end + 1, -1, 3, 2, 0xffce88);
    }
};

const drawGate = (
    drawing: GameObjects.Graphics,
    { position }: BaseSite,
    scale: number,
    isOpen: boolean,
): void => {
    const x = position.xMeters * scale;
    const y = position.yMeters * scale;
    const width = isOpen ? 7 : scale;

    for (const side of [-1, 1]) {
        const hinge = x + side * scale;
        const left = side < 0 ? hinge : hinge - width;
        drawing
            .fillStyle(0x17130f, 0.6)
            .fillRect(left, y - 2, width, 11)
            .fillStyle(0x281b15)
            .fillRect(left, y - 6, width, 12)
            .fillStyle(0x995831)
            .fillRect(left + 1, y - 5, width - 2, 9)
            .fillStyle(0xe4ae6d)
            .fillRect(left + 1, y - 5, width - 2, 2)
            .fillStyle(0x3c5453)
            .fillRect(hinge - 3, y - 8, 6, 16)
            .fillStyle(0x9fd2c2)
            .fillRect(hinge - 2, y - 7, 4, 4);
        if (!isOpen) {
            drawing
                .lineStyle(3, 0x4d3021)
                .lineBetween(hinge - side * 4, y + 3, x + side * 2, y - 4);
        }
    }

    if (!isOpen) {
        drawing
            .fillStyle(0x243333)
            .fillRect(x - 6, y - 3, 12, 7)
            .fillStyle(0xc3e6cf)
            .fillRect(x - 5, y - 2, 10, 3)
            .fillStyle(0xd89635)
            .fillRect(x - 2, y, 4, 5);
    }
};

const drawCracks = (
    drawing: GameObjects.Graphics,
    section: Section,
    scale: number,
    health: number,
): void => {
    const x = section.position.xMeters * scale;
    const y = section.position.yMeters * scale;
    const vertical = section.side === 'west' || section.side === 'east';
    const damage = fenceSettings.maxHealth - health;
    for (let hit = 0; hit < damage; hit++) {
        const offset = (hit % 2 === 0 ? -1 : 1) * (8 + 4 * hit);
        const left = vertical ? x : x + offset;
        const top = vertical ? y + offset : y;
        drawing.lineStyle(3, 0x32170e);
        if (vertical) {
            drawing
                .lineBetween(left - 5, top - 2, left, top + 2)
                .lineBetween(left, top + 2, left + 6, top - 1);
        } else {
            drawing
                .lineBetween(left - 2, top - 5, left + 2, top)
                .lineBetween(left + 2, top, left - 1, top + 6);
        }
        drawing.fillStyle(0xffcc79).fillRect(left, top, 2, 2);
    }
};

type Deck = {
    readonly site: BaseSite;
    readonly roof: 'dry' | 'breached' | undefined;
    readonly sectionIds: readonly string[];
    readonly health: BaseWalls['health'];
    readonly player: WorldPosition;
    readonly isEntranceVisible: boolean;
    readonly isGateOpen: boolean | undefined;
    readonly hint: Section | undefined;
};

/** A cutaway below the characters keeps the floor, loot and combat readable. */
const drawRoof = (drawing: GameObjects.Graphics, { site, roof }: Deck, scale: number): void => {
    const left = site.floor.minXMeters * scale;
    const top = site.floor.minYMeters * scale;
    const width = widthMeters * scale;
    const height = heightMeters * scale;
    const isDry = roof === 'dry';
    const edge = isDry ? 0x9bd5c3 : 0xe59a57;
    const wood = isDry ? 0x35534e : 0x754133;
    const ridge = top + height / 2;
    const boardWidth = width / 8;
    const rowHeight = Math.floor((height / 2 - 6) / 4);
    drawing.fillStyle(0x102529, isDry ? 0.48 : 0.18).fillRect(left, top, width, height);
    for (const side of [-1, 1]) {
        for (let row = 0; row < 4; row++) {
            const y = ridge + side * row * rowHeight;
            const opacity = row >= 2 ? 0.95 : 0.24;
            for (let column = 0; column < 8; column++) {
                const isGap = (column + row * side) % 4 === 1;
                if (!isDry && isGap) continue;

                const x = left + column * boardWidth;
                drawing
                    .fillStyle(0x152628, opacity)
                    .fillRect(x, y, boardWidth, side * rowHeight)
                    .fillStyle(wood, opacity)
                    .fillRect(x, y, boardWidth - 1, side * (rowHeight - 2))
                    .fillStyle(edge, 0.35 * opacity)
                    .fillRect(x + 2, y + side * 3, column % 2 === 0 ? 6 : 11, 1)
                    .fillStyle(edge, opacity)
                    .fillRect(x, y + side * (rowHeight - 2), boardWidth - 1, 1);
            }
        }
    }

    drawing
        .fillStyle(wood, 0.7)
        .fillRect(left, ridge - 2, width, 5)
        .fillStyle(edge, 0.7)
        .fillRect(left, ridge - 2, width, 1);
};

const drawDeck = (drawing: GameObjects.Graphics, deck: Deck, scale: number): void => {
    const { site, sectionIds, isGateOpen, health } = deck;
    const left = site.floor.minXMeters * scale;
    const top = site.floor.minYMeters * scale;
    const width = widthMeters * scale;
    const height = heightMeters * scale;
    const rowHeight = scale / 2;
    drawing
        .clear()
        .fillStyle(0x302119)
        .fillRect(left, top, width, height + 4);
    for (let row = 0; row < height / rowHeight; row++) {
        const y = top + row * rowHeight;
        const joint = left + scale * (row % 2 === 0 ? 2 : 4);
        const wood = row % 3 === 0 ? 0x895a3c : 0x976847;
        drawing
            .fillStyle(wood)
            .fillRect(left, y, width, rowHeight - 1)
            .fillStyle(0xc39667)
            .fillRect(left, y, width, 2)
            .fillStyle(0x5c3c2b)
            .fillRect(joint, y, 2, rowHeight - 1)
            .fillRect(joint - 30, y + 5, 20, 1)
            .fillRect(joint + 12, y + 8, 24, 1);
        for (const x of [left + 9, joint - 5, joint + 5, left + width - 11]) {
            drawing.fillStyle(0x372b25).fillRect(x, y + 5, 2, 2);
        }
    }

    if (deck.roof !== undefined) drawRoof(drawing, deck, scale);

    for (const section of site.sections) {
        if (section.isEntrance && isGateOpen === false) continue;
        if (!sectionIds.includes(section.id)) drawSlot(drawing, { section, state: 'built' }, scale);
    }

    for (const section of site.sections) {
        if (!section.isEntrance && sectionIds.includes(section.id))
            drawWall(drawing, section, scale);
    }

    if (isGateOpen !== undefined) drawGate(drawing, site, scale, isGateOpen);
    for (const section of site.sections) {
        if (section.isEntrance && isGateOpen === true) continue;

        const hp = health?.[section.isEntrance ? 'gate' : section.id];
        if (hp !== undefined && hp < fenceSettings.maxHealth)
            drawCracks(drawing, section, scale, hp);
    }
};

export const createBaseSiteMarker = (
    scene: Scene,
    scale: number,
): {
    hide: () => void;
    showStake: (site: BaseSite, player: WorldPosition, isTaken: boolean) => void;
    showDeck: (deck: Deck) => void;
    showPlan: (site: BaseSite, slots: readonly Slot[]) => string;
} => {
    const drawing = scene.add.graphics().setPosition(480, 270).setVisible(false);
    const stake = scene.add
        .graphics()
        .fillStyle(0x17221c)
        .fillEllipse(0, 7, 42, 10)
        .fillStyle(0x714527)
        .fillRect(-3, -15, 6, 24)
        .fillStyle(0xc48b53)
        .fillRect(-3, -15, 2, 24)
        .fillStyle(0x261d16)
        .fillRect(-18, -23, 36, 23)
        .fillStyle(0x996238)
        .fillRect(-16, -21, 32, 19)
        .fillStyle(0xffdf98)
        .fillTriangle(-11, -12, 0, -20, 11, -12)
        .fillRect(-7, -12, 14, 8)
        .fillStyle(0x503824)
        .fillRect(-2, -10, 4, 6)
        .setVisible(false);
    const label = scene.add
        .text(0, 0, '', {
            fontFamily: 'monospace',
            fontSize: '13px',
            color: '#ffe2ac',
            backgroundColor: '#19241d',
        })
        .setOrigin(0.5)
        .setVisible(false);
    let signature = '';
    let summary = '';

    return {
        hide: () => {
            stake.setVisible(false);
            label.setVisible(false);
            drawing.setVisible(false);
        },
        showStake: (site, player, isTaken) => {
            const x = 480 + site.position.xMeters * scale;
            const y = 270 + site.position.yMeters * scale;
            const hint = isTaken ? 'Основание уже уложено · E' : 'E · Осмотреть площадку';
            const title = isWithinPickupRange(player, site.position) ? hint : 'Участок под дом';
            const offset = player.yMeters <= site.position.yMeters ? 28 : -37;
            drawing.setVisible(false);
            stake.setVisible(true).setPosition(x, y);
            label
                .setVisible(true)
                .setText(title)
                .setPosition(x, y + offset);
        },
        showDeck: deck => {
            const { site, player, hint, isEntranceVisible, sectionIds } = deck;
            stake.setVisible(false);
            drawing.setVisible(true);
            const dx = (player.xMeters - site.position.xMeters) * scale;
            const dy = (player.yMeters - site.position.yMeters) * scale;
            const isInFront = Math.abs(dx) < 38 && Math.abs(dy - 45) < 44;
            const labelX = site.position.xMeters * scale + (isInFront ? 56 : 0);
            if (hint !== undefined) {
                // Keep the entrance, the player's name and the weapon clear at contact.
                const gateOffset = dx < 0 ? 78 : -78;
                const offsetX = hint.isEntrance ? gateOffset : 0;
                const offsetY =
                    hint.isEntrance || player.yMeters < hint.position.yMeters ? 24 : -26;
                const entranceHint = deck.isGateOpen === undefined ? 'Вход и настил' : 'Калитка';

                label
                    .setVisible(true)
                    .setText(hint.isEntrance ? `E · ${entranceHint}` : 'E · Стена')
                    .setPosition(
                        480 + hint.position.xMeters * scale + offsetX,
                        270 + hint.position.yMeters * scale + offsetY,
                    );
            } else {
                label
                    .setVisible(isEntranceVisible)
                    .setText('Вход')
                    .setPosition(480 + labelX, 270 + site.position.yMeters * scale + 45);
            }

            const next = [
                site.id,
                deck.roof,
                deck.isGateOpen,
                ...sectionIds,
                deck.health?.['gate'],
                ...sectionIds.map(id => deck.health?.[id]),
            ].join(',');
            if (signature === next) return;

            signature = next;
            drawDeck(drawing, deck, scale);
        },
        showPlan: (site, slots) => {
            stake.setVisible(false);
            drawing.setVisible(true);
            label
                .setVisible(true)
                .setText('Вход')
                .setPosition(
                    480 + site.position.xMeters * scale,
                    270 + site.position.yMeters * scale + 60,
                );
            const next = site.id + slots.map(slot => slot.state).join(',');
            if (next !== signature) {
                signature = next;
                summary = describeSlots(slots);
                const left = site.floor.minXMeters * scale;
                const top = site.floor.minYMeters * scale;
                const width = widthMeters * scale;
                const height = heightMeters * scale;
                drawing
                    .clear()
                    .fillStyle(0x307363, 0.52)
                    .fillRect(left, top, width, height)
                    .lineStyle(1, 0xb9f9da, 0.55)
                    .strokeRect(left, top, width, height);
                for (let y = top + scale / 2; y < top + height; y += scale / 2) {
                    drawing.lineBetween(left, y, left + width, y);
                }

                for (const slot of slots) drawSlot(drawing, slot, scale);
            }

            return summary;
        },
    };
};
