import type { BiomeMap } from "../game/terrain/biome.ts";
import type { TerrainCity } from "../game/regionType.ts";
import type { Vec2, VoronoiGraph } from "../game/terrain/voronoi/index.ts";
import { addWrappedPolygonPath } from "./geometry.ts";
import { terrainStamp, terrainVariantOf } from "./terrainSlices.ts";

function cellRadius(polygon: readonly Vec2[], center: Vec2): number {
    let radius = 0;
    for (const point of polygon) {
        const distance = Math.hypot(point.x - center.x, point.y - center.y);
        if (distance > radius) radius = distance;
    }
    return radius;
}

/**
 * Paint one Voronoi cell with the shared pixel-slice terrain art. Ground is
 * clipped to the cell polygon and object layers only appear once the camera is
 * close enough to make out individual props.
 */
export function drawTerrainStampCell(
    ctx: CanvasRenderingContext2D,
    graph: VoronoiGraph,
    map: BiomeMap,
    site: number,
    city: TerrainCity,
    detailed = true,
    centerOverride?: Vec2,
): void {
    const cell = graph.cells[site];
    if (!cell.bounded) return;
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
    if (offsets.length === 0) return;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.beginPath();
    addWrappedPolygonPath(ctx, cell.polygon, width, height);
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

    if (!detailed) return;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.68;
    for (const [dx, dy] of offsets) {
        ctx.save();
        ctx.translate(
            center.x + dx,
            center.y + dy + (stamp.baseY - stamp.groundY) * scale,
        );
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
