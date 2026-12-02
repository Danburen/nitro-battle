/**
 * Province detail tiles: the pure, DOM-free half of system B.
 *
 * Everything here is deterministic from the world seed and the province's
 * static data, so a save can be reproduced without storing a single tile. The
 * renderer wraps these pixel buffers in canvases; tests can inspect them in
 * Node directly.
 */

import {
    BIOME_PROFILES,
    BIOME_VALUES,
    Biome,
    classifyBiome,
    DEFAULT_TERRAIN_PARAMS,
    TerrainField,
} from "../../game/terrain/biome.ts";
import type { Vec2 } from "../../game/terrain/voronoi";
import { gradeColor } from "../terrainDrawing.ts";
import type { Rgb } from "../terrainDrawing.ts";
import { MAX_TILE_SPAN, TILE_PX, TILE_WORLD } from "./detailGrid.ts";
import {
    TOWN_BARN,
    TOWN_CIVIC,
    TOWN_FACTORY,
    TOWN_FIELD,
    TOWN_HOUSE,
    TOWN_LOT,
    TOWN_NONE,
    TOWN_PARK,
    TOWN_PLAZA,
    TOWN_ROAD,
    TOWN_SILO,
    townTileAt,
} from "./detailTown.ts";
import type { TownPlan } from "./detailTown.ts";

export { DETAIL_SCALE, TILE_PX, TILE_WORLD } from "./detailGrid.ts";
/**
 * World pixels between field samples. The terrain field is smooth at this
 * scale, so sampling four tiles apart and interpolating is visually identical
 * to per-tile sampling at a sixteenth of the cost. The lattice is world-aligned,
 * so neighbouring provinces interpolate the same values across their border.
 */
const FIELD_SAMPLE_WORLD = 2;

/** Elevation difference to brightness. */
const SLOPE_GAIN = 60;
const SLOPE_LIMIT = 0.14;

export interface TileRaster {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
    /** World position of the raster's top-left corner; tile-aligned. */
    readonly worldX: number;
    readonly worldY: number;
}

export interface TileRasterOptions {
    /** Cell polygon in the cell's local frame (may extend outside the domain). */
    readonly polygon: readonly Vec2[];
    readonly seaLevel?: number;
    /** 0 = none, 1 = shallow, 2 = deep. */
    readonly snow?: number;
    readonly season?: number;
    readonly seed: number;
    /**
     * Pre-planned town in global tile coordinates. Purely decorative; the
     * planner lives in `detailTown.ts` so tests can hash it without a canvas.
     */
    readonly town?: TownPlan | null;
}

interface Palette {
    readonly base: Rgb;
    readonly light: Rgb;
    readonly dark: Rgb;
}

/** Ambient palette per biome: a base colour plus a lit and a shaded variant. */
const BASE_PALETTE: readonly Palette[] = BIOME_VALUES.map((biome) => {
    const rgb = hexToRgb(BIOME_PROFILES[biome].color);

    return {
        base: rgb,
        light: mix(rgb, [255, 255, 255], 0.11),
        dark: mix(rgb, [0, 0, 0], 0.14),
    };
});

/**
 * Rasterize one province into a tile-aligned pixel buffer.
 *
 * The grid is sampled one tile beyond the province bounds so slope shading has
 * neighbours. Sampling is continuous and never consults the province border,
 * so two provinces produce identical colours along their shared edge.
 */
