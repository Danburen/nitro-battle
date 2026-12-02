/**
 * Canvas-only terrain drawing helpers.
 *
 * Kept outside `src/game/**` so game logic stays platform-independent and can
 * run directly in Node.
 */

import { BIOME_PROFILES, BIOME_VALUES } from "../game/terrain/biome.ts";
import type { BiomeMap } from "../game/terrain/biome.ts";
import type { Vec2, VoronoiGraph } from "../game/terrain/voronoi/index.ts";

const BIOME_RGB = BIOME_VALUES.map((biome) => hexToRgb(BIOME_PROFILES[biome].color));

export type Rgb = readonly [number, number, number];

/** Per-season color grade: tint rgb, blend amount, desaturation. Index = season. */
const SEASON_GRADES: ReadonlyArray<{ tint: readonly [number, number, number]; amount: number; desat: number }> = [
    { tint: [140, 220, 150], amount: 0.05, desat: 0 },
    { tint: [255, 196, 90], amount: 0.09, desat: 0 },
    { tint: [224, 130, 44], amount: 0.16, desat: 0.18 },
    { tint: [148, 178, 224], amount: 0.24, desat: 0.5 },
];

/** Apply the shared season grade to any biome color; used by both L1 and the detail layer. */
export function gradeColor(rgb: Rgb, season = -1): Rgb {
    const grade = season >= 0 && season < SEASON_GRADES.length ? SEASON_GRADES[season] : null;
    if (!grade) return rgb;

    let out = rgb;
    if (grade.desat > 0) {
        const luma = out[0] * 0.3 + out[1] * 0.59 + out[2] * 0.11;
        out = [
            out[0] + (luma - out[0]) * grade.desat,
            out[1] + (luma - out[1]) * grade.desat,
            out[2] + (luma - out[2]) * grade.desat,
        ];
    }
    return [
        out[0] + (grade.tint[0] - out[0]) * grade.amount,
        out[1] + (grade.tint[1] - out[1]) * grade.amount,
        out[2] + (grade.tint[2] - out[2]) * grade.amount,
    ];
}

/** Biome color of one cell, shaded by elevation and graded by season. */
export function cellFillColor(map: BiomeMap, site: number, season = -1): string {
    const rgb = gradeColor(shade(BIOME_RGB[map.biomeAt(site)], map.elevation[site]), season);

    return `rgb(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0})`;
}

/** Fill Voronoi cells with their biome color, shaded by elevation. The range allows frame-sliced rebuilds. */
export function drawBiomes(
    ctx: CanvasRenderingContext2D,
    graph: VoronoiGraph,
    map: BiomeMap,
    width: number,
    height: number,
    season = -1,
    from = 0,
    to = graph.cells.length,
): void {
    for (let index = from; index < to; index++) {
        const cell = graph.cells[index];
        if (!cell.bounded) continue;

        ctx.fillStyle = cellFillColor(map, cell.site, season);
        fillWrappedPolygon(ctx, cell.polygon, graph, width, height);

        const snow = map.snowCover[cell.site];
        if (snow === 0) continue;

        ctx.fillStyle = snow >= 2
            ? "rgba(255, 255, 255, 0.9)"
            : "rgba(255, 255, 255, 0.5)";
        fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
    }
}

export function fillWrappedPolygon(
    ctx: CanvasRenderingContext2D,
    polygon: readonly Vec2[],
    graph: VoronoiGraph,
    width: number,
    height: number,
): void {
    if (polygon.length < 3) return;

    let minX = Infinity, minY = Infinity;
    let maxX = -Infinity, maxY = -Infinity;
    for (const p of polygon) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
    }

    const minShiftX = graph.domain.periodicX ? -1 : 0;
    const maxShiftX = graph.domain.periodicX ? 1 : 0;
    const minShiftY = graph.domain.periodicY ? -1 : 0;
    const maxShiftY = graph.domain.periodicY ? 1 : 0;

    for (let ox = minShiftX; ox <= maxShiftX; ox++) {
        if (maxX + ox * width < 0 || minX + ox * width > width) continue;

        for (let oy = minShiftY; oy <= maxShiftY; oy++) {
            if (maxY + oy * height < 0 || minY + oy * height > height) continue;

            const dx = ox * width;
            const dy = oy * height;

            ctx.beginPath();
            ctx.moveTo(polygon[0].x + dx, polygon[0].y + dy);
            for (let i = 1; i < polygon.length; i++) {
                ctx.lineTo(polygon[i].x + dx, polygon[i].y + dy);
            }
            ctx.closePath();
            ctx.fill();
        }
    }
}

/**
 * Stroke a segment, drawing the wrapped copies needed on a periodic canvas.
 * The caller owns `beginPath()` / `stroke()`.
 *
 * With `adjustToShortest` the endpoint is folded to the nearest periodic copy
 * of `b`. Pass `false` when `b` already is the exact lifted endpoint (e.g. a
 * Delaunay edge that legitimately leaves the fundamental domain): folding that
 * edge would replace it with a different seam-crossing geodesic that crosses
 * other edges.
 */
export function drawWrappedLine(
    ctx: CanvasRenderingContext2D,
    a: Vec2,
    b: Vec2,
    width: number,
    height: number,
    periodicX = true,
    periodicY = true,
    adjustToShortest = true,
): void {
    let dx = b.x - a.x;
    let dy = b.y - a.y;

    if (adjustToShortest && periodicX) {
        if (dx > width / 2) dx -= width;
        else if (dx < -width / 2) dx += width;
    }
    if (adjustToShortest && periodicY) {
        if (dy > height / 2) dy -= height;
        else if (dy < -height / 2) dy += height;
    }

    const bx = a.x + dx;
    const by = a.y + dy;

    const minX = Math.min(a.x, bx), maxX = Math.max(a.x, bx);
    const minY = Math.min(a.y, by), maxY = Math.max(a.y, by);

    const minShiftX = periodicX ? -1 : 0;
    const maxShiftX = periodicX ? 1 : 0;
    const minShiftY = periodicY ? -1 : 0;
    const maxShiftY = periodicY ? 1 : 0;

    for (let ox = minShiftX; ox <= maxShiftX; ox++) {
        if (maxX + ox * width < 0 || minX + ox * width > width) continue;

        for (let oy = minShiftY; oy <= maxShiftY; oy++) {
            if (maxY + oy * height < 0 || minY + oy * height > height) continue;

            ctx.moveTo(a.x + ox * width, a.y + oy * height);
            ctx.lineTo(bx + ox * width, by + oy * height);
        }
    }
}

function hexToRgb(hex: string): readonly [number, number, number] {
    const value = Number.parseInt(hex.slice(1), 16);

    return [
        (value >> 16) & 0xff,
        (value >> 8) & 0xff,
        value & 0xff,
    ];
}

/** Slightly darken low ground and brighten high ground. */
function shade(
    rgb: readonly [number, number, number],
    elevation: number,
): readonly [number, number, number] {
    const factor = 0.7 + 0.6 * elevation;

    return [
        Math.min(255, Math.round(rgb[0] * factor)),
        Math.min(255, Math.round(rgb[1] * factor)),
        Math.min(255, Math.round(rgb[2] * factor)),
    ];
}

