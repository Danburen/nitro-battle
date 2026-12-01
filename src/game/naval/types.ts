/** Sea-route model: derived from the map graph, never written to a save. */

/**
 * Longest ocean crossing (counted in ocean cells) that becomes a normal sea
 * lane. Remote islands get one guaranteed shortest crossing on top of this.
 */
export const MAX_SEA_LANE_RANGE = 4;

/** One directed crossing from a state to a neighbouring coastal state. */
export interface SeaLane {
    readonly target: number;
    /** Target-side provinces that can be landed on; ascending. */
    readonly landingCells: readonly number[];
    /** Ocean cells between the two coasts. */
    readonly distance: number;
}

/** All crossings for one world, indexed by origin state. */
export interface SeaNetwork {
    /** Directed lanes per state, sorted by target state id. */
    readonly lanes: readonly (readonly SeaLane[])[];
    /** Land-only component index per state. */
    readonly landComponent: readonly number[];
    /** Largest land component; -1 when the map has no land. */
    readonly mainland: number;
}
