import { protocolVersion } from './movement.ts';

export type RestCommand = {
    readonly protocolVersion: typeof protocolVersion;
} & (
    | {
          readonly type:
              | 'rest-at-bench'
              | 'cancel-rest'
              | 'cancel-treatment'
              | 'cancel-repair'
              | 'cancel-chopping'
              | 'cancel-cooking';
      }
    | { readonly type: 'sleep'; readonly sequence: number }
);

export type RestCancellation = 'movement' | 'damage' | 'control' | 'breach' | 'combat';

export type RestState = { readonly sleep?: true } & (
    | { readonly state: 'idle' | 'completed' }
    | {
          readonly state: 'resting';
          readonly elapsedWorldMs: number;
          readonly durationWorldMs: number;
      }
    | { readonly state: 'cancelled'; readonly reason: RestCancellation }
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const isRestCommand = (value: unknown): value is RestCommand =>
    isRecord(value) &&
    value['protocolVersion'] === protocolVersion &&
    (value['type'] === 'rest-at-bench' ||
        value['type'] === 'cancel-rest' ||
        value['type'] === 'cancel-treatment' ||
        value['type'] === 'cancel-cooking' ||
        value['type'] === 'cancel-chopping' ||
        value['type'] === 'cancel-repair' ||
        (value['type'] === 'sleep' &&
            typeof value['sequence'] === 'number' &&
            Number.isSafeInteger(value['sequence']) &&
            value['sequence'] > 0));

export const isRestState = (value: unknown): value is RestState => {
    if (!isRecord(value)) return false;
    if ('sleep' in value && value['sleep'] !== true) return false;
    const state = value['state'];
    if (state === 'idle' || state === 'completed') return true;
    if (state === 'cancelled') {
        const reason = value['reason'];
        return (
            reason === 'movement' ||
            reason === 'damage' ||
            reason === 'control' ||
            reason === 'breach' ||
            reason === 'combat'
        );
    }
    if (state !== 'resting') return false;

    const elapsed = value['elapsedWorldMs'];
    const duration = value['durationWorldMs'];
    const isElapsed = typeof elapsed === 'number' && Number.isSafeInteger(elapsed) && elapsed >= 0;
    const isDuration =
        typeof duration === 'number' && Number.isSafeInteger(duration) && duration > 0;
    return isElapsed && isDuration && elapsed < duration;
};