export function buildTileRaster(field: TerrainField, options: TileRasterOptions): TileRaster | null {
    const { polygon, seed } = options;
    if (polygon.length < 3) return null;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of polygon) {
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
    }

    const tx0 = Math.floor(minX / TILE_WORLD);
    const ty0 = Math.floor(minY / TILE_WORLD);
    const cols = Math.ceil(maxX / TILE_WORLD) - tx0;
    const rows = Math.ceil(maxY / TILE_WORLD) - ty0;
    if (!(cols > 0 && rows > 0) || cols > MAX_TILE_SPAN || rows > MAX_TILE_SPAN) return null;

    const seaLevel = options.seaLevel ?? DEFAULT_TERRAIN_PARAMS.seaLevel;
    const gw = cols + 2;
    const gh = rows + 2;

    // Sample the terrain field on a coarse, world-anchored lattice, then
    // interpolate per tile. Both provinces read the same lattice values, which
    // is what keeps the border seamless.
    const sampleX0 = Math.floor(((tx0 - 1) * TILE_WORLD) / FIELD_SAMPLE_WORLD) - 1;
    const sampleY0 = Math.floor(((ty0 - 1) * TILE_WORLD) / FIELD_SAMPLE_WORLD) - 1;
    const sampleCols = Math.ceil((gw * TILE_WORLD) / FIELD_SAMPLE_WORLD) + 4;
    const sampleRows = Math.ceil((gh * TILE_WORLD) / FIELD_SAMPLE_WORLD) + 4;
    const sampleElevation = new Float32Array(sampleCols * sampleRows);
    const sampleMoisture = new Float32Array(sampleCols * sampleRows);
    const point: Vec2 = { x: 0, y: 0 };
    for (let sy = 0; sy < sampleRows; sy++) {
        point.y = (sampleY0 + sy + 0.5) * FIELD_SAMPLE_WORLD;
        for (let sx = 0; sx < sampleCols; sx++) {
            point.x = (sampleX0 + sx + 0.5) * FIELD_SAMPLE_WORLD;
            const sample = field.sample(point);
            const index = sy * sampleCols + sx;
            sampleElevation[index] = sample.elevation;
            sampleMoisture[index] = sample.moisture;
        }
    }

    const elevation = new Float32Array(gw * gh);
    const moisture = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
        const u = ((ty0 + gy - 0.5) * TILE_WORLD) / FIELD_SAMPLE_WORLD - 0.5 - sampleY0;
        const y0 = Math.max(0, Math.min(sampleRows - 2, Math.floor(u)));
        const fy = u - y0;
        for (let gx = 0; gx < gw; gx++) {
            const v = ((tx0 + gx - 0.5) * TILE_WORLD) / FIELD_SAMPLE_WORLD - 0.5 - sampleX0;
            const x0 = Math.max(0, Math.min(sampleCols - 2, Math.floor(v)));
            const fx = v - x0;
            const a = y0 * sampleCols + x0;
            const b = a + 1;
            const c = a + sampleCols;
            const d = c + 1;
            const index = gy * gw + gx;
            elevation[index] = lerp(lerp(sampleElevation[a], sampleElevation[b], fx),
                lerp(sampleElevation[c], sampleElevation[d], fx), fy);
            moisture[index] = lerp(lerp(sampleMoisture[a], sampleMoisture[b], fx),
                lerp(sampleMoisture[c], sampleMoisture[d], fx), fy);
        }
    }

    const palettes = sitePalette(options.season ?? -1, options.snow ?? 0);
    const width = cols * TILE_PX;
    const height = rows * TILE_PX;
    const data = new Uint8ClampedArray(width * height * 4);
    const biomes = new Uint8Array(cols * rows);
    const stride = width * 4;
    const seedInt = seed | 0;

    for (let ty = 0; ty < rows; ty++) {
        for (let tx = 0; tx < cols; tx++) {
            const index = (ty + 1) * gw + (tx + 1);
            const e = elevation[index];
            const biome = classifyBiome(e, moisture[index], seaLevel);
            biomes[ty * cols + tx] = biome;
            const slope = (
                elevation[index + 1] - elevation[index - 1]
                + elevation[index + gw] - elevation[index - gw]
            ) * SLOPE_GAIN;
            const light = 1 + Math.max(-SLOPE_LIMIT, Math.min(SLOPE_LIMIT, slope));
            // Coherent mottling over a few tiles: breaks up the broad biome
            // blobs without the salt-and-pepper a per-tile random would give.
            // Anchored on the global tile grid so neighbouring provinces share it.
            const mottle = 1 + (valueNoise(
                (tx0 + tx) * 0.18,
                (ty0 + ty) * 0.18,
                seedInt ^ 0x51ed,
            ) - 0.5) * 0.16;
            const shade = (0.70 + 0.60 * e) * light * mottle;
            const hash = tileHash(tx0 + tx, ty0 + ty, seedInt);
            const offset = (ty * TILE_PX) * stride + tx * TILE_PX * 4;
            writeTile(data, offset, stride, palettes[biome], biome, shade, hash);
        }
    }

    paintTown(data, width, height, tx0, ty0, cols, rows, biomes, options.town ?? null, options.snow ?? 0);

    scatterObjects(data, width, height, biomes, cols, rows, tx0, ty0, polygon, seedInt, options.town ?? null);

    return {
        width,
        height,
        data,
        worldX: tx0 * TILE_WORLD,
        worldY: ty0 * TILE_WORLD,
    };
}

/**
 * Write one tile as a 2x2 pixel block. The four quarter tones come from the
 * biome's own pattern so forest, rock and open water read differently at a
 * glance even before any objects exist.
 */
