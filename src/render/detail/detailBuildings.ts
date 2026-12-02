/**
 * 2.5D building billboards for the province detail layer.
 *
 * Towns are planned as flat tile grids; this module turns the tall parts into
 * small pre-baked sprites drawn over the ground every frame. Each sprite is a
 * simple sprite-stacking extrusion: repeated floor slices plus a roof cap,
 * stretched by `1/tilt` at draw time to give a fake-3D height cue.
 *
 * The pixel painter is DOM-free (`paintBuildingSprite`), so tests and previews
 * can inspect a building without a canvas. The atlas itself is lazy: it is only
 * created in the browser, never at import time.
 */

import { TILE_PX, TILE_WORLD } from "./detailGrid.ts";
import type { TownBuilding, TownPlan, TownStyle } from "./detailTown.ts";

/** Raster pixels of wall per storey in the sprite-stacking extrusion. */
const FLOOR_PX = 2;
const MAX_FLOORS = 14;

export interface BuildingSpriteData {
    readonly width: number;
    readonly height: number;
    /** RGBA, transparent outside the silhouette. */
    readonly data: Uint8ClampedArray;
}

interface BuildingSprite {
    readonly canvas: HTMLCanvasElement;
    readonly width: number;
    readonly height: number;
}

const sprites = new Map<string, BuildingSprite>();

type Rgb = readonly [number, number, number];

interface StylePalette {
    readonly roofs: readonly Rgb[];
    readonly roofLights: readonly Rgb[];
    readonly walls: readonly Rgb[];
    readonly accent: Rgb;
    readonly glass: Rgb;
    readonly glassLit: Rgb;
    readonly factoryRoof: Rgb;
    readonly factoryRoofLight: Rgb;
    readonly factoryWall: Rgb;
    readonly civicRoof: Rgb;
    readonly civicRoofLight: Rgb;
    readonly civicWall: Rgb;
}

const PALETTES: Readonly<Record<TownStyle, StylePalette>> = {
    rural: {
        roofs: [[126, 92, 72], [118, 102, 74], [140, 110, 84]],
        roofLights: [[156, 120, 98], [148, 132, 100], [170, 138, 108]],
        walls: [[168, 150, 126], [156, 136, 112], [176, 158, 132]],
        accent: [96, 78, 62],
        glass: [74, 82, 74],
        glassLit: [226, 208, 158],
        factoryRoof: [112, 108, 100],
        factoryRoofLight: [142, 138, 128],
        factoryWall: [132, 128, 118],
        civicRoof: [128, 86, 74],
        civicRoofLight: [158, 114, 98],
        civicWall: [170, 156, 136],
    },
    wartime: {
        roofs: [[88, 92, 98], [102, 86, 76], [112, 104, 88]],
        roofLights: [[118, 122, 128], [132, 114, 102], [140, 132, 114]],
        walls: [[146, 142, 134], [160, 126, 106], [168, 156, 136]],
        accent: [70, 68, 66],
        glass: [64, 72, 82],
        glassLit: [228, 210, 160],
        factoryRoof: [110, 112, 108],
        factoryRoofLight: [142, 144, 138],
        factoryWall: [134, 134, 128],
        civicRoof: [120, 84, 76],
        civicRoofLight: [152, 112, 100],
        civicWall: [166, 154, 138],
    },
    modern: {
        roofs: [[86, 96, 110], [74, 102, 126], [96, 104, 112]],
        roofLights: [[124, 136, 152], [112, 142, 166], [132, 142, 152]],
        walls: [[168, 176, 184], [146, 162, 176], [182, 188, 194]],
        accent: [58, 72, 88],
        glass: [88, 126, 156],
        glassLit: [170, 224, 255],
        factoryRoof: [98, 104, 108],
        factoryRoofLight: [136, 144, 150],
        factoryWall: [124, 132, 138],
        civicRoof: [92, 108, 128],
        civicRoofLight: [130, 150, 172],
        civicWall: [176, 184, 192],
    },
};

