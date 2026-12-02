import type { BiomeMap } from "../game/terrain/biome.ts";
import type { TerrainCity } from "../game/regionType.ts";
import type { Vec2, VoronoiGraph } from "../game/terrain/voronoi/index.ts";
import { addWrappedPolygonPath } from "./geometry.ts";
import { terrainStamp, terrainVariantOf } from "./terrainSlices.ts";
import type { TerrainStamp } from "./terrainSlices.ts";

function cellRadius(polygon: readonly Vec2[], center: Vec2): number {
    let radius = 0;
    for (const point of polygon) {
        const distance = Math.hypot(point.x - center.x, point.y - center.y);
        if (distance > radius) radius = distance;
    }
    return radius;
}

interface StampPlacement {
    readonly stamp: TerrainStamp;
    readonly center: Vec2;
    readonly scale: number;
    readonly offsets: readonly [number, number][];
    readonly width: number;
    readonly height: number;
}

function placementFor(
    graph: VoronoiGraph,
    map: BiomeMap,
    site: number,
    city: TerrainCity,
    centerOverride?: Vec2,
): StampPlacement | null {
    const cell = graph.cells[site];
    if (!cell.bounded) return null;
    const stamp = terrainStamp(map.biomeAt(site), terrainVariantOf(site), city);
    // Flat maps centre on the cell centroid; callers may pass an explicit point
    // when the art has to line up with a marker.
    const center = centerOverride ?? cell.centroid;
    const radius = cellRadius(cell.polygon, center);
    const scale = Math.max(0.34, Math.min(0.95, radius / 36));
    const margin = stamp.width * scale * 0.55;
    const { width, height } = graph.domain;

    const offsets: [number, number][] = [];
    for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
            const dx = ox * width;
            const dy = oy * height;
            if (center.x + dx + margin < 0 || center.x + dx - margin > width) continue;
            if (center.y + dy + margin < 0 || center.y + dy - margin > height) continue;
            offsets.push([dx, dy]);
        }
    }
    if (offsets.length === 0) return null;
    return { stamp, center, scale, offsets, width, height };
}

/**
 * Paint the flat ground half of one Voronoi cell into the cached base map.
 * Objects are a separate pass so they can stay upright as the camera tilts.
 */
export function drawTerrainGroundCell(
    ctx: CanvasRenderingContext2D,
    graph: VoronoiGraph,
    map: BiomeMap,
    site: number,
    city: TerrainCity,
    detailed = true,
    centerOverride?: Vec2,
): void {
    const place = placementFor(graph, map, site, city, centerOverride);
    if (!place) return;
    const { stamp, center, scale, offsets, width, height } = place;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.beginPath();
    addWrappedPolygonPath(ctx, graph.cells[site].polygon, width, height);
    ctx.clip();
    ctx.globalAlpha = detailed ? 0.42 : 0.3;
    for (const [dx, dy] of offsets) {
        ctx.drawImage(
            stamp.ground,
            center.x + dx - stamp.groundX * scale,
            center.y + dy - stamp.groundY * scale,
            stamp.width * scale,
            stamp.height * scale,
        );
    }
    ctx.restore();
}

/**
 * Paint the volumetric half of one cell over the base map. The stack is
 * billboarded by `1 / tilt`, so its slices stay upright while the ground plane
 * foreshortens — the same depth cue the army counters use.
 */
export function drawTerrainObjectsCell(
    ctx: CanvasRenderingContext2D,
    graph: VoronoiGraph,
    map: BiomeMap,
    site: number,
    city: TerrainCity,
    tilt = 1,
    centerOverride?: Vec2,
    alpha = 1,
): void {
    const place = placementFor(graph, map, site, city, centerOverride);
    if (!place || alpha <= 0) return;
    const { stamp, center, scale, offsets } = place;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.68 * alpha;
    for (const [dx, dy] of offsets) {
        ctx.save();
        ctx.translate(
            center.x + dx,
            center.y + dy + (stamp.baseY - stamp.groundY) * scale,
        );
        if (tilt < 1) ctx.scale(1, 1 / tilt);
        ctx.drawImage(
            stamp.objects,
            -stamp.groundX * scale,
            -stamp.baseY * scale,
            stamp.width * scale,
            stamp.height * scale,
        );
        ctx.restore();
    }
    ctx.restore();
}