function writeTile(
    data: Uint8ClampedArray,
    offset: number,
    stride: number,
    palette: Palette,
    biome: Biome,
    shade: number,
    hash: number,
): void {
    // +-3% brightness jitter keeps large uniform areas from looking printed.
    const jitter = 0.97 + ((hash >>> 5) & 3) * 0.02;
    const tone = shade * jitter;
    const roll = hash & 15;
    let t0 = 0;
    let t1 = 0;
    let t2 = 0;
    let t3 = 0;

    // One in eight tiles shifts as a whole, which reads as ground cover rather
    // than the per-pixel noise a random accent on every tile would produce.
    const patch = (hash >>> 12) & 7;
    if (patch === 0) {
        t0 = 1; t1 = 1; t2 = 1; t3 = 1;
    } else if (patch === 1) {
        t0 = -1; t1 = -1; t2 = -1; t3 = -1;
    }

    switch (biome) {
        case Biome.FOREST:
            if (roll === 0) {
                t0 = -1; t1 = -1; t2 = -1; t3 = -1;
            } else if (roll === 1) {
                t0 = 1;
            } else if (roll === 2) {
                t3 = -1;
            }
            break;
        case Biome.PLAINS:
        case Biome.MARSH:
            if (roll === 0) {
                t0 = 1;
            } else if (roll === 1) {
                t3 = -1;
            } else if (roll === 2) {
                t1 = 1; t2 = -1;
            }
            break;
        case Biome.HILLS:
        case Biome.MOUNTAINS:
            // A lit top-left and shaded bottom-right pixel read as a raised face.
            t0 = 1; t3 = -1;
            if (roll === 0) {
                t1 = 1;
            } else if (roll === 1) {
                t2 = -1;
            }
            break;
        case Biome.DESERT:
        case Biome.BEACH:
        case Biome.BARE:
            if (roll === 0) {
                t0 = 1;
            } else if (roll === 1) {
                t3 = -1;
            } else if (roll === 2) {
                t1 = 1; t2 = -1;
            }
            break;
        case Biome.TUNDRA:
            if (roll === 0) {
                t0 = 1;
            } else if (roll === 1) {
                t2 = -1;
            }
            break;
        case Biome.ICE:
            if (roll === 0) {
                t1 = 1; t2 = 1;
            }
            break;
        case Biome.OCEAN:
            if (roll === 0) {
                t0 = 1; t1 = 1;
            } else if (roll === 1) {
                t2 = -1; t3 = -1;
            } else if (roll === 2) {
                t1 = 1;
            }
            break;
        default:
            break;
    }

    putPixel(data, offset, palette, tone, t0);
    putPixel(data, offset + 4, palette, tone, t1);
    putPixel(data, offset + stride, palette, tone, t2);
    putPixel(data, offset + stride + 4, palette, tone, t3);
}

function putPixel(
    data: Uint8ClampedArray,
    offset: number,
    palette: Palette,
    shade: number,
    tone: number,
): void {
    const target = tone > 0 ? palette.light : tone < 0 ? palette.dark : palette.base;
    const blend = Math.abs(tone);

    for (let channel = 0; channel < 3; channel++) {
        const value = (palette.base[channel] + (target[channel] - palette.base[channel]) * blend) * shade;
        data[offset + channel] = value < 0 ? 0 : value > 255 ? 255 : value;
    }
    data[offset + 3] = 255;
}

/** Season grade plus snow cover, resolved once per province. */
function sitePalette(season: number, snow: number): readonly Palette[] {
    const snowMix = snow >= 2 ? 0.78 : snow === 1 ? 0.42 : 0;

    return BASE_PALETTE.map((palette) => ({
        base: snowTint(gradeColor(palette.base, season), snowMix),
        light: snowTint(gradeColor(palette.light, season), snowMix),
        dark: snowTint(gradeColor(palette.dark, season), snowMix),
    }));
}

function snowTint(rgb: Rgb, amount: number): Rgb {
    if (amount <= 0) return rgb;
    const snow: Rgb = [244, 250, 255];

    return mix(rgb, snow, amount);
}

