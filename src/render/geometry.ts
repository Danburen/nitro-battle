import type { Vec2 } from "../game/terrain/voronoi/index.ts";
import { drawWrappedLine } from "./terrainDrawing.ts";
import type { GameState } from "../game/types/state.ts";
import type { MapMode } from "./types.ts";

/** Add every periodic copy of a cell polygon that can touch the viewport. */
export function addWrappedPolygonPath(
    ctx: CanvasRenderingContext2D,
    polygon: readonly Vec2[],
    width: number,
    height: number,
): void {
    if (polygon.length < 3) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of polygon) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
    }
    for (let ox = -1; ox <= 1; ox++) {
        if (maxX + ox * width < 0 || minX + ox * width > width) continue;
        for (let oy = -1; oy <= 1; oy++) {
            if (maxY + oy * height < 0 || minY + oy * height > height) continue;
            const dx = ox * width;
            const dy = oy * height;
            ctx.moveTo(polygon[0].x + dx, polygon[0].y + dy);
            for (let i = 1; i < polygon.length; i++) {
                ctx.lineTo(polygon[i].x + dx, polygon[i].y + dy);
            }
            ctx.closePath();
        }
    }
}

/** Outer boundary edges of a state: province edges whose neighbor lies outside the state. */
export function stateBoundary(stateId: number, state: GameState): [Vec2, Vec2][] {
    const { graph, terrain, states } = state;
    const region = states[stateId];
    if (!region) return [];
    const members = new Set(region.provinces);
    const segments: [Vec2, Vec2][] = [];
    for (const site of region.provinces) {
        const cell = graph.cells[site];
        if (!cell.bounded || !terrain.passable[site]) continue;
        for (let k = 0; k < cell.neighbors.length; k++) {
            if (members.has(cell.neighbors[k])) continue;
            segments.push([cell.polygon[k], cell.polygon[(k + 1) % cell.polygon.length]]);
        }
    }
    return segments;
}

/** Batch-stroke hairlines, coasts and national borders for a set of cells. */
export function drawEdges(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    sites: Iterable<number>,
    mapMode: MapMode,
    lineScale = 1,
): void {
    const { graph, terrain, provinces } = state;
    const { width, height } = graph.domain;
    const count = provinces.length;
    const seen = new Set<number>();
    const hairlines: [Vec2, Vec2][] = [];
    const coasts: [Vec2, Vec2][] = [];
    const stateLines: [Vec2, Vec2][] = [];
    const borders: [Vec2, Vec2][] = [];

    for (const site of sites) {
        const cell = graph.cells[site];
        if (!cell.bounded) continue;
        const province = provinces[site];
        for (let k = 0; k < cell.neighbors.length; k++) {
            const neighbor = cell.neighbors[k];
            const key = Math.min(site, neighbor) * count + Math.max(site, neighbor);
            if (seen.has(key)) continue;
            seen.add(key);

            const other = provinces[neighbor];
            const a = cell.polygon[k];
            const b = cell.polygon[(k + 1) % cell.polygon.length];
            const landA = terrain.passable[site] === 1;
            const landB = terrain.passable[neighbor] === 1;

            if (landA !== landB) {
                coasts.push([a, b]);
            } else if (landA && province.owner !== other.owner) {
                borders.push([a, b]);
            } else if (landA && province.stateId !== other.stateId) {
                stateLines.push([a, b]);
            } else if (mapMode === "province" || mapMode === "resource") {
                hairlines.push([a, b]);
            }
        }
    }

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(13, 17, 23, 0.22)";
    ctx.lineWidth = 1 * lineScale;
    ctx.beginPath();
    for (const [a, b] of hairlines) drawWrappedLine(ctx, a, b, width, height, true, true, false);
    ctx.stroke();

    const stateMode = mapMode === "state";
    ctx.strokeStyle = "rgba(13, 17, 23, 0.55)";
    ctx.lineWidth = (stateMode ? 2.4 : 1.6) * lineScale;
    ctx.beginPath();
    for (const [a, b] of coasts) drawWrappedLine(ctx, a, b, width, height, true, true, false);
    ctx.stroke();

    ctx.strokeStyle = stateMode ? "rgba(13, 17, 23, 0.5)" : "rgba(13, 17, 23, 0.38)";
    ctx.lineWidth = (stateMode ? 2 : 1.3) * lineScale;
    ctx.beginPath();
    for (const [a, b] of stateLines) drawWrappedLine(ctx, a, b, width, height, true, true, false);
    ctx.stroke();

    // Nation borders: one unified dark line, deeper than province/state lines.
    ctx.strokeStyle = "rgba(13, 17, 23, 0.92)";
    ctx.lineWidth = (stateMode ? 3.2 : 2.2) * lineScale;
    ctx.beginPath();
    for (const [a, b] of borders) drawWrappedLine(ctx, a, b, width, height, true, true, false);
    ctx.stroke();
}
