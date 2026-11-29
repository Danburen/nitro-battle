import { isAtWar } from "./diplomacy.ts";
import { infrastructureLevel, infrastructureMoveMultiplier } from "./economy.ts";
import { NEUTRAL } from "./types/world.ts";
import type { Army } from "./types/organization.ts";
import type { GameState } from "./types/state.ts";

export function armyAt(state: GameState, site: number): Army | null {
    const id = state.armyAt[site];
    return id === null ? null : state.armies.get(id) ?? null;
}

export function regimentHp(army: Army): number {
    let total = 0;
    for (const regiment of army.regiments) total += Math.max(0, regiment.hp);
    return total;
}

export function orgFactor(org: number): number {
    return 0.4 + 0.6 * Math.max(0, Math.min(1, org / 100));
}

/** Cost to enter a province: terrain difficulty scaled by snow slowdown. */
export function entryCost(state: GameState, site: number): number {
    const weather = state.terrain.getWeatherDebuff(site);
    return state.terrain.terrainCost[site] / weather.moveSpeed * infrastructureMoveMultiplier(infrastructureLevel(state, site));
}

export function isHostileProvince(state: GameState, nationId: number, site: number): boolean {
    const owner = state.provinces[site].owner;
    if (owner === nationId || owner === NEUTRAL) return false;
    return isAtWar(state, nationId, owner);
}

export function nationArmyCount(state: GameState, nationId: number): number {
    let count = 0;
    for (const army of state.armies.values()) {
        if (army.nation === nationId) count++;
    }
    return count;
}

export function nationProvinceCount(state: GameState, nationId: number): number {
    let count = 0;
    for (const province of state.provinces) {
        if (province.owner === nationId) count++;
    }
    return count;
}

