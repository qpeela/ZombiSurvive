import { combatSettings, meleeWeapons } from '@zombi-survive/content';
import { type BleedingState, validWounds } from '@zombi-survive/domain';

export type SavedCombat = BleedingState & {
    readonly health: number;
    readonly lifeRevision?: number;
    readonly cooldownTicks: number;
    readonly logoutVulnerabilityTicks?: number;
};

const maxCooldownTicks = Math.max(
    ...Object.values(meleeWeapons).map(weapon => weapon.cooldownTicks),
);

export const readSavedCombat = (value: unknown, isLegacy = false): SavedCombat => {
    if (typeof value !== 'string') throw new Error('Solo save contains invalid combat state.');

    const state: unknown = JSON.parse(value);
    if (typeof state !== 'object' || state === null)
        throw new Error('Solo save contains invalid combat state.');

    const health = 'health' in state ? state.health : undefined;
    const savedBleedingTicks = 'bleedingTicks' in state ? state.bleedingTicks : undefined;
    const bleedingTicks = isLegacy ? 0 : savedBleedingTicks;
    const isBleeding =
        typeof bleedingTicks === 'number' &&
        Number.isInteger(bleedingTicks) &&
        bleedingTicks >= 0 &&
        bleedingTicks <= combatSettings.bleedingIntervalTicks;
    const cooldownTicks = 'cooldownTicks' in state ? state.cooldownTicks : undefined;
    const savedLogoutTicks =
        'logoutVulnerabilityTicks' in state ? state.logoutVulnerabilityTicks : undefined;
    const isHealth =
        typeof health === 'number' &&
        Number.isInteger(health) &&
        health >= 0 &&
        health <= combatSettings.maxHealth;
    const isCooldown =
        typeof cooldownTicks === 'number' &&
        Number.isInteger(cooldownTicks) &&
        cooldownTicks >= 0 &&
        cooldownTicks <= maxCooldownTicks;

    if (!isHealth || !isCooldown || !isBleeding)
        throw new Error('Solo save contains invalid combat state.');

    if (
        savedLogoutTicks !== undefined &&
        (typeof savedLogoutTicks !== 'number' ||
            !Number.isInteger(savedLogoutTicks) ||
            savedLogoutTicks < 0 ||
            savedLogoutTicks > combatSettings.logoutVulnerabilityTicks ||
            (health === 0 && savedLogoutTicks > 0))
    )
        throw new Error('Solo save contains invalid logout vulnerability.');

    const logoutVulnerabilityTicks =
        typeof savedLogoutTicks === 'number' && savedLogoutTicks > 0
            ? { logoutVulnerabilityTicks: savedLogoutTicks }
            : {};

    const wounds = 'wounds' in state ? state.wounds : undefined;
    if (wounds !== undefined && !validWounds(wounds, bleedingTicks))
        throw new Error('Invalid saved wounds.');

    const infectionMs = 'infectionMs' in state ? state.infectionMs : undefined;
    if (
        infectionMs !== undefined &&
        (typeof infectionMs !== 'number' ||
            !Number.isSafeInteger(infectionMs) ||
            infectionMs < 0 ||
            infectionMs > combatSettings.deliriumWorldMs)
    )
        throw new Error('Invalid infection clock.');

    const firstAidXp = 'firstAidXp' in state ? state.firstAidXp : undefined;
    if (
        firstAidXp !== undefined &&
        (typeof firstAidXp !== 'number' || !Number.isSafeInteger(firstAidXp) || firstAidXp < 0)
    )
        throw new Error('Invalid first aid experience.');

    const maintenanceXp = 'maintenanceXp' in state ? state.maintenanceXp : undefined;
    if (
        maintenanceXp !== undefined &&
        (typeof maintenanceXp !== 'number' ||
            !Number.isSafeInteger(maintenanceXp) ||
            maintenanceXp < 0)
    )
        throw new Error('Invalid maintenance experience.');

    const injuries = {
        ...(maintenanceXp === undefined ? {} : { maintenanceXp }),
        ...(firstAidXp === undefined ? {} : { firstAidXp }),
        ...(wounds === undefined ? {} : { wounds }),
        ...(infectionMs === undefined ? {} : { infectionMs }),
    };
    const lifeRevision = 'lifeRevision' in state ? state.lifeRevision : undefined;
    if (lifeRevision === undefined)
        return { health, cooldownTicks, bleedingTicks, ...logoutVulnerabilityTicks, ...injuries };
    if (typeof lifeRevision !== 'number' || !Number.isSafeInteger(lifeRevision) || lifeRevision < 0)
        throw new Error('Solo save contains invalid life revision.');
    return {
        health,
        cooldownTicks,
        bleedingTicks,
        lifeRevision,
        ...logoutVulnerabilityTicks,
        ...injuries,
    };
};
