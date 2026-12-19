export type WorkshopState = {
    /** Retain the last deadline after the fire goes out to reject stale ignition requests. */
    readonly hearthUntilWorldMs?: number;
    /** One built-in cartridge. Legacy workshops start with it installed. */
    readonly burnerFuel?: 0 | 1;
    /** Missing means the kit is still on the inside of the door. Zero means spent. */
    readonly barricadeHealth?: number;
    readonly doorHealth: number;
    readonly doorOpen: boolean;
    readonly doorRevision: number;
    readonly curtainClosed?: boolean;
    readonly windowOpen: boolean;
    readonly windowRevision: number;
};

export type WorkshopAction = {
    readonly action:
        | 'install-barricade'
        | 'remove-barricade'
        | 'open-door'
        | 'close-door'
        | 'open-curtain'
        | 'close-curtain'
        | 'open-window'
        | 'close-window'
        | 'climb-in'
        | 'climb-out';
    readonly revision: number;
};

export const isWorkshopState = (value: unknown): value is WorkshopState => {
    if (
        typeof value !== 'object' ||
        value === null ||
        !('doorHealth' in value) ||
        !('doorOpen' in value) ||
        !('doorRevision' in value) ||
        !('windowOpen' in value) ||
        !('windowRevision' in value)
    )
        return false;

    const { doorRevision, doorOpen, doorHealth } = value;
    if ('barricadeHealth' in value) {
        const health = value.barricadeHealth;
        if (typeof health !== 'number' || !Number.isSafeInteger(health) || health < 0) return false;
        if (health > 0 && doorOpen !== false) return false;
    }

    const validHealth =
        typeof doorHealth === 'number' &&
        Number.isSafeInteger(doorHealth) &&
        (doorHealth > 0 || (doorHealth === 0 && doorOpen === true));
    const validRevision =
        typeof doorRevision === 'number' && Number.isSafeInteger(doorRevision) && doorRevision >= 0;

    if ('burnerFuel' in value && value.burnerFuel !== 0 && value.burnerFuel !== 1) return false;

    if ('hearthUntilWorldMs' in value) {
        const deadline = value.hearthUntilWorldMs;
        if (typeof deadline !== 'number' || !Number.isSafeInteger(deadline) || deadline < 0)
            return false;
    }

    if ('curtainClosed' in value && typeof value.curtainClosed !== 'boolean') return false;

    const { windowOpen, windowRevision } = value;
    const validWindow =
        typeof windowRevision === 'number' &&
        Number.isSafeInteger(windowRevision) &&
        windowRevision >= 0 &&
        typeof windowOpen === 'boolean';

    return validHealth && validRevision && typeof doorOpen === 'boolean' && validWindow;
};
