export type WorkshopState = {
    readonly doorHealth: number;
    readonly doorOpen: boolean;
    readonly doorRevision: number;
    readonly windowOpen: boolean;
    readonly windowRevision: number;
};

export type WorkshopAction = {
    readonly action:
        'open-door' | 'close-door' | 'open-window' | 'close-window' | 'climb-in' | 'climb-out';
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
    const validHealth =
        typeof doorHealth === 'number' &&
        Number.isSafeInteger(doorHealth) &&
        (doorHealth > 0 || (doorHealth === 0 && doorOpen === true));
    const validRevision =
        typeof doorRevision === 'number' && Number.isSafeInteger(doorRevision) && doorRevision >= 0;

    const { windowOpen, windowRevision } = value;
    const validWindow =
        typeof windowRevision === 'number' &&
        Number.isSafeInteger(windowRevision) &&
        windowRevision >= 0 &&
        typeof windowOpen === 'boolean';

    return validHealth && validRevision && typeof doorOpen === 'boolean' && validWindow;
};