const WALL_DARK: Rgb = [52, 52, 56];
const FACTORY_CHIMNEY: Rgb = [92, 66, 56];
const BARN_ROOF: Rgb = [142, 54, 44];
const BARN_ROOF_LIGHT: Rgb = [182, 82, 66];
const BARN_WALL: Rgb = [166, 76, 60];
const BARN_TRIM: Rgb = [234, 228, 212];
const SILO_ROOF: Rgb = [188, 186, 174];
const SILO_ROOF_LIGHT: Rgb = [216, 214, 202];
const SILO_WALL: Rgb = [174, 172, 162];
const SILO_BAND: Rgb = [204, 202, 190];
const SNOW: Rgb = [236, 242, 248];

function mix(a: Rgb, b: Rgb, amount: number): Rgb {
    return [
        a[0] + (b[0] - a[0]) * amount,
        a[1] + (b[1] - a[1]) * amount,
        a[2] + (b[2] - a[2]) * amount,
    ];
}

function hash32(a: number, b: number): number {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ (b | 0);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;

    return h >>> 0;
}

function paletteFor(building: TownBuilding): StylePalette {
    return PALETTES[building.style] ?? PALETTES.wartime;
}

/** Paint one building sprite into a standalone RGBA buffer. */
export function paintBuildingSprite(building: TownBuilding, snow: number): BuildingSpriteData {
    const pw = Math.max(2, building.w * TILE_PX);
    const ph = Math.max(2, building.h * TILE_PX);
    const floors = Math.max(1, Math.min(MAX_FLOORS, Math.round(building.floors)));
    const wallH = floors * FLOOR_PX;
    const chimney = building.kind === "factory" ? 4 : 0;
    const setback = building.kind === "house" && floors >= 6 && pw >= 6 ? 1 : 0;
    const width = pw + 2;
    const height = ph + wallH + chimney + 3;
    const data = new Uint8ClampedArray(width * height * 4);
    const variant = ((building.variant % 3) + 3) % 3;
    const winter = snow >= 2 ? 0.55 : snow === 1 ? 0.28 : 0;
    const pal = paletteFor(building);
    const modern = building.style === "modern";
    const isBarn = building.kind === "barn";
    const isSilo = building.kind === "silo";

    const baseRoof = isBarn ? BARN_ROOF
        : isSilo ? SILO_ROOF
        : building.kind === "factory" ? pal.factoryRoof
        : building.kind === "civic" ? pal.civicRoof : pal.roofs[variant];
    const baseRoofLight = isBarn ? BARN_ROOF_LIGHT
        : isSilo ? SILO_ROOF_LIGHT
        : building.kind === "factory" ? pal.factoryRoofLight
        : building.kind === "civic" ? pal.civicRoofLight : pal.roofLights[variant];
    const baseWall = isBarn ? BARN_WALL
        : isSilo ? SILO_WALL
        : building.kind === "factory" ? pal.factoryWall
        : building.kind === "civic" ? pal.civicWall : pal.walls[variant];
    const roof = winter > 0 ? mix(baseRoof, SNOW, winter) : baseRoof;
    const roofLight = winter > 0 ? mix(baseRoofLight, SNOW, winter) : baseRoofLight;
    const wall = winter > 0 ? mix(baseWall, SNOW, winter * 0.45) : baseWall;
    const dark = mix(wall, WALL_DARK, modern ? 0.45 : 0.55);
    const outline = mix(wall, WALL_DARK, 0.72);

    const fill = (x: number, y: number, w: number, h: number, color: Rgb): void => {
        const x0 = Math.max(0, Math.floor(x));
        const y0 = Math.max(0, Math.floor(y));
        const x1 = Math.min(width, Math.floor(x + w));
        const y1 = Math.min(height, Math.floor(y + h));
        for (let py = y0; py < y1; py++) {
            for (let px = x0; px < x1; px++) {
                const offset = (py * width + px) * 4;
                data[offset] = color[0];
                data[offset + 1] = color[1];
                data[offset + 2] = color[2];
                data[offset + 3] = 255;
            }
        }
    };

    const roofY = chimney + 1;
    const wallY = roofY + ph;

    // Outline/silhouette first, so stacked floors read as one mass.
    fill(0, roofY - 1, pw + 2, ph + wallH + 2, outline);
    fill(1, wallY, pw, wallH, wall);

    // Sprite-stacking floors: each storey is a thin slice with its own edge.
    const seed = hash32(building.tx * 131 + building.ty * 17, floors * 97 + variant);
    for (let floor = 0; floor < floors; floor++) {
        const y = wallY + wallH - (floor + 1) * FLOOR_PX;
        const inset = setback > 0 && floor >= Math.floor(floors * 0.65) ? setback : 0;
        const fx = 1 + inset;
        const fw = Math.max(1, pw - inset * 2);
        const floorShade = mix(wall, dark, modern ? 0.08 + (floor / Math.max(1, floors)) * 0.12 : 0.04);
        fill(fx, y, fw, FLOOR_PX, floorShade);
        // Top edge highlight for the slice.
        fill(fx, y, fw, 1, mix(floorShade, roofLight, modern ? 0.18 : 0.1));
        // Bottom edge shadow gives the slice depth.
        fill(fx, y + FLOOR_PX - 1, fw, 1, mix(floorShade, WALL_DARK, 0.28));

        if (building.kind === "house") {
            // Windows: modern towers get glass strips, older styles get sparse windows.
            const step = modern && floors >= 4 ? 1 : 2;
            for (let x = fx + 1; x < fx + fw - 1; x += step) {
                const lit = ((seed >>> (floor * 5 + x)) & 15) === 0;
                const glass = lit ? pal.glassLit : pal.glass;
                if (modern && floors >= 5) {
                    fill(x, y, 1, 1, mix(glass, floorShade, 0.15));
                } else if (((seed >>> (floor * 3 + x)) & 3) !== 0) {
                    fill(x, y, 1, 1, glass);
                }
            }
        } else if (building.kind === "factory") {
            // Industrial bands / loading doors.
            if (floor === 0) fill(fx + Math.floor(fw / 2) - 1, y, 2, FLOOR_PX, mix(WALL_DARK, pal.accent, 0.2));
            if (floor % 2 === 0) fill(fx, y, fw, 1, mix(floorShade, WALL_DARK, 0.15));
        } else if (isBarn) {
            // Plain red board-and-batten walls; the white trim is added after
            // the wall pass so it reads as one continuous frame.
            if (floor === 0) fill(fx, y + FLOOR_PX - 1, fw, 1, mix(BARN_TRIM, floorShade, 0.2));
        } else if (isSilo) {
            // Corrugated metal bands every other storey.
            if (floor % 2 === 0) fill(fx, y, fw, 1, SILO_BAND);
        } else {
            // Civic: columns/windows with warm light.
            if (xVisible(fx, fw) && ((seed >>> floor) & 1) === 0) fill(fx + 1, y, 1, 1, pal.glassLit);
        }
    }

    // Roof cap as the top sprite slice.
    fill(1, roofY, pw, ph, roof);
    fill(1, roofY, pw, 1, roofLight);
    fill(1, roofY + ph - 1, pw, 1, mix(roof, WALL_DARK, 0.35));
    fill(1, roofY, 1, ph, mix(roof, WALL_DARK, 0.2));
    fill(pw, roofY, 1, ph, mix(roof, WALL_DARK, 0.28));
    if (isBarn) {
        // White trim along the gable and eaves, plus a big sliding door.
        fill(1, roofY, pw, 1, BARN_TRIM);
        fill(1, wallY, pw, 1, BARN_TRIM);
        const doorW = Math.max(2, Math.floor(pw / 2));
        fill(1 + Math.floor((pw - doorW) / 2), wallY + wallH - 2, doorW, 2, mix(BARN_WALL, WALL_DARK, 0.55));
        fill(1 + Math.floor((pw - doorW) / 2), wallY + wallH - 2, 1, 2, BARN_TRIM);
    } else if (isSilo) {
        fill(2, roofY + 1, Math.max(1, pw - 2), 1, SILO_ROOF_LIGHT);
    } else if (modern && floors >= 6) {
        // Modern rooftop mechanical cap.
        fill(2, roofY + 1, Math.max(1, pw - 4), Math.max(1, ph - 2), mix(roof, WALL_DARK, 0.18));
        fill(2, roofY + 1, Math.max(1, pw - 4), 1, mix(roofLight, SNOW, winter * 0.2));
    } else if (building.kind === "factory") {
        for (let x = 2; x < pw; x += 2) fill(x, roofY + 1, 1, Math.max(1, ph - 1), pal.factoryRoofLight);
        fill(pw - 3, 0, 2, roofY + 2, FACTORY_CHIMNEY);
        fill(pw - 3, 0, 2, 1, mix(FACTORY_CHIMNEY, WALL_DARK, 0.5));
    } else if (building.kind === "civic") {
        fill(Math.floor(pw / 2) - 1, roofY - 1, 2, 2, roofLight);
    }

    // Ground door / entrance.
    if (building.kind !== "factory") {
        fill(1 + Math.floor(pw / 2), wallY + wallH - 2, 1, 2, mix(WALL_DARK, pal.accent, 0.25));
    }
    fill(1, wallY + wallH, pw, 1, dark);

    return { width, height, data };
}

