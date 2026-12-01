/** Land-only state graph helpers shared by generation and the runtime navy map. */

import type { Province, StateRegion } from "../types/entities.ts";
import type { VoronoiGraph } from "../terrain/voronoi/index.ts";

/**
 * Two states are neighbours when any of their provinces share a Voronoi edge.
 * Water provinces carry stateId -1, so this is exactly the land adjacency.
 */
export function stateLandAdjacency(
    graph: VoronoiGraph,
    provinces: readonly Province[],
    states: readonly StateRegion[],
): number[][] {
    return states.map((region) => {
        const neighbours = new Set<number>();
        for (const site of region.provinces) {
            for (const edge of graph.adjacency[site]) {
                const neighbour = provinces[edge.site].stateId;
                if (neighbour >= 0 && neighbour !== region.id) neighbours.add(neighbour);
            }
        }
        return [...neighbours].sort((a, b) => a - b);
    });
}

export interface LandComponents {
    readonly component: readonly number[];
    /** Province count per component. */
    readonly sizes: readonly number[];
    /** Largest component; -1 when there is no land. */
    readonly mainland: number;
}

/** Connected components of the land-only state graph. */
export function landComponents(
    states: readonly StateRegion[],
    adjacency: readonly (readonly number[])[],
): LandComponents {
    const component = new Array<number>(states.length).fill(-1);
    const sizes: number[] = [];
    let next = 0;

    for (let start = 0; start < states.length; start++) {
        if (component[start] >= 0) continue;
        component[start] = next;
        const queue = [start];
        let provinces = 0;

        for (let head = 0; head < queue.length; head++) {
            const id = queue[head];
            provinces += states[id]?.provinces.length ?? 0;
            for (const neighbour of adjacency[id] ?? []) {
                if (component[neighbour] >= 0) continue;
                component[neighbour] = next;
                queue.push(neighbour);
            }
        }

        sizes.push(provinces);
        next++;
    }

    let mainland = -1;
    for (let id = 0; id < sizes.length; id++) {
        if (mainland < 0 || sizes[id] > sizes[mainland]) mainland = id;
    }
    return { component, sizes, mainland };
}
