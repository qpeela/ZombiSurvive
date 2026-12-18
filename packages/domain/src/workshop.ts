export type WorkshopState = {
    readonly doorOpen: boolean;
    readonly doorRevision: number;
};

export type WorkshopAction = {
    readonly action: 'open-door' | 'close-door';
    readonly revision: number;
};

export const isWorkshopState = (value: unknown): value is WorkshopState => {
    if (
        typeof value !== 'object' ||
        value === null ||
        !('doorOpen' in value) ||
        !('doorRevision' in value)
    )
        return false;

    const { doorRevision, doorOpen } = value;
    const validRevision =
        typeof doorRevision === 'number' && Number.isSafeInteger(doorRevision) && doorRevision >= 0;

    return validRevision && typeof doorOpen === 'boolean';
};
