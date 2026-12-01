/** Build the directed sea lanes from coastal provinces and ocean connectivity. */

import type { Province, StateRegion } from "../types/entities.ts";
import type { VoronoiGraph } from "../terrain/voronoi/index.ts";
import type { CoastData } from "./coast.ts";
import type { LandComponents } from "./land.ts";
import type { SeaLane } from "./types.ts";

interface LaneHit {
    readonly distance: number;
    readonly cells: Set<number>;
}

function recordHit(hits: Map<number, LaneHit>, target: number, cell: number, distance: number): void {
    const existing = hits.get(target);
    if (!existing || distance < existing.distance) {
        hits.set(target, { distance, cells: new Set([cell]) });
        return;
    }
    if (distance === existing.distance) existing.cells.add(cell);
}

/**
 * One multi-source ocean BFS from a state's coastline. The search never
 * enters land and never leaves the supplied ocean body, so every result is a
 * genuine sea crossing. `accept` lets the guaranteed pass only look at other
 * land components.
 */
function collectLanes(
    graph: VoronoiGraph,
    provinces: readonly Province[],
    coast: CoastData,
    fromState: number,
    region: number,
    sources: readonly number[],
    maxRange: number,
    accept: (target: number) => boolean,
    hits: Map<number, LaneHit>,
): void {
    const count = graph.sites.length;
    const distance = new Int32Array(count).fill(-1);
    const queue: number[] = [];

    for (const cell of sources) {
        for (const edge of graph.adjacency[cell]) {
            const next = edge.site;
            if (!coast.ocean[next] || coast.regionOf[next] !== region || distance[next] >= 0) continue;
            distance[next] = 1;
            queue.push(next);
        }
    }

    for (let head = 0; head < queue.length; head++) {
        const site = queue[head];
        const steps = distance[site];
        if (steps > maxRange) break;
        for (const edge of graph.adjacency[site]) {
            const next = edge.site;
            if (coast.ocean[next]) {
                if (steps < maxRange && distance[next] < 0) {
                    distance[next] = steps + 1;
                    queue.push(next);
                }
                continue;
            }
            const target = provinces[next].stateId;
            if (target < 0 || target === fromState || !accept(target)) continue;
            recordHit(hits, target, next, steps);
        }
    }
}

function addLane(
    lanes: Map<number, LaneHit>[],
    from: number,
    target: number,
    cells: readonly number[],
    distance: number,
): void {
    if (from === target || from < 0 || target < 0 || from >= lanes.length || target >= lanes.length) return;
    const hits = lanes[from];
    const existing = hits.get(target);
    if (!existing || distance < existing.distance) {
        hits.set(target, { distance, cells: new Set(cells) });
        return;
    }
    if (distance === existing.distance) {
        for (const cell of cells) existing.cells.add(cell);
    }
}

function sortCells(cells: Iterable<number>): number[] {
    return [...cells].sort((a, b) => a - b);
}

/**
 * Normal lanes come from every coastal state. The guarantee then merges any
 * still-disconnected groups through their nearest two-way crossing, so an
 * island can never be stranded. Lanes themselves are always born from coastal
 * cells; BFS is only used to find whether a crossing is needed and where.
 */
export function buildSeaLanes(
    graph: VoronoiGraph,
    provinces: readonly Province[],
    states: readonly StateRegion[],
    coast: CoastData,
    land: LandComponents,
    maxRange: number,
): SeaLane[][] {
    const lanes: Map<number, LaneHit>[] = states.map(() => new Map());

    for (let from = 0; from < states.length; from++) {
        for (const line of coast.byState[from]) {
            collectLanes(graph, provinces, coast, from, line.region, line.cells, maxRange,
                () => true, lanes[from]);
        }
    }

    const componentCount = land.sizes.length;
    const statesByComponent: number[][] = Array.from({ length: componentCount }, () => []);
    for (let id = 0; id < states.length; id++) {
        const component = land.component[id];
        if (component >= 0) statesByComponent[component].push(id);
    }

    /**
     * Components linked by a usable two-way crossing. One-way data would make
     * the guarantee believe a pair is connected when only one side can sail.
     */
    const componentGroups = (): number[][] => {
        const links: Set<number>[] = Array.from({ length: componentCount }, () => new Set<number>());
        for (let from = 0; from < states.length; from++) {
            const left = land.component[from];
            if (left < 0) continue;
            for (const target of lanes[from].keys()) {
                const right = land.component[target];
                if (right < 0 || right === left || !lanes[target].has(from)) continue;
                links[left].add(right);
                links[right].add(left);
            }
        }

        const seen = new Array<boolean>(componentCount).fill(false);
        const groups: number[][] = [];
        for (let start = 0; start < componentCount; start++) {
            if (seen[start]) continue;
            seen[start] = true;
            const group = [start];
            for (let head = 0; head < group.length; head++) {
                for (const next of links[group[head]]) {
                    if (seen[next]) continue;
                    seen[next] = true;
                    group.push(next);
                }
            }
            groups.push(group);
        }
        return groups;
    };

    const closestCrossing = (group: readonly number[]): { from: number; target: number; hit: LaneHit } | null => {
        const members = new Set(group);
        let best: { from: number; target: number; hit: LaneHit } | null = null;
        for (const component of group) {
            for (const from of statesByComponent[component]) {
                for (const line of coast.byState[from]) {
                    const hits = new Map<number, LaneHit>();
                    collectLanes(graph, provinces, coast, from, line.region, line.cells, Infinity,
                        (target) => !members.has(land.component[target]), hits);
                    for (const [target, hit] of hits) {
                        if (!best || hit.distance < best.hit.distance) best = { from, target, hit };
                    }
                }
            }
        }
        return best;
    };

    // Phase 4 in practice: keep merging disconnected groups until Land + Sea
    // forms one reachable graph. The guarantee is deterministic (nearest gap).
    let groups = componentGroups();
    while (groups.length > 1) {
        let best: { from: number; target: number; hit: LaneHit } | null = null;
        for (const group of groups) {
            best = closestCrossing(group);
            if (best) break;
        }
        if (!best) break;

        const sourceComponent = land.component[best.from];
        addLane(lanes, best.from, best.target, sortCells(best.hit.cells), best.hit.distance);

        // Mirror the guaranteed crossing so both sides can use the lane.
        let reverse: { target: number; hit: LaneHit } | null = null;
        for (const line of coast.byState[best.target]) {
            const hits = new Map<number, LaneHit>();
            collectLanes(graph, provinces, coast, best.target, line.region, line.cells, Infinity,
                (target) => land.component[target] === sourceComponent, hits);
            for (const [target, hit] of hits) {
                if (!reverse || hit.distance < reverse.hit.distance) reverse = { target, hit };
            }
        }
        if (!reverse) break;
        addLane(lanes, best.target, reverse.target, sortCells(reverse.hit.cells), reverse.hit.distance);
        groups = componentGroups();
    }

    return lanes.map((hits) => [...hits.entries()]
        .map(([target, hit]): SeaLane => ({
            target,
            landingCells: sortCells(hit.cells),
            distance: hit.distance,
        }))
        .sort((a, b) => a.target - b.target));
}
