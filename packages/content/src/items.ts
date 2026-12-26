import type { GroundItem, Item } from '@zombi-survive/domain';

export const pickupSettings = Object.freeze({ rangeMeters: 1.5 });
export const initialGroundItem: GroundItem = Object.freeze({
    itemId: 'starter-bandage',
    kind: 'bandage',
    position: Object.freeze({ xMeters: 2, yMeters: 2 }),
});

export const inventorySettings = Object.freeze({ columns: 4, rows: 3, maxWeightGrams: 2000 });
export const ammoSettings = Object.freeze({ stackQuantity: 8, roundWeightGrams: 12 });

export const itemDefinitions = Object.freeze({
    dryingRack: Object.freeze({ name: 'Решётка для сушки', columns: 2, rows: 2, weightGrams: 400 }),
    gutter: Object.freeze({ name: 'Водосток', columns: 3, rows: 1, weightGrams: 500 }),
    hearthStones: Object.freeze({ name: 'Камни для очага', columns: 1, rows: 1, weightGrams: 300 }),
    firewood: Object.freeze({ name: 'Связка дров', columns: 2, rows: 1, weightGrams: 600 }),
    plank: Object.freeze({ name: 'Доска', columns: 2, rows: 1, weightGrams: 250 }),
    ammo9mm: Object.freeze({ name: 'Патроны 9 мм', columns: 1, rows: 1, weightGrams: 12 }),
    pistol: Object.freeze({ name: 'Пистолет 9 мм', columns: 2, rows: 1, weightGrams: 800 }),
    seeds: Object.freeze({ name: 'Семена томата', columns: 1, rows: 1, weightGrams: 10 }),
    cloth: Object.freeze({ name: 'Ткань', columns: 1, rows: 1, weightGrams: 100 }),
    repairKit: Object.freeze({ name: 'Ремкомплект', columns: 1, rows: 1, weightGrams: 100 }),
    waterTablet: Object.freeze({ name: 'Таблетка для воды', columns: 1, rows: 1, weightGrams: 10 }),
    waterBottle: Object.freeze({ name: 'Бутылка воды', columns: 1, rows: 1, weightGrams: 100 }),
    'dried-tomato': Object.freeze({ name: 'Сушёный томат', columns: 1, rows: 1, weightGrams: 30 }),
    tomato: Object.freeze({ name: 'Томат', columns: 1, rows: 1, weightGrams: 100 }),
    potato: Object.freeze({ name: 'Картофель', columns: 1, rows: 1, weightGrams: 200 }),
    'potato-stew': Object.freeze({
        name: 'Картофельная похлёбка',
        columns: 1,
        rows: 1,
        weightGrams: 280,
    }),
    stew: Object.freeze({ name: 'Яблочная похлёбка', columns: 1, rows: 1, weightGrams: 180 }),
    apple: Object.freeze({ name: 'Яблоко', columns: 1, rows: 1, weightGrams: 100 }),
    ration: Object.freeze({ name: 'Готовый паёк', columns: 1, rows: 1, weightGrams: 80 }),
    bandage: Object.freeze({ name: 'Бинт', columns: 2, rows: 1, weightGrams: 100 }),
    club: Object.freeze({ name: 'Дубинка', columns: 1, rows: 1, weightGrams: 400 }),
    knife: Object.freeze({ name: 'Нож', columns: 1, rows: 1, weightGrams: 100 }),
    crowbar: Object.freeze({ name: 'Лом', columns: 1, rows: 1, weightGrams: 600 }),
    axe: Object.freeze({ name: 'Топор', columns: 1, rows: 1, weightGrams: 800 }),
});

export const itemWeightGrams = (item: Item): number => {
    if (item.kind === 'ammo9mm') return ammoSettings.roundWeightGrams * item.quantity;
    if (item.kind === 'waterBottle' && item.servings === 0) return 20;
    return itemDefinitions[item.kind].weightGrams;
};
export const itemDisplayName = (item: Item): string => {
    const { name } = itemDefinitions[item.kind];
    if (item.kind === 'ammo9mm') return `${name} ×${String(item.quantity)}`;
    if (item.kind === 'waterBottle' && item.servings === 0) return 'Пустая бутылка';
    if (item.kind === 'waterBottle' && item.isRainwater === true) return 'Техническая вода';
    return name;
};