function mix(a: Rgb, b: Rgb, amount: number): Rgb {
    return [
        a[0] + (b[0] - a[0]) * amount,
        a[1] + (b[1] - a[1]) * amount,
        a[2] + (b[2] - a[2]) * amount,
    ];
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

type ScatterColor = readonly [number, number, number];

const TRUNK: ScatterColor = [86, 62, 41];
const CANOPY: ScatterColor = [72, 112, 60];
const CANOPY_DARK: ScatterColor = [52, 86, 46];
const CANOPY_LIGHT: ScatterColor = [112, 156, 88];
const ROCK_DARK: ScatterColor = [92, 90, 98];
const ROCK: ScatterColor = [128, 126, 132];
const ROCK_LIGHT: ScatterColor = [166, 164, 170];
const CROP: ScatterColor = [186, 174, 104];
const CROP_DARK: ScatterColor = [142, 128, 72];
const REED: ScatterColor = [96, 118, 70];
const REED_LIGHT: ScatterColor = [140, 160, 96];
const ICE_LIGHT: ScatterColor = [232, 244, 252];
const SAND_TUFT: ScatterColor = [168, 140, 96];

/** Chance per tile that a scatter prop appears, before clustering and border inset. */
const SCATTER_CHANCE: readonly number[] = (() => {
    const chance = new Array<number>(BIOME_VALUES.length).fill(0);
    chance[Biome.FOREST] = 0.1;
    chance[Biome.MARSH] = 0.055;
    chance[Biome.HILLS] = 0.03;
    chance[Biome.MOUNTAINS] = 0.022;
    chance[Biome.PLAINS] = 0.022;
    chance[Biome.TUNDRA] = 0.02;
    chance[Biome.DESERT] = 0.012;
    chance[Biome.BARE] = 0.014;
    chance[Biome.BEACH] = 0.008;
    chance[Biome.ICE] = 0.006;
    return chance;
})();

/**
 * Deterministic ground scatter: trees, rocks, crops and reeds baked into the
 * ground raster. They are flat for now; stage 4 replaces the near ones with
 * billboarded sprite stacks. Density is clustered with value noise so forests
 * have clearings instead of an even sprinkle.
 */
function scatterObjects(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    biomes: Uint8Array,
    cols: number,
    rows: number,
    tx0: number,
    ty0: number,
    polygon: readonly Vec2[],
    seed: number,
    town: TownPlan | null,
): void {
    const plot = (x: number, y: number, color: ScatterColor): void => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const offset = (y * width + x) * 4;
        data[offset] = color[0];
        data[offset + 1] = color[1];
        data[offset + 2] = color[2];
        data[offset + 3] = 255;
    };

    for (let ty = 0; ty < rows; ty++) {
        for (let tx = 0; tx < cols; tx++) {
            const biome = biomes[ty * cols + tx];
            const chance = SCATTER_CHANCE[biome] ?? 0;
            if (chance <= 0) continue;
            const gx = tx0 + tx;
            const gy = ty0 + ty;
            const hash = tileHash(gx, gy, seed ^ 0x2f9d5a1);
            const roll = hash / 4294967296;
            if (roll > chance) continue;
            // Cluster mask: woods alternate with real clearings rather than an
            // even sprinkle of props.
            const cluster = valueNoise(gx * 0.04, gy * 0.04, seed ^ 0x7c31a3);
            if (cluster < 0.34) continue;
            if (roll > chance * (0.4 + cluster)) continue;
            const wx = (tx0 + tx + 0.5) * TILE_WORLD;
            const wy = (ty0 + ty + 0.5) * TILE_WORLD;
            // Keep a rural buffer at the border so no prop is cut in half.
            if (!insideInset(polygon, wx, wy, 1.2)) continue;
            // Buildings, roads and fields own their tiles; no tree grows through
            // a roof. Empty lots inside the town keep their ground cover.
            if (town && townNear(town, gx, gy)) continue;

            const px = tx * TILE_PX;
            const py = ty * TILE_PX + 1;
            const variant = (hash >>> 20) & 3;
            switch (biome) {
                case Biome.FOREST:
                case Biome.TUNDRA:
                    drawTree(plot, px, py, variant);
                    break;
                case Biome.PLAINS:
                    if (variant === 0) drawCrop(plot, px, py);
                    else drawTree(plot, px, py, variant);
                    break;
                case Biome.HILLS:
                case Biome.MOUNTAINS:
                case Biome.BARE:
                    if (variant === 0) drawRock(plot, px, py);
                    else drawTree(plot, px, py, variant);
                    break;
                case Biome.MARSH:
                    plot(px, py, REED);
                    plot(px, py - 1, REED);
                    plot(px + 1, py - 1, REED_LIGHT);
                    break;
                case Biome.DESERT:
                case Biome.BEACH:
                    plot(px, py, SAND_TUFT);
                    plot(px, py - 1, SAND_TUFT);
                    break;
                case Biome.ICE:
                    plot(px, py, ICE_LIGHT);
                    plot(px + 1, py - 1, ICE_LIGHT);
                    break;
                default:
                    break;
            }
        }
    }
}

function drawTree(
    plot: (x: number, y: number, color: ScatterColor) => void,
    px: number,
    py: number,
    variant: number,
): void {
    plot(px, py, TRUNK);
    plot(px, py - 1, TRUNK);
    if (variant === 0) {
        // Broadleaf: a 3-wide crown with a lit top-left.
        plot(px - 1, py - 3, CANOPY_DARK);
        plot(px, py - 3, CANOPY);
        plot(px + 1, py - 3, CANOPY_DARK);
        plot(px - 1, py - 4, CANOPY);
        plot(px, py - 4, CANOPY_LIGHT);
        plot(px + 1, py - 4, CANOPY_DARK);
        plot(px, py - 5, CANOPY_LIGHT);
        plot(px - 1, py - 2, CANOPY_DARK);
        plot(px + 1, py - 2, CANOPY);
    } else {
        // Conifer: narrow, dark, one row taller.
        plot(px, py - 2, CANOPY_DARK);
        plot(px - 1, py - 3, CANOPY_DARK);
        plot(px, py - 3, CANOPY);
        plot(px + 1, py - 3, CANOPY_DARK);
        plot(px, py - 4, CANOPY);
        plot(px, py - 5, CANOPY_LIGHT);
    }
}

function drawRock(
    plot: (x: number, y: number, color: ScatterColor) => void,
    px: number,
    py: number,
): void {
    plot(px - 1, py, ROCK_DARK);
    plot(px, py, ROCK_DARK);
    plot(px + 1, py, ROCK_DARK);
    plot(px - 1, py - 1, ROCK_LIGHT);
    plot(px, py - 1, ROCK);
    plot(px + 1, py - 1, ROCK);
    plot(px, py - 2, ROCK_LIGHT);
}

function drawCrop(
    plot: (x: number, y: number, color: ScatterColor) => void,
    px: number,
    py: number,
): void {
    for (let dx = -1; dx <= 3; dx++) {
        plot(px + dx, py, CROP);
        plot(px + dx, py - 1, (dx & 1) === 0 ? CROP : CROP_DARK);
    }
}

