/** Supply coverage. Supply centres are gone; supply only feeds battle reinforcements. */

import { infrastructureLevel, infrastructureSupplyBonus, supplySourceRange } from "./economy.ts";
import type { GameState } from "./types/state.ts";
import type { SupplyMap } from "./types/economy.ts";

/** Distance coverage from owned cities/capitals, plus a local infrastructure bonus. */
export function computeSupply(state: GameState): SupplyMap {
    const count = state.provinces.length;
    const baseLevel = new Float64Array(count);
    const level = new Float32Array(count);
    const distance = new Float32Array(count).fill(2);
    const sources: number[] = [];

    for (const province of state.provinces) {
        if (province.owner < 0 || !state.terrain.passable[province.site]) continue;
        const range = supplySourceRange(state, province);
        if (range <= 0) continue;
        sources.push(province.site);
        const costs = new Float64Array(count).fill(Infinity);
        costs[province.site] = 0;
        const open = [{ site: province.site, cost: 0 }];
        while (open.length > 0) {
            let best = 0;
            for (let i = 1; i < open.length; i++) if (open[i].cost < open[best].cost) best = i;
            const current = open.splice(best, 1)[0];
            if (current.cost > costs[current.site]) continue;
            const ratio = current.cost / range;
            baseLevel[current.site] = Math.max(baseLevel[current.site], 1 - ratio);
            distance[current.site] = Math.min(distance[current.site], ratio);
            for (const edge of state.graph.adjacency[current.site]) {
                const next = edge.site;
                if (!state.terrain.passable[next] || state.provinces[next].owner !== province.owner) continue;
                const cost = current.cost + state.terrain.terrainCost[next];
                if (cost > range || cost >= costs[next]) continue;
                costs[next] = cost;
                open.push({ site: next, cost });
            }
        }
    }
    for (let site = 0; site < count; site++) {
        level[site] = Math.max(0, Math.min(1,
            baseLevel[site] + infrastructureSupplyBonus(infrastructureLevel(state, site))));
    }
    return { level, distance, sources };
}

function ensureSupply(state: GameState): SupplyMap {
    if (!state.supply || state.supplyDirty) {
        state.supply = computeSupply(state);
        state.supplyDirty = false;
    }
    return state.supply;
}

export function supplyLevel(state: GameState, site: number): number {
    return ensureSupply(state).level[site] ?? 0;
}

/** Average supply coverage of a state's capital, used by reinforcement rolls. */
export function supplyLevelForState(state: GameState, stateId: number): number {
    const region = state.states[stateId];
    return region ? supplyLevel(state, region.center) : 0;
}
