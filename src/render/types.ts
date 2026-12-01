import type { Vec2 } from "../game/terrain/voronoi/index.ts";

export type MapMode = "province" | "state" | "resource";
export type ColorMode = "uniform" | "gradient";

/** Briefing preview of one nation: its land cells and outer border segments. */
export interface NationHighlight {
    color: string;
    sites: number[];
    segments: [Vec2, Vec2][];
}
