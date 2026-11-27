import { NEUTRAL, NEUTRAL_COLOR } from "./types/world.ts";
import type { GameState } from "./types/state.ts";

/**
 * Read-only relation queries shared by diplomacy, movement and rendering.
 * Keeping them out of `alliance.ts` avoids import cycles: these helpers only
 * inspect `state.alliances`.
 */

function living(state: GameState, nation: number): boolean {
    return Number.isInteger(nation) && nation >= 0 && state.nations[nation]?.alive === true;
}

export function inSameAlliance(state: GameState, a: number, b: number): boolean {
    if (a === b || !living(state, a) || !living(state, b)) return false;
    return state.alliances.some((alliance) => alliance.members.includes(a) && alliance.members.includes(b));
}

/** Allies may pass through each other's territory; neutrals may not. */
export function hasMilitaryAccess(state: GameState, nationId: number, territoryOwner: number): boolean {
    if (nationId === territoryOwner) return true;
    if (territoryOwner === NEUTRAL || !living(state, nationId) || !living(state, territoryOwner)) return false;
    return inSameAlliance(state, nationId, territoryOwner);
}

/** Relations that forbid a declaration of war (self and alliance). */
export function isProtectedRelation(state: GameState, a: number, b: number): boolean {
    if (a === b) return true;
    return inSameAlliance(state, a, b);
}

export function nationDisplayColor(state: GameState, nationId: number): string {
    if (nationId === NEUTRAL) return NEUTRAL_COLOR;
    return state.nations[nationId]?.color ?? NEUTRAL_COLOR;
}
