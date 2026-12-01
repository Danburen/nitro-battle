import type { RandomMode, SerializedRandomState } from "../../common/random/types.ts";
import type { MapSizeId } from "../../types/settings.ts";
import type {
    DelaunayMesh, VoronoiGraph,
} from "../terrain/voronoi/types.ts";
import type { GameState } from "../types/state.ts";
import type { Army } from "../types/organization.ts";

export const SAVE_FORMAT = "nitro-battle-save" as const;
export const SAVE_VERSION = 1 as const;

export type SerializedDelaunayMesh = Omit<DelaunayMesh, "triangles" | "halfedges"> & {
    triangles: number[];
    halfedges: number[];
};

export type SerializedGraph = Omit<VoronoiGraph, "mesh"> & {
    mesh: SerializedDelaunayMesh;
};

/** Terrain arrays are stored as plain numbers, then rebuilt as typed arrays. */
export interface SerializedTerrain {
    biome: number[];
    elevation: number[];
    moisture: number[];
    snowCover: number[];
    terrainCost: number[];
    passable: number[];
}

export type SerializedGameState = Omit<GameState, "graph" | "terrain" | "armies" | "supply"> & {
    graph: SerializedGraph;
    terrain: SerializedTerrain;
    armies: ReadonlyArray<readonly [number, Army]>;
    /** Supply is derived from state and rebuilt lazily after load. */
    supply: null;
};

export interface SaveMeta {
    seed: number;
    mapSize: MapSizeId;
    nationCount: number;
    day: number;
    randomMode: RandomMode;
    playerNation: number | null;
}

export interface RuntimeRandomState {
    core: SerializedRandomState;
    ai: Array<{ nationId: number; state: SerializedRandomState }>;
}

export interface SavePayloadV1 {
    version: typeof SAVE_VERSION;
    format: typeof SAVE_FORMAT;
    savedAt: number;
    meta: SaveMeta;
    state: SerializedGameState;
    rng: RuntimeRandomState;
}

export interface SaveFileV1 extends SavePayloadV1 {
    /** FNV-1a over the JSON of SavePayloadV1, used only for corruption detection. */
    checksum: string;
}
