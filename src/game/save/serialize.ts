import { SAVE_FORMAT, SAVE_VERSION } from "./types.ts";
import type {
    RuntimeRandomState, SaveFileV1, SaveMeta, SerializedGameState, SerializedGraph, SerializedTerrain,
} from "./types.ts";
import type { GameState } from "../types/state.ts";
import type { VoronoiGraph } from "../terrain/voronoi/types.ts";
import type { BiomeMap } from "../terrain/biome.ts";
import { payloadChecksum } from "./checksum.ts";

function serializeGraph(graph: VoronoiGraph): SerializedGraph {
    return {
        domain: graph.domain,
        mesh: {
            domain: graph.mesh.domain,
            points: graph.mesh.points,
            triangles: Array.from(graph.mesh.triangles),
            halfedges: Array.from(graph.mesh.halfedges),
        },
        sites: graph.sites,
        cells: graph.cells,
        vertices: graph.vertices,
        edges: graph.edges,
        adjacency: graph.adjacency,
        cellCost: [...graph.cellCost],
    };
}

function serializeTerrain(terrain: BiomeMap): SerializedTerrain {
    return {
        biome: Array.from(terrain.biome),
        elevation: Array.from(terrain.elevation),
        moisture: Array.from(terrain.moisture),
        snowCover: Array.from(terrain.snowCover),
        terrainCost: Array.from(terrain.terrainCost),
        passable: Array.from(terrain.passable),
    };
}

function serializeState(state: GameState): SerializedGameState {
    return {
        settings: state.settings,
        graph: serializeGraph(state.graph),
        terrain: serializeTerrain(state.terrain),
        provinces: state.provinces,
        states: state.states,
        nations: state.nations,
        armies: [...state.armies.entries()].map(([id, army]) => [id, army] as const),
        battles: state.battles,
        construction: state.construction,
        unitOrders: state.unitOrders,
        supply: null,
        supplyDirty: true,
        day: state.day,
        seasonIndex: state.seasonIndex,
        selected: state.selected,
        war: state.war,
        warSince: state.warSince,
        peaceOffers: state.peaceOffers,
        truce: state.truce,
        peaceCooldown: state.peaceCooldown,
        claims: state.claims,
        diplomaticActions: state.diplomaticActions,
        wars: state.wars,
        defensePacts: state.defensePacts,
        diplomaticRequests: state.diplomaticRequests,
        tradeAgreements: state.tradeAgreements,
        nextTradeId: state.nextTradeId,
        defensePactCooldown: state.defensePactCooldown,
        requestCooldown: state.requestCooldown,
        nextDiplomaticActionId: state.nextDiplomaticActionId,
        nextDefensePactId: state.nextDefensePactId,
        nextRequestId: state.nextRequestId,
        log: state.log,
        winner: state.winner,
        nextArmyId: state.nextArmyId,
        nextBattleId: state.nextBattleId,
        nextRegimentId: state.nextRegimentId,
        nextConstructionId: state.nextConstructionId,
        nextUnitOrderId: state.nextUnitOrderId,
        stats: state.stats,
    };
}

function saveMeta(state: GameState): SaveMeta {
    return {
        seed: state.settings.seed,
        mapSize: state.settings.mapSize,
        nationCount: state.settings.nationCount,
        day: state.day,
        randomMode: state.settings.randomMode ?? "seeded",
        playerNation: state.nations.find((nation) => nation.isPlayer)?.id ?? null,
    };
}

/** Build a versioned, plain-JSON snapshot of a running game. */
export function serializeGame(state: GameState, rng: RuntimeRandomState, savedAt = Date.now()): SaveFileV1 {
    const payload = {
        version: SAVE_VERSION,
        format: SAVE_FORMAT,
        savedAt,
        meta: saveMeta(state),
        state: serializeState(state),
        rng,
    } as const;
    return { ...payload, checksum: payloadChecksum(payload) };
}