function xVisible(fx: number, fw: number): boolean {
    return fw >= 4 && fx >= 0;
}

function buildingSprite(building: TownBuilding, snow: number): BuildingSprite {
    const key = `${building.style}:${building.kind}:${building.w}x${building.h}:${building.floors}:${building.variant}:${snow}`;
    const cached = sprites.get(key);
    if (cached) return cached;
    const sprite = paintBuildingSprite(building, snow);
    const canvas = document.createElement("canvas");
    canvas.width = sprite.width;
    canvas.height = sprite.height;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const image = ctx.createImageData(sprite.width, sprite.height);
    image.data.set(sprite.data);
    ctx.putImageData(image, 0, 0);
    const entry = { canvas, width: sprite.width, height: sprite.height };
    sprites.set(key, entry);

    return entry;
}

export interface BuildingDrawOptions {
    /** Map-plane foreshortening; sprites are stretched by `1 / tilt`. */
    readonly tilt: number;
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
    /** Maximum sprites to draw; the rest stay baked into the raster. */
    readonly budget: number;
    readonly snow: number;
}

/**
 * Draw a town's buildings back to front. Returns how many sprites were drawn so
 * the caller can share one frame budget across provinces.
 */
export function drawTownBuildings(
    ctx: CanvasRenderingContext2D,
    town: TownPlan,
    options: BuildingDrawOptions,
): number {
    const scale = TILE_WORLD / TILE_PX;
    // Small towns can afford a billboard for every house; dense cities keep
    // single-storey roofs baked so the street grid stays readable.
    const drawLow = town.buildings.length <= 60;
    let drawn = 0;
    for (const building of town.buildings) {
        if (drawn >= options.budget) break;
        if (!drawLow && building.kind === "house" && building.floors < 2) continue;
        const x = (building.tx + building.w / 2) * TILE_WORLD;
        const y = (building.ty + building.h) * TILE_WORLD;
        const sprite = buildingSprite(building, options.snow);
        // The sprite is stretched by 1 / tilt, so cull against its screen extent.
        const height = (sprite.height * scale) / Math.max(0.2, options.tilt);
        if (x < options.minX - 2 || x > options.maxX + 2) continue;
        if (y + height < options.minY || y > options.maxY + 2) continue;
        ctx.save();
        ctx.translate(x, y);
        if (options.tilt < 1) ctx.scale(1, 1 / options.tilt);
        ctx.drawImage(sprite.canvas, -sprite.width * scale / 2, -(sprite.height * scale), sprite.width * scale, sprite.height * scale);
        ctx.restore();
        drawn++;
    }

    return drawn;
}
