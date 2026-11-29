import { NEUTRAL, NEUTRAL_COLOR } from "./types/world.ts";
import type { GameState } from "./types/state.ts";

/**
 * Read-only relation queries shared by diplomacy, movement and rendering.
 * Defense pacts are strictly defensive: they protect signatories from each
 * other and pull a partner in only when its signatory is attacked.
 */

function living(state: GameState, nation: number): boolean {
    return Number.isInteger(nation) && nation >= 0 && state.nations[nation]?.alive === true;
}

export function hasDefensePact(state: GameState, a: number, b: number): boolean {
    if (a === b || !living(state, a) || !living(state, b)) return false;
    return state.defensePacts.some((pact) =>
        (pact.a === a && pact.b === b) || (pact.a === b && pact.b === a));
}

/** Pacts do not grant military access; territory remains closed unless owned. */
export function hasMilitaryAccess(_state: GameState, nationId: number, territoryOwner: number): boolean {
    return nationId === territoryOwner;
}

/** Relations that forbid a declaration of war: self and an active defense pact. */
export function isProtectedRelation(state: GameState, a: number, b: number): boolean {
    return a === b || hasDefensePact(state, a, b);
}

export function nationDisplayColor(state: GameState, nationId: number): string {
    if (nationId === NEUTRAL) return NEUTRAL_COLOR;
    return state.nations[nationId]?.color ?? NEUTRAL_COLOR;
}
