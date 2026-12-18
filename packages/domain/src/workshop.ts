export type WorkshopState = {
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
        !('doorOpen' in value) ||
        !('doorRevision' in value) ||
        !('windowOpen' in value) ||
        !('windowRevision' in value)
    )
        return false;

    const { doorRevision, doorOpen } = value;
    const validRevision =
        typeof doorRevision === 'number' && Number.isSafeInteger(doorRevision) && doorRevision >= 0;

    const { windowOpen, windowRevision } = value;
    const validWindow =
        typeof windowRevision === 'number' &&
        Number.isSafeInteger(windowRevision) &&
        windowRevision >= 0 &&
        typeof windowOpen === 'boolean';

    return validRevision && typeof doorOpen === 'boolean' && validWindow;
};
