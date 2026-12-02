/**
 * Province detail layer (system B) — canvas cache and per-frame compositing.
 *
 * A world-anchored tile raster that only exists at deep zoom. It is decorative:
 * every gameplay rule keeps reading the Voronoi cells, and nothing here is ever
 * written to a save — a province is re-derived from the world seed whenever it
 * comes into view.
 *
 * Tile size and grid origin are global (`TILE_WORLD`, anchored at world 0) and
 * never normalized per province. Ground is sampled from the same seed-driven
 * `TerrainField` that classified the cells, so two neighbouring provinces meet
 * without a seam even though each one rasterizes its own canvas.
 */

import { TerrainField } from "../../game/terrain/biome.ts";
import { periodicDelta } from "../../game/terrain/voronoi";
import type { Vec2 } from "../../game/terrain/voronoi";
import type { GameState } from "../../game/types/state.ts";
import { NEUTRAL } from "../../game/types/world.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { regionTypeOf } from "../../game/regionType.ts";
import { addWrappedPolygonPath, drawEdges } from "../geometry.ts";
import { fillWrappedPolygon } from "../terrainDrawing.ts";
import { buildTileRaster } from "./detailTiles.ts";
import { DETAIL_SCALE, TILE_WORLD } from "./detailGrid.ts";
import { planTown, townRevisionOf } from "./detailTown.ts";
import type { TownPlan } from "./detailTown.ts";
import { drawTownBuildings } from "./detailBuildings.ts";

/** Zoom where the detail layer starts to fade in. */
export const DETAIL_ZOOM = 6;
/** Zoom where it is fully opaque. */
export const DETAIL_FADE_END = 7.5;
/** Highest zoom the camera may reach; the detail layer is the reason it exists. */
export const DETAIL_MAX_ZOOM = 12;

/** Cached province rasters. Roughly 100 KB each, so this stays within ~10 MB. */
const CACHE_LIMIT = 96;
/** Ownership tint laid over the detail ground. Kept light so terrain reads through. */
const POLITICAL_TINT = 0.16;

interface GroundEntry {
    readonly canvas: HTMLCanvasElement;
    readonly worldX: number;
    readonly worldY: number;
    readonly worldW: number;
    readonly worldH: number;
    /** Season + snow level + town revision; a change re-rasterizes the province. */
    readonly key: string;
    /** Decorative town plan, reused for the billboard pass. */
    readonly town: TownPlan | null;
    readonly snow: number;
}

/** 0..1 opacity of the detail ground at this zoom. */
export function detailOpacity(zoom: number): number {
    const t = (zoom - DETAIL_ZOOM) / (DETAIL_FADE_END - DETAIL_ZOOM);
    if (t <= 0) return 0;
    if (t >= 1) return 1;

    return t * t * (3 - 2 * t);
}

export class DetailLayer {
    private readonly grounds = new Map<number, GroundEntry>();
    private readonly skipped = new Map<number, string>();
    private field: TerrainField | null = null;
    private worldKey = "";

    /**
     * Build at most one missing province raster per frame, nearest first, so
     * zooming in never blocks a frame on a cold cache.
     */
    prepare(
        state: GameState,
        minX: number,
        maxX: number,
        minY: number,
        maxY: number,
        maxBuilds = 1,
    ): void {
        this.sync(state);
        const { graph, terrain, seasonIndex } = state;
        const { provinces } = state;
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const halfW = (maxX - minX) / 2;
        const halfH = (maxY - minY) / 2;
        const margin = 48;
        const center: Vec2 = { x: cx, y: cy };
        const candidates: { site: number; key: string; distance: number }[] = [];

        for (const cell of graph.cells) {
            if (!cell.bounded) continue;
            const delta = periodicDelta(center, cell.centroid, graph.domain);
            if (Math.abs(delta.x) > halfW + margin || Math.abs(delta.y) > halfH + margin) continue;
            const province = provinces[cell.site];
            const townKey = province ? townRevisionOf(province) : 0;
            const key = `${seasonIndex}:${terrain.snowCover[cell.site]}:${townKey}`;
            if (this.grounds.get(cell.site)?.key === key) continue;
            if (this.skipped.get(cell.site) === key) continue;
            candidates.push({
                site: cell.site,
                key,
                distance: delta.x * delta.x + delta.y * delta.y,
            });
        }
        if (candidates.length === 0) return;
        candidates.sort((a, b) => a.distance - b.distance);

        let built = 0;
        for (const candidate of candidates) {
            if (built >= maxBuilds) return;
            const entry = this.buildGround(state, candidate.site, candidate.key);
            if (entry) {
                this.store(candidate.site, entry);
                built++;
                continue;
            }
            this.skipped.set(candidate.site, candidate.key);
        }
    }

