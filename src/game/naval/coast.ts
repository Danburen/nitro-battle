/** Coastal provinces and ocean connectivity, computed once per world. */

import { Biome } from "../terrain/biome.ts";
import type { BiomeMap } from "../terrain/biome.ts";
import type { Province, StateRegion } from "../types/entities.ts";
import type { VoronoiGraph } from "../terrain/voronoi/index.ts";

/** A state's coastal provinces touching one connected ocean body. */
export interface CoastLine {
    readonly region: number;
    readonly cells: readonly number[];
}

export interface CoastData {
    /** 1 for ocean cells, 0 for land. Lakes are not sea lanes. */
    readonly ocean: Uint8Array;
    /** Connected ocean body per cell; -1 for land. */
    readonly regionOf: Int32Array;
    /** Per state: coastal provinces grouped by ocean body. */
    readonly byState: readonly (readonly CoastLine[])[];
}

/**
 * Mark every province that touches an ocean cell, then group those provinces
 * by the ocean body they face. Ocean flood fill only walks ocean cells, so a
 * lane can never cut through land or jump between disconnected seas.
 */
export function buildCoast(
    graph: VoronoiGraph,
    terrain: BiomeMap,
    provinces: readonly Province[],
    states: readonly StateRegion[],
): CoastData {
    const count = graph.sites.length;
    const ocean = new Uint8Array(count);
    for (let site = 0; site < count; site++) {
        if (terrain.biomeAt(site) === Biome.OCEAN) ocean[site] = 1;
    }

    const regionOf = new Int32Array(count).fill(-1);
    let regions = 0;
    const queue: number[] = [];
    for (let start = 0; start < count; start++) {
        if (!ocean[start] || regionOf[start] >= 0) continue;
        regionOf[start] = regions;
        queue.length = 0;
        queue.push(start);
        for (let head = 0; head < queue.length; head++) {
            const site = queue[head];
            for (const edge of graph.adjacency[site]) {
                const next = edge.site;
                if (!ocean[next] || regionOf[next] >= 0) continue;
                regionOf[next] = regions;
                queue.push(next);
            }
        }
        regions++;
    }

    const perState: Map<number, number[]>[] = states.map(() => new Map());
    for (let site = 0; site < count; site++) {
        if (ocean[site]) continue;
        const stateId = provinces[site].stateId;
        if (stateId < 0) continue;
        const seen = new Set<number>();
        for (const edge of graph.adjacency[site]) {
            const next = edge.site;
            if (!ocean[next]) continue;
            const region = regionOf[next];
            if (region < 0 || seen.has(region)) continue;
            seen.add(region);
            let cells = perState[stateId].get(region);
            if (!cells) {
                cells = [];
                perState[stateId].set(region, cells);
            }
            cells.push(site);
        }
    }

    const byState = perState.map((groups) => [...groups.entries()]
        .map(([region, cells]): CoastLine => ({ region, cells: cells.sort((a, b) => a - b) }))
        .sort((a, b) => a.region - b.region));

    return { ocean, regionOf, byState };
}