// ---- town paint ----

/** True when any tile in the 3x3 neighbourhood is town-owned. */
function townNear(town: TownPlan, tx: number, ty: number): boolean {
    for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
            if (townTileAt(town, tx + ox, ty + oy) !== TOWN_NONE) return true;
        }
    }

    return false;
}

const ROAD_BASE: Rgb = [180, 162, 134];
const ROAD_DARK: Rgb = [148, 130, 104];
const ROAD_LIGHT: Rgb = [202, 186, 158];
const PLAZA_LIGHT: Rgb = [192, 184, 168];
const PLAZA_DARK: Rgb = [162, 154, 138];
const ROOF_SLATE: Rgb = [96, 100, 108];
const ROOF_SLATE_LIGHT: Rgb = [122, 126, 134];
const ROOF_BRICK: Rgb = [122, 86, 72];
const ROOF_BRICK_LIGHT: Rgb = [150, 110, 94];
const ROOF_THATCH: Rgb = [132, 112, 78];
const ROOF_THATCH_LIGHT: Rgb = [158, 138, 100];
const ROOF_CIVIC: Rgb = [130, 88, 78];
const ROOF_CIVIC_LIGHT: Rgb = [158, 114, 100];
const FACTORY_BASE: Rgb = [118, 118, 112];
const FACTORY_LIGHT: Rgb = [146, 146, 138];
const BARN_ROOF: Rgb = [148, 56, 46];
const BARN_ROOF_LIGHT: Rgb = [184, 84, 68];
const BARN_WALL: Rgb = [166, 76, 60];
const BARN_TRIM: Rgb = [234, 228, 212];
const SILO_BASE: Rgb = [174, 172, 162];
const SILO_LIGHT: Rgb = [206, 204, 192];
const CHIMNEY: Rgb = [78, 58, 48];
const WINDOW: Rgb = [226, 208, 158];
const FIELD_LIGHT: Rgb = [176, 164, 104];
const FIELD_MID: Rgb = [150, 140, 84];
const FIELD_DARK: Rgb = [120, 110, 64];
const PLOT_EDGE: Rgb = [104, 92, 58];
const YARD_LIGHT: Rgb = [158, 146, 118];
const YARD_BASE: Rgb = [144, 134, 108];
const YARD_DARK: Rgb = [126, 116, 94];
const LOT_BASE: Rgb = [164, 154, 134];
const LOT_EDGE: Rgb = [126, 118, 100];
const LOT_SPECK: Rgb = [186, 176, 156];
const LOT_WEED: Rgb = [108, 128, 78];
const PARK_BASE: Rgb = [92, 122, 72];
const PARK_LIGHT: Rgb = [112, 142, 86];
const TOWN_SHADOW: Rgb = [30, 34, 30];

/**
 * Paint a planned town over the finished ground. Everything is flat, top-down
 * art baked into the raster — no province-mode sprite stacks are reused here,
 * so a town keeps its own scale at 12× instead of being a magnified badge.
 */
