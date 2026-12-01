import { SAVE_FORMAT, SAVE_VERSION } from "./types.ts";
import type { RuntimeRandomState, SaveFileV1, SerializedGraph, SerializedTerrain } from "./types.ts";
import { BiomeMap } from "../terrain/biome.ts";
import type { VoronoiGraph } from "../terrain/voronoi/types.ts";
import type { GameState } from "../types/state.ts";

function deserializeGraph(data: SerializedGraph): VoronoiGraph {
    // The mesh and graph share the canonical site array by design.
    const sites = data.sites;
    return {
        domain: data.domain,
        mesh: {
            domain: data.mesh.domain,
            points: sites,
            triangles: Int32Array.from(data.mesh.triangles),
            halfedges: Int32Array.from(data.mesh.halfedges),
        },
        sites,
        cells: data.cells,
        vertices: data.vertices,
        edges: data.edges,
        adjacency: data.adjacency,
        cellCost: [...data.cellCost],
    };
}

function deserializeTerrain(data: SerializedTerrain): BiomeMap {
    const terrain = new BiomeMap(data.biome.length);
    terrain.biome.set(data.biome);
    terrain.elevation.set(data.elevation);
    terrain.moisture.set(data.moisture);
    terrain.snowCover.set(data.snowCover);
    terrain.terrainCost.set(data.terrainCost);
    terrain.passable.set(data.passable);
    return terrain;
}

/** Rebuild engine-ready state from a validated save file. */
export function deserializeGame(file: SaveFileV1): { state: GameState; rng: RuntimeRandomState } {
    if (file.version !== SAVE_VERSION || file.format !== SAVE_FORMAT) {
        throw new Error(`Unsupported save file version ${String(file.version)}`);
    }

    const data = file.state;
    const state: GameState = {
        settings: data.settings,
        graph: deserializeGraph(data.graph),
        terrain: deserializeTerrain(data.terrain),
        provinces: data.provinces,
        states: data.states,
        nations: data.nations,
        armies: new Map(data.armies),
        battles: data.battles,
        construction: data.construction,
        unitOrders: data.unitOrders,
        supply: null,
        supplyDirty: true,
        day: data.day,
        seasonIndex: data.seasonIndex,
        selected: data.selected,
        war: data.war,
        warSince: data.warSince,
        peaceOffers: data.peaceOffers,
        truce: data.truce,
        peaceCooldown: data.peaceCooldown,
        claims: data.claims,
        diplomaticActions: data.diplomaticActions,
        wars: data.wars,
        defensePacts: data.defensePacts,
        diplomaticRequests: data.diplomaticRequests,
        tradeAgreements: data.tradeAgreements,
        nextTradeId: data.nextTradeId,
        defensePactCooldown: data.defensePactCooldown,
        requestCooldown: data.requestCooldown,
        nextDiplomaticActionId: data.nextDiplomaticActionId,
        nextDefensePactId: data.nextDefensePactId,
        nextRequestId: data.nextRequestId,
        log: data.log,
        winner: data.winner,
        nextArmyId: data.nextArmyId,
        nextBattleId: data.nextBattleId,
        nextRegimentId: data.nextRegimentId,
        nextConstructionId: data.nextConstructionId,
        nextUnitOrderId: data.nextUnitOrderId,
        stats: data.stats,
    };
    return { state, rng: file.rng };
}