    /** Paint the cached tile rasters, one clipped cell at a time. */
    drawGround(
        ctx: CanvasRenderingContext2D,
        state: GameState,
        sites: readonly number[],
        alpha: number,
    ): void {
        if (alpha <= 0 || sites.length === 0) return;
        const { graph } = state;
        const { width, height } = graph.domain;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.imageSmoothingEnabled = false;
        for (const site of sites) {
            const entry = this.grounds.get(site);
            if (!entry) continue;
            const cell = graph.cells[site];
            // Each raster is a rectangle that spills past its own cell, and land
            // and water rasters disagree there, so clip before drawing.
            ctx.save();
            ctx.beginPath();
            addWrappedPolygonPath(ctx, cell.polygon, width, height);
            ctx.clip();
            ctx.drawImage(entry.canvas, entry.worldX, entry.worldY, entry.worldW, entry.worldH);
            ctx.restore();
            // Map iteration order is LRU order; touching keeps hot provinces alive.
            this.grounds.delete(site);
            this.grounds.set(site, entry);
        }
        ctx.restore();
    }

    /**
     * Billboards for the tall parts of towns. The baked raster keeps a flat
     * silhouette, so the pass can stop at the budget without leaving holes.
     */
    drawBuildings(
        ctx: CanvasRenderingContext2D,
        sites: readonly number[],
        alpha: number,
        tilt: number,
        minX: number,
        maxX: number,
        minY: number,
        maxY: number,
        budget: number,
    ): void {
        if (alpha <= 0 || sites.length === 0 || budget <= 0) return;
        let remaining = budget;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.imageSmoothingEnabled = false;
        // Spend the shared sprite budget on the settlements nearest the viewport
        // centre first. Drawing in map order let a cluster of northern hamlets
        // eat the whole budget, so the town the player was actually looking at
        // stayed flat until the camera moved. Each town still draws back to
        // front internally; cross-town overlap is rare enough that distance
        // order reads correctly.
        const midX = (minX + maxX) / 2;
        const midY = (minY + maxY) / 2;
        const towns: { site: number; distance: number }[] = [];
        for (const site of sites) {
            const town = this.grounds.get(site)?.town;
            if (!town) continue;
            const tx = (town.tx0 + town.cols / 2) * TILE_WORLD;
            const ty = (town.ty0 + town.rows / 2) * TILE_WORLD;
            const dx = tx - midX;
            const dy = ty - midY;
            towns.push({ site, distance: dx * dx + dy * dy });
        }
        towns.sort((a, b) => a.distance - b.distance || a.site - b.site);
        for (const { site } of towns) {
            if (remaining <= 0) break;
            const entry = this.grounds.get(site);
            if (!entry?.town) continue;
            remaining -= drawTownBuildings(ctx, entry.town, {
                tilt, minX, maxX, minY, maxY, budget: remaining, snow: entry.snow,
            });
        }
        ctx.restore();
    }