function paintTown(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    tx0: number,
    ty0: number,
    rasterCols: number,
    rasterRows: number,
    biomes: Uint8Array,
    town: TownPlan | null,
    snow: number,
): void {
    if (!town) return;
    const snowAmount = snow >= 2 ? 0.55 : snow === 1 ? 0.28 : 0;
    const winter = (color: Rgb): Rgb => snowAmount > 0 ? mix(color, [236, 242, 248], snowAmount) : color;
    // Homesteads (ordinary provinces with a paid farm/factory) have no streets;
    // they also get no packed-earth yard, so the province stays open country.
    const isHomestead = !town.tiles.some((tile) => tile === TOWN_ROAD);
    const modern = town.style === "modern";
    const rural = town.style === "rural";
    const roadBase = winter(modern ? [156, 160, 166] : ROAD_BASE);
    const roadDark = winter(modern ? [122, 126, 132] : ROAD_DARK);
    const roadLight = winter(modern ? [184, 188, 194] : ROAD_LIGHT);
    const plazaLight = winter(modern ? [190, 194, 200] : PLAZA_LIGHT);
    const plazaDark = winter(modern ? [156, 160, 168] : PLAZA_DARK);
    const roofA = winter(modern ? [96, 108, 122] : rural ? [126, 92, 72] : ROOF_SLATE);
    const roofALight = winter(modern ? [132, 146, 162] : rural ? [156, 120, 98] : ROOF_SLATE_LIGHT);
    const roofB = winter(modern ? [82, 116, 140] : rural ? [118, 102, 74] : ROOF_BRICK);
    const roofBLight = winter(modern ? [118, 150, 174] : rural ? [148, 132, 100] : ROOF_BRICK_LIGHT);
    const roofC = winter(modern ? [108, 116, 124] : rural ? [140, 112, 82] : ROOF_THATCH);
    const roofCLight = winter(modern ? [140, 150, 160] : rural ? [168, 140, 106] : ROOF_THATCH_LIGHT);
    const civic = winter(modern ? [92, 108, 128] : ROOF_CIVIC);
    const civicLight = winter(modern ? [130, 150, 172] : ROOF_CIVIC_LIGHT);
    const factory = winter(modern ? [108, 114, 120] : FACTORY_BASE);
    const factoryLight = winter(modern ? [140, 148, 154] : FACTORY_LIGHT);
    const barnRoof = winter(BARN_ROOF);
    const barnRoofLight = winter(BARN_ROOF_LIGHT);
    const barnWall = winter(BARN_WALL);
    const barnTrim = winter(BARN_TRIM);
    const siloBase = winter(SILO_BASE);
    const siloLight = winter(SILO_LIGHT);
    const fieldLight = winter(FIELD_LIGHT);
    const fieldMid = winter(FIELD_MID);
    const fieldDark = winter(FIELD_DARK);
    const plotEdge = winter(PLOT_EDGE);
    const lotBase = winter(LOT_BASE);
    const lotEdge = winter(LOT_EDGE);
    const lotSpeck = winter(LOT_SPECK);
    const lotWeed = winter(LOT_WEED);
    const parkBase = winter(PARK_BASE);
    const parkLight = winter(PARK_LIGHT);

    const offX = town.tx0 - tx0;
    const offY = town.ty0 - ty0;
    const centerX = (town.cols - 1) / 2;
    const centerY = (town.rows - 1) / 2;
    const townRadius = Math.min(centerX, centerY);
    const put = (x: number, y: number, color: Rgb): void => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const offset = (y * width + x) * 4;
        data[offset] = color[0];
        data[offset + 1] = color[1];
        data[offset + 2] = color[2];
        data[offset + 3] = 255;
    };
    const shade = (x: number, y: number): void => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const offset = (y * width + x) * 4;
        for (let i = 0; i < 3; i++) {
            data[offset + i] += (TOWN_SHADOW[i] - data[offset + i]) * 0.32;
        }
    };
    const kindAt = (lx: number, ly: number): number => {
        if (lx < 0 || ly < 0 || lx >= town.cols || ly >= town.rows) return TOWN_NONE;

        return town.tiles[ly * town.cols + lx];
    };

    // Pass 1: contact shadows on the ground to the right and below buildings.
    for (let ly = 0; ly < town.rows; ly++) {
        for (let lx = 0; lx < town.cols; lx++) {
            const kind = kindAt(lx, ly);
            if (kind !== TOWN_HOUSE && kind !== TOWN_FACTORY && kind !== TOWN_CIVIC && kind !== TOWN_BARN && kind !== TOWN_SILO) continue;
            const px = (offX + lx) * TILE_PX;
            const py = (offY + ly) * TILE_PX;
            if (kindAt(lx + 1, ly) !== kind) {
                shade(px + 2, py);
                shade(px + 2, py + 1);
            }
            if (kindAt(lx, ly + 1) !== kind) {
                shade(px, py + 2);
                shade(px + 1, py + 2);
            }
        }
    }

    // Pass 2: roads, plots and buildings. Buildings are flat blocks; a 1 px
    // outline marks their footprint and a lighter rim fakes the sunlit edge.
    for (let ly = 0; ly < town.rows; ly++) {
        for (let lx = 0; lx < town.cols; lx++) {
            const rx = offX + lx;
            const ry = offY + ly;
            if (rx < 0 || ry < 0 || rx >= rasterCols || ry >= rasterRows) continue;
            const biome = biomes[ry * rasterCols + rx];
            if (biome === Biome.OCEAN || biome === Biome.LAKE) continue;
            const px = rx * TILE_PX;
            const py = ry * TILE_PX;
            const kind = kindAt(lx, ly);
            if (kind === TOWN_NONE) {
                // Homesteads have no packed yard; keep ordinary terrain between
                // the lone farm/factory and its surroundings.
                if (isHomestead) continue;
                // Inside the urban core, bare grass reads as holes between
                // houses. Packed earth with a few surviving grass patches ties
                // the settlement together without paving the whole province.
                const dx = lx - centerX;
                const dy = ly - centerY;
                if (dx * dx + dy * dy > townRadius * townRadius * 0.35 * 0.35) continue;
                const hash = ((lx * 73856093) ^ (ly * 19349663)) >>> 0;
                if ((hash & 3) === 0) continue;
                const tone = (hash >>> 2) & 3;
                const base = tone === 0 ? YARD_LIGHT : tone === 1 ? YARD_BASE : YARD_DARK;
                put(px, py, base);
                put(px + 1, py, base);
                put(px, py + 1, base);
                put(px + 1, py + 1, tone === 2 ? YARD_DARK : YARD_BASE);
                continue;
            }

            switch (kind) {
                case TOWN_ROAD: {
                    const jitter = (lx * 7 + ly * 11) & 3;
                    const base = jitter === 0 ? roadLight : roadBase;
                    put(px, py, base);
                    put(px + 1, py, base);
                    put(px, py + 1, jitter === 1 ? roadDark : base);
                    put(px + 1, py + 1, base);
                    const above = kindAt(lx, ly - 1);
                    if (above !== TOWN_ROAD && above !== TOWN_PLAZA) {
                        put(px, py, roadDark);
                        put(px + 1, py, roadDark);
                    }
                    break;
                }
                case TOWN_PLAZA: {
                    const light = ((lx + ly) & 1) === 0;
                    put(px, py, light ? plazaLight : plazaDark);
                    put(px + 1, py, plazaDark);
                    put(px, py + 1, plazaDark);
                    put(px + 1, py + 1, light ? plazaLight : plazaDark);
                    break;
                }
                case TOWN_FIELD: {
                    put(px, py, (lx & 1) === 0 ? fieldLight : fieldDark);
                    put(px, py + 1, fieldMid);
                    put(px + 1, py, fieldMid);
                    put(px + 1, py + 1, (lx & 1) === 0 ? fieldDark : fieldLight);
                    if (kindAt(lx, ly - 1) !== TOWN_FIELD) {
                        put(px, py, plotEdge);
                        put(px + 1, py, plotEdge);
                    }
                    if (kindAt(lx - 1, ly) !== TOWN_FIELD) put(px, py, plotEdge);
                    break;
                }
                case TOWN_LOT: {
                    const hash = ((lx * 73856093) ^ (ly * 19349663)) >>> 0;
                    const base = (hash & 7) === 0 ? lotSpeck : lotBase;
                    put(px, py, base);
                    put(px + 1, py, base);
                    put(px, py + 1, base);
                    put(px + 1, py + 1, (hash & 3) === 0 ? lotSpeck : base);
                    // A low kerb marks the plot; weeds creep into empty corners.
                    if (kindAt(lx, ly + 1) !== TOWN_LOT) {
                        put(px, py + 1, lotEdge);
                        put(px + 1, py + 1, lotEdge);
                    }
                    if (kindAt(lx + 1, ly) !== TOWN_LOT) put(px + 1, py + 1, lotEdge);
                    if ((hash >>> 6) % 11 === 0) put(px, py, lotWeed);
                    break;
                }
                case TOWN_HOUSE: {
                    // Every tile of one building shares its anchor, so the roof
                    // colour and outline belong to the house, not to the tile.
                    let ax = lx;
                    while (kindAt(ax - 1, ly) === TOWN_HOUSE) ax--;
                    let ay = ly;
                    while (kindAt(lx, ay - 1) === TOWN_HOUSE) ay--;
                    const variant = (ax * 7 + ay * 13) & 3;
                    const roof = variant === 1 ? roofB : variant === 2 ? roofC : roofA;
                    const rim = variant === 1 ? roofBLight : variant === 2 ? roofCLight : roofALight;
                    const edge = mix(roof, [24, 24, 24], 0.4);
                    put(px, py, roof);
                    put(px + 1, py, roof);
                    put(px, py + 1, roof);
                    put(px + 1, py + 1, roof);
                    if (kindAt(lx - 1, ly) !== TOWN_HOUSE) {
                        put(px, py, edge);
                        put(px, py + 1, edge);
                    }
                    if (kindAt(lx + 1, ly) !== TOWN_HOUSE) {
                        put(px + 1, py, edge);
                        put(px + 1, py + 1, edge);
                    }
                    if (kindAt(lx, ly - 1) !== TOWN_HOUSE) {
                        put(px, py, rim);
                        put(px + 1, py, rim);
                    }
                    if (kindAt(lx, ly + 1) !== TOWN_HOUSE) {
                        put(px, py + 1, edge);
                        put(px + 1, py + 1, edge);
                    }
                    if (kindAt(lx, ly - 1) !== TOWN_HOUSE && ((ax + lx) & 1) === 0) {
                        put(px + 1, py + 1, WINDOW);
                    }
                    break;
                }
                case TOWN_FACTORY: {
                    const edge = mix(factory, [24, 24, 24], 0.45);
                    put(px, py, factory);
                    put(px + 1, py, factory);
                    put(px, py + 1, factory);
                    put(px + 1, py + 1, factory);
                    if (kindAt(lx, ly - 1) !== TOWN_FACTORY) {
                        put(px, py, factoryLight);
                        put(px + 1, py, factoryLight);
                    }
                    if (kindAt(lx - 1, ly) !== TOWN_FACTORY) put(px, py + 1, edge);
                    if (kindAt(lx + 1, ly) !== TOWN_FACTORY) put(px + 1, py + 1, edge);
                    if (kindAt(lx, ly + 1) !== TOWN_FACTORY) {
                        put(px, py + 1, edge);
                        put(px + 1, py + 1, edge);
                    }
                    if (kindAt(lx, ly - 1) !== TOWN_FACTORY && (lx + ly) % 3 === 0) {
                        put(px + 1, py, CHIMNEY);
                        put(px + 1, py - 1, CHIMNEY);
                    }
                    break;
                }
                case TOWN_CIVIC: {
                    const edge = mix(civic, [24, 24, 24], 0.4);
                    put(px, py, civic);
                    put(px + 1, py, civic);
                    put(px, py + 1, civic);
                    put(px + 1, py + 1, civic);
                    if (kindAt(lx, ly - 1) !== TOWN_CIVIC) {
                        put(px, py, civicLight);
                        put(px + 1, py, civicLight);
                    }
                    if (kindAt(lx - 1, ly) !== TOWN_CIVIC) put(px, py + 1, edge);
                    if (kindAt(lx + 1, ly) !== TOWN_CIVIC) put(px + 1, py + 1, edge);
                    if (kindAt(lx, ly + 1) !== TOWN_CIVIC) {
                        put(px, py + 1, edge);
                        put(px + 1, py + 1, edge);
                    }
                    break;
                }
                case TOWN_BARN: {
                    const edge = mix(barnWall, [24, 24, 24], 0.42);
                    put(px, py, barnWall);
                    put(px + 1, py, barnWall);
                    put(px, py + 1, barnWall);
                    put(px + 1, py + 1, barnWall);
                    if (kindAt(lx, ly - 1) !== TOWN_BARN) {
                        put(px, py, barnRoof);
                        put(px + 1, py, barnRoofLight);
                    }
                    if (kindAt(lx, ly + 1) !== TOWN_BARN) {
                        put(px, py + 1, edge);
                        put(px + 1, py + 1, edge);
                    }
                    if (kindAt(lx - 1, ly) !== TOWN_BARN) put(px, py + 1, edge);
                    if (kindAt(lx + 1, ly) !== TOWN_BARN) put(px + 1, py + 1, edge);
                    // White cross-bracing on the long side.
                    if ((lx + ly) % 2 === 0 && kindAt(lx, ly - 1) !== TOWN_BARN) put(px, py + 1, barnTrim);
                    break;
                }
                case TOWN_SILO: {
                    put(px, py, siloLight);
                    put(px + 1, py, siloBase);
                    put(px, py + 1, (ly & 1) === 0 ? siloBase : siloLight);
                    put(px + 1, py + 1, siloBase);
                    if (kindAt(lx, ly - 1) !== TOWN_SILO) {
                        put(px, py, mix(siloLight, [255, 255, 255], 0.25));
                        put(px + 1, py, siloLight);
                    }
                    break;
                }
                case TOWN_PARK: {
                    const hash = ((lx * 73856093) ^ (ly * 19349663)) >>> 0;
                    const light = (hash & 1) === 0;
                    put(px, py, light ? parkLight : parkBase);
                    put(px + 1, py, parkBase);
                    put(px, py + 1, parkBase);
                    put(px + 1, py + 1, light ? parkBase : parkLight);
                    break;
                }
                default:
                    break;
            }
        }
    }

    // Pass 3: park canopies go on top of the tile pass so a tree may overhang
    // the neighbouring roof, matching the ground scatter's baked trees.
    for (let ly = 0; ly < town.rows; ly++) {
        for (let lx = 0; lx < town.cols; lx++) {
            if (kindAt(lx, ly) !== TOWN_PARK) continue;
            const rx = offX + lx;
            const ry = offY + ly;
            if (rx < 0 || ry < 0 || rx >= rasterCols || ry >= rasterRows) continue;
            const hash = ((lx * 73856093) ^ (ly * 19349663)) >>> 0;
            // One tree per two park tiles keeps a park from becoming a forest.
            if ((hash >>> 9) % 3 === 0) continue;
            drawTree(put, rx * TILE_PX, ry * TILE_PX + 1, (hash >>> 12) & 3);
        }
    }
}

