export const combatSettings = Object.freeze({
    maxHealth: 100,
    bandageTicks: 30,
    bleedingChance: 0.25,
    // Bites are a subset of bleeding hits.
    biteChance: 0.1,
    infectionChance: 0.5,
    chillsWorldMs: 30 * 60 * 1000,
    feverWorldMs: 2 * 60 * 60 * 1000,
    deliriumWorldMs: 4 * 60 * 60 * 1000,
    bleedingDamage: 1,
    bleedingIntervalTicks: 100,
    zombieHealth: 100,
    zombieDamage: 10,
    attackRangeMeters: 1.1,
    attackIntervalTicks: 20,
    combatDurationTicks: 200,
    logoutVulnerabilityTicks: 200,
});
