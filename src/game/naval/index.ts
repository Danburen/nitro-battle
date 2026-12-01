/**
 * Derived sea-route network. It is a pure function of the saved graph, terrain
 * and state membership, so it is cached per graph instead of being serialized.
 */

import type { BiomeMap } from "../terrain/biome.ts";
import type { VoronoiGraph } from "../terrain/voronoi/index.ts";
import type { Province, StateRegion } from "../types/entities.ts";
import { buildCoast } from "./coast.ts";
import { landComponents, stateLandAdjacency } from "./land.ts";
import { buildSeaLanes } from "./lanes.ts";
import { MAX_SEA_LANE_RANGE } from "./types.ts";
import type { SeaLane, SeaNetwork } from "./types.ts";

/** The subset of a game state the sea network depends on. */
export interface SeaWorld {
    readonly graph: VoronoiGraph;
    readonly terrain: BiomeMap;
    readonly provinces: readonly Province[];
    readonly states: readonly StateRegion[];
}

const cache = new WeakMap<VoronoiGraph, SeaNetwork>();

export function seaNetwork(state: SeaWorld): SeaNetwork {
    const cached = cache.get(state.graph);
    if (cached) return cached;

    const landAdjacency = stateLandAdjacency(state.graph, state.provinces, state.states);
    const land = landComponents(state.states, landAdjacency);
    const coast = buildCoast(state.graph, state.terrain, state.provinces, state.states);
    const lanes = buildSeaLanes(state.graph, state.provinces, state.states, coast, land, MAX_SEA_LANE_RANGE);
    const network: SeaNetwork = { lanes, landComponent: land.component, mainland: land.mainland };

    cache.set(state.graph, network);
    return network;
}

/** Directed lane from one state to another, or null when they are not connected by sea. */
export function seaLaneBetween(state: SeaWorld, from: number, to: number): SeaLane | null {
    if (from < 0 || to < 0 || from === to) return null;
    const lanes = seaNetwork(state).lanes[from];
    if (!lanes) return null;
    for (const lane of lanes) {
        if (lane.target === to) return lane;
    }
    return null;
}

export { MAX_SEA_LANE_RANGE } from "./types.ts";
export type { SeaLane, SeaNetwork } from "./types.ts";