function pointInPolygon(polygon: readonly Vec2[], x: number, y: number): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i];
        const b = polygon[j];
        if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
            inside = !inside;
        }
    }

    return inside;
}

/** Inside the cell and at least `inset` away from every edge. */
function insideInset(polygon: readonly Vec2[], x: number, y: number, inset: number): boolean {
    if (!pointInPolygon(polygon, x, y)) return false;
    const limit = inset * inset;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        if (distanceSqToSegment(x, y, polygon[j], polygon[i]) < limit) return false;
    }

    return true;
}

function distanceSqToSegment(x: number, y: number, a: Vec2, b: Vec2): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    let t = lengthSq > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / lengthSq : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + dx * t - x;
    const py = a.y + dy * t - y;

    return px * px + py * py;
}

function hexToRgb(hex: string): Rgb {
    const value = Number.parseInt(hex.slice(1), 16);

    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** Deterministic per-tile noise; no `Math.random()` anywhere in map content. */
function tileHash(x: number, y: number, seed: number): number {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);

    return (h ^ (h >>> 16)) >>> 0;
}

/** Smooth value noise in [0, 1) on the tile grid, for coherent ground mottling. */
function valueNoise(x: number, y: number, seed: number): number {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = lattice(x0, y0, seed);
    const b = lattice(x0 + 1, y0, seed);
    const c = lattice(x0, y0 + 1, seed);
    const d = lattice(x0 + 1, y0 + 1, seed);
    const top = a + (b - a) * u;
    const bottom = c + (d - c) * u;

    return top + (bottom - top) * v;
}

function lattice(x: number, y: number, seed: number): number {
    return tileHash(x, y, seed) / 4294967296;
}
