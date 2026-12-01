/** State-bound garrison units: independent one-regiment units, never trainable. */

import { t } from "../i18n/index.ts";
import { MAX_HP, UnitKind } from "./types/unit.ts";
import { ORG_MAX } from "./types/organization.ts";
import type { Army } from "./types/organization.ts";
import type { StateRegion } from "./types/entities.ts";
import type { GameState } from "./types/state.ts";

/** Daily share of a state's garrison restored, improved by forts. */
export const GARRISON_RECOVERY_RATE = 0.04;
export const GARRISON_RECOVERY_PER_FORT = 0.01;
/** One defence unit per three passable provinces, capped so assaults stay viable. */
export const GARRISON_PROVINCES_PER_UNIT = 3;
export const GARRISON_UNIT_CAP = 3;

function stateOwnerOf(state: GameState, region: StateRegion): number {
    return state.provinces[region.center]?.owner ?? -1;
}

function fortLevel(region: StateRegion): number {
    return region.buildings.filter((building) => building === "fort").length;
}

/** Number of independent garrison units a state can field. */
export function garrisonUnitCount(state: GameState, region: StateRegion): number {
    const provinces = region.provinces.filter((site) => state.terrain.passable[site]).length;
    return Math.max(1, Math.min(GARRISON_UNIT_CAP, Math.floor(provinces / GARRISON_PROVINCES_PER_UNIT)));
}

/** Total HP of all garrison units, used for reports and capture checks. */
export function garrisonCapacity(state: GameState, region: StateRegion): number {
    return garrisonUnitCount(state, region) * MAX_HP;
}

export function garrisonArmiesOf(state: GameState, stateId: number): Army[] {
    return [...state.armies.values()]
        .filter((army) => army.boundState === stateId)
        .sort((a, b) => a.id - b.id);
}

export function garrisonHp(state: GameState, stateId: number): number {
    return garrisonArmiesOf(state, stateId)
        .reduce((sum, army) => sum + army.regiments.reduce((total, regiment) => total + Math.max(0, regiment.hp), 0), 0);
}

export function garrisonRecoveryRate(region: StateRegion): number {
    return GARRISON_RECOVERY_RATE + GARRISON_RECOVERY_PER_FORT * fortLevel(region);
}

function garrisonName(region: StateRegion, index: number): string {
    return t("game.armies.name.garrisonUnit", { state: region.name, index });
}

/** Find or create the state's bound garrison units; dead units stay for recovery. */
export function ensureGarrisonArmies(
    state: GameState, region: StateRegion, nation = stateOwnerOf(state, region), fill = false,
): Army[] {
    const count = garrisonUnitCount(state, region);
    const armies = garrisonArmiesOf(state, region.id);
    while (armies.length < count) {
        const index = armies.length + 1;
        const army: Army = {
            id: state.nextArmyId++,
            nation,
            name: garrisonName(region, index),
            stateId: region.id,
            regiments: [{ id: state.nextRegimentId++, kind: UnitKind.GARRISON, hp: fill ? MAX_HP : 0 }],
            org: ORG_MAX,
            boundState: region.id,
        };
        state.armies.set(army.id, army);
        armies.push(army);
    }
    for (const extra of armies.splice(count)) state.armies.delete(extra.id);
    for (let index = 0; index < armies.length; index++) {
        const army = armies[index];
        army.nation = nation;
        army.stateId = region.id;
        army.name = garrisonName(region, index + 1);
        if (army.regiments.length === 0 || army.regiments[0].kind !== UnitKind.GARRISON) {
            army.regiments = [{ id: state.nextRegimentId++, kind: UnitKind.GARRISON, hp: 0 }];
        } else if (army.regiments.length > 1) {
            army.regiments.length = 1;
        }
    }
    return armies;
}

/** Rebuild the cached numbers from the garrison units after any HP change. */
export function refreshGarrisonCapacity(state: GameState, region: StateRegion): void {
    const armies = ensureGarrisonArmies(state, region);
    const cap = garrisonCapacity(state, region);
    for (const army of armies) {
        for (const regiment of army.regiments) regiment.hp = Math.max(0, Math.min(MAX_HP, regiment.hp));
    }
    region.garrisonMax = cap;
    region.garrison = armies.reduce((sum, army) =>
        sum + army.regiments.reduce((total, regiment) => total + regiment.hp, 0), 0);
}

/** Full starting garrisons for a freshly generated state. */
export function initializeGarrison(state: GameState, region: StateRegion): void {
    ensureGarrisonArmies(state, region, stateOwnerOf(state, region), true);
    refreshGarrisonCapacity(state, region);
}

function addGarrisonHp(state: GameState, region: StateRegion, amount: number, nation?: number): void {
    if (amount <= 0) return;
    const armies = ensureGarrisonArmies(state, region, nation ?? stateOwnerOf(state, region));
    let remaining = Math.round(amount);
    for (const army of armies) {
        for (const regiment of army.regiments) {
            if (remaining <= 0) break;
            const restored = Math.min(MAX_HP - regiment.hp, remaining);
            if (restored <= 0) continue;
            regiment.hp += restored;
            remaining -= restored;
        }
    }
}

/** Daily recovery; a besieged state is skipped by the caller. */
export function recoverGarrison(state: GameState, region: StateRegion): void {
    if (region.garrisonMax <= 0) return;
    addGarrisonHp(state, region, Math.ceil(region.garrisonMax * garrisonRecoveryRate(region)));
    refreshGarrisonCapacity(state, region);
}

/** Immediate garrison top-up used by AI reaction to a territorial claim. */
export function boostGarrison(state: GameState, region: StateRegion, share: number): boolean {
    refreshGarrisonCapacity(state, region);
    if (region.garrisonMax <= 0 || region.garrison >= region.garrisonMax) return false;
    addGarrisonHp(state, region, Math.ceil(region.garrisonMax * share));
    refreshGarrisonCapacity(state, region);
    return true;
}

/** Captured states lose the old garrison units' HP; the victor's levy recovers from zero. */
export function resetGarrison(state: GameState, region: StateRegion, nation: number): void {
    const armies = ensureGarrisonArmies(state, region, nation);
    for (const army of armies) {
        for (const regiment of army.regiments) regiment.hp = 0;
    }
    refreshGarrisonCapacity(state, region);
}
