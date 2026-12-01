import { isAtWar } from "./diplomacy.ts";
import { applyModifiers } from "./modifiers/index.ts";
import type { ModifierContext } from "./modifiers/index.ts";
import { seaLaneBetween } from "./naval/index.ts";
import { NEUTRAL } from "./types/world.ts";
import type { StateBattle } from "./types/battle.ts";
import type { Army } from "./types/organization.ts";
import type { GameState } from "./types/state.ts";

export function regimentHp(army: Army): number {
    let total = 0;
    for (const regiment of army.regiments) total += Math.max(0, regiment.hp);
    return total;
}

export function orgFactor(org: number): number {
    return 0.4 + 0.6 * Math.max(0, Math.min(1, org / 100));
}

/**
 * Cost to enter a province: terrain difficulty folded through the registered
 * movement modifiers (weather and infrastructure). Both are terrain properties,
 * so the nation id in the context is irrelevant here.
 */
export function entryCost(state: GameState, site: number): number {
    const ctx: ModifierContext = { state, nationId: 0, provinceSite: site };
    return applyModifiers("movementCost", state.terrain.terrainCost[site], ctx).value;
}

/** The whole state follows its center province's controller. */
export function stateOwner(state: GameState, stateId: number): number {
    const region = state.states[stateId];
    return region ? state.provinces[region.center].owner : NEUTRAL;
}

export function isHostileState(state: GameState, nationId: number, stateId: number): boolean {
    const owner = stateOwner(state, stateId);
    if (owner === nationId || owner === NEUTRAL) return false;
    return isAtWar(state, nationId, owner);
}

/** Two states touch when any of their provinces share a map edge. */
export function statesAdjacent(state: GameState, a: number, b: number): boolean {
    if (a === b || a < 0 || b < 0) return false;
    const left = state.states[a];
    const right = state.states[b];
    if (!left || !right) return false;
    for (const site of left.provinces) {
        for (const edge of state.graph.adjacency[site]) {
            if (state.provinces[edge.site].stateId === b) return true;
        }
    }
    return false;
}

/** Own states that can send armies to a target, by land or across a sea lane. */
export function reachableOwnStates(state: GameState, nationId: number, targetState: number): number[] {
    const result: number[] = [];
    for (const region of state.states) {
        if (region.id === targetState || stateOwner(state, region.id) !== nationId) continue;
        if (statesReachable(state, region.id, targetState)) result.push(region.id);
    }
    return result;
}

/** Land border or a generated sea lane; both allow an assault and a transfer. */
export function statesReachable(state: GameState, a: number, b: number): boolean {
    return statesAdjacent(state, a, b) || seaLaneBetween(state, a, b) !== null;
}

/** True when the pair is connected specifically by a sea lane. */
export function isSeaLane(state: GameState, from: number, to: number): boolean {
    return seaLaneBetween(state, from, to) !== null;
}

/** A pure sea crossing: the states share no land border, so it is a landing. */
export function isLandingRoute(state: GameState, from: number, to: number): boolean {
    return !statesAdjacent(state, from, to) && isSeaLane(state, from, to);
}

/** A battle is a landing when at least one committed origin crossed water. */
export function stateBattleIsLanding(
    state: GameState,
    battle: Pick<StateBattle, "stateId" | "originStates">,
): boolean {
    return battle.originStates.some((origin) => origin >= 0 && isLandingRoute(state, origin, battle.stateId));
}

export function nationArmyCount(state: GameState, nationId: number): number {
    let count = 0;
    for (const army of state.armies.values()) {
        if (army.nation === nationId && army.boundState === undefined) count++;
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