    /**
     * Ownership tint, province/state/coast borders and state-centre rings drawn
     * above the ground. Line widths are scaled back to screen space so the
     * border hierarchy survives the extra magnification.
     */
    drawOverlay(
        ctx: CanvasRenderingContext2D,
        state: GameState,
        sites: readonly number[],
        alpha: number,
        zoom: number,
    ): void {
        if (alpha <= 0 || sites.length === 0) return;
        const { graph, provinces, terrain, states } = state;
        const { width, height } = graph.domain;

        ctx.save();
        ctx.globalAlpha = alpha * POLITICAL_TINT;
        for (const site of sites) {
            const province = provinces[site];
            if (!province || !terrain.passable[site] || province.owner === NEUTRAL) continue;
            ctx.fillStyle = nationDisplayColor(state, province.owner);
            fillWrappedPolygon(ctx, graph.cells[site].polygon, graph, width, height);
        }
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = alpha;
        drawEdges(ctx, state, sites, "province", 1 / zoom);
        ctx.restore();

        // State centres keep a small screen-sized ring; the baked glyph is hidden
        // under the opaque ground at this zoom.
        const radius = 6 / zoom;
        ctx.save();
        ctx.globalAlpha = alpha;
        for (const site of sites) {
            const province = provinces[site];
            const region = province && province.stateId >= 0 ? states[province.stateId] : undefined;
            if (!region || region.center !== site) continue;
            const point = graph.sites[site];
            ctx.beginPath();
            ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
            ctx.fillStyle = "#e6edf3";
            ctx.fill();
            ctx.lineWidth = 1.6 / zoom;
            ctx.strokeStyle = "#0d1117";
            ctx.stroke();
        }
        ctx.restore();
    }

    /** Drop every raster when the world itself changes (new seed, size or tuning). */
    private sync(state: GameState): void {
        const { settings, graph } = state;
        const key = `${settings.seed}|${graph.domain.width}x${graph.domain.height}|${JSON.stringify(settings.terrain ?? null)}`;
        if (key === this.worldKey) return;
        this.worldKey = key;
        this.field = new TerrainField(graph.domain, settings.seed, settings.terrain ?? {});
        this.grounds.clear();
        this.skipped.clear();
    }

    private store(site: number, entry: GroundEntry): void {
        this.grounds.delete(site);
        this.grounds.set(site, entry);
        while (this.grounds.size > CACHE_LIMIT) {
            const oldest = this.grounds.keys().next();
            if (oldest.done) return;
            this.grounds.delete(oldest.value);
        }
    }

    private buildGround(state: GameState, site: number, key: string): GroundEntry | null {
        const field = this.field;
        if (!field) return null;
        const { graph, terrain, provinces, settings, seasonIndex } = state;
        const cell = graph.cells[site];
        if (!cell.bounded) return null;

        const province = provinces[site];
        // Towns are decorative and derived from saved province state: the plan
        // is rebuilt here, never serialized, and the cache key carries its
        // revision so a new farm or factory replaces the raster deterministically.
        const town = province && terrain.passable[site]
            ? planTown({
                site,
                seed: settings.seed,
                center: cell.centroid,
                polygon: cell.polygon,
                region: regionTypeOf(province),
                population: province.population,
                hasFarm: province.buildings.includes("farm"),
                hasFactory: province.buildings.includes("factory"),
                capital: province.isCapital,
            })
            : null;

        const raster = buildTileRaster(field, {
            polygon: cell.polygon,
            seaLevel: settings.terrain?.seaLevel,
            snow: terrain.snowCover[site],
            season: seasonIndex,
            seed: settings.seed,
            town,
        });
        if (!raster) return null;

        const canvas = document.createElement("canvas");
        canvas.width = raster.width;
        canvas.height = raster.height;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        const image = ctx.createImageData(raster.width, raster.height);
        image.data.set(raster.data);
        ctx.putImageData(image, 0, 0);

        return {
            canvas,
            worldX: raster.worldX,
            worldY: raster.worldY,
            worldW: raster.width / DETAIL_SCALE,
            worldH: raster.height / DETAIL_SCALE,
            key,
            town,
            snow: terrain.snowCover[site],
        };
    }
}
