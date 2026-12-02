/**
 * Deterministic town layout for the province detail layer.
 *
 * The shape follows `docs/sample/SAMPLE_DETAIL_CITY_2.html`: a central street
 * grid for larger cities, branching radial roads that carry buildings into the
 * countryside, and small satellite villages with their own crossroads. Every
 * choice comes from an `LCGRandom` seeded by `(world seed, site, revision)`, so
 * rebuilding a town after a reload is byte-identical.
 *
 * The plan is decorative only. Gameplay keeps reading the Voronoi cell, and the
 * plan is never serialized — the same province regenerates identically after a
 * reload because `revision` is derived from saved province state.
 */

import { LCGRandom } from "../../common/random/LCGRandom.ts";
import type { RegionType } from "../../game/regionType.ts";
import type { Vec2 } from "../../game/terrain/voronoi";
import type { Province } from "../../game/types/entities.ts";
import { TILE_WORLD } from "./detailGrid.ts";

export const TOWN_NONE = 0;
export const TOWN_ROAD = 1;
export const TOWN_HOUSE = 2;
export const TOWN_FIELD = 3;
export const TOWN_FACTORY = 4;
export const TOWN_PLAZA = 5;
export const TOWN_CIVIC = 6;
/** Vacant lot: cleared ground waiting for a building, drawn as gravel. */
export const TOWN_LOT = 7;
/** Pocket park: a tree and a lawn break up dense blocks, purely decorative. */
export const TOWN_PARK = 8;
/** Barn footprint: painted red so the farm reads even when billboards cull. */
export const TOWN_BARN = 9;
/** Silo footprint: painted pale concrete. */
export const TOWN_SILO = 10;

export type TownBuildingKind = "house" | "factory" | "civic" | "barn" | "silo";
/** Visual era: rural masonry, wartime concrete, or post-war modern glass. */
export type TownStyle = "rural" | "wartime" | "modern";

/** One 2.5D building, recorded in global tile coordinates. */
export interface TownBuilding {
    readonly tx: number;
    readonly ty: number;
    readonly w: number;
    readonly h: number;
    readonly kind: TownBuildingKind;
    /** 1 = single storey; cities grow towers near the centre. */
    readonly floors: number;
    /** Roof colour variant, stable per footprint. */
    readonly variant: number;
    /** Visual style selected from province form/capital status. */
    readonly style: TownStyle;
}

export interface TownPlan {
    /** Global tile coordinate of the plan's top-left corner. */
    readonly tx0: number;
    readonly ty0: number;
    readonly cols: number;
    readonly rows: number;
    /** Row-major tile kinds; see the TOWN_* constants above. */
    readonly tiles: Uint8Array;
    /** Billboards drawn over the baked ground, back to front. */
    readonly buildings: readonly TownBuilding[];
    /** Overall visual style, used by raster and billboard passes. */
    readonly style: TownStyle;
}

export interface TownOptions {
    readonly site: number;
    readonly seed: number;
    /** Settlement centre in world pixels (the Voronoi centroid). */
    readonly center: Vec2;
    /** Cell polygon in the same frame as `center`. */
    readonly polygon: readonly Vec2[];
    readonly region: RegionType | null;
    readonly population: number;
    readonly hasFarm: boolean;
    readonly hasFactory: boolean;
    readonly capital: boolean;
}

/** Town diameter in logical tiles, before clearance and population trimming. */
const DIAMETERS: Readonly<Record<RegionType, number>> = {
    remoteRural: 15,
    developedRural: 21,
    remoteCity: 29,
    developedCity: 37,
    metropolis: 45,
};

type TownMode = "mixed" | "radial";

interface ModeConfig {
    readonly gridHalf: number;
    readonly curves: number;
    readonly branches: number;
    readonly curve: number;
    readonly fork: number;
    readonly villageN: readonly [number, number];
    readonly vDist: readonly [number, number];
}

/** Road skeleton per form. Sized for a 49 × 49 sample grid. */
const MODE_CONFIG: Readonly<Record<TownMode, ModeConfig>> = {
    mixed: {
        gridHalf: 11,
        curves: 5,
        branches: 7,
        curve: 0.12,
        fork: 0.35,
        villageN: [6, 8],
        vDist: [0.78, 0.95],
    },
    radial: {
        gridHalf: 0,
        curves: 0,
        branches: 10,
        curve: 0.08,
        fork: 0.45,
        villageN: [5, 7],
        vDist: [0.80, 0.95],
    },
};

interface LevelConfig {
    readonly mode: TownMode;
    readonly spare: number;
    readonly urbanR: number;
    readonly towerProb: number;
    readonly block22: number;
    readonly block21: number;
    readonly villageMul: number;
    readonly vRadiusMul: number;
    readonly roadMul: number;
    readonly allowTower: boolean;
    readonly houseOnly: boolean;
    readonly gridHalfMul: number;
    readonly gridHole: number;
    readonly gridGap: number;
    /** Share of urban road frontage left unbuilt so blocks keep breathing room. */
    readonly urbanGap: number;
    /** Chance an empty cell inside the built-up area becomes a pocket park. */
    readonly parkChance: number;
    /** Decorative smallholdings outside the urban radius, even without a farm. */
    readonly farmChance: number;
    /** Decorative industrial compounds in the outer ring. */
    readonly factoryN: number;
    /** Highest storey count in rural settlements; cities use the population formula. */
    readonly ruralFloors: number;
    /** Chance a rural house near the centre grows into a small block. */
    readonly ruralTallChance: number;
}

/** Development tiers copied from the sample generator. */
const LEVEL_CONFIG: Readonly<Record<RegionType, LevelConfig>> = {
    remoteRural: {
        mode: "radial", spare: 0.85, urbanR: 0.25, towerProb: 0, block22: 0, block21: 0,
        villageMul: 1.3, vRadiusMul: 0.8, roadMul: 0.7, allowTower: false, houseOnly: true,
        gridHalfMul: 0.3, gridHole: 0.55, gridGap: 5,
        urbanGap: 0, parkChance: 0.02, farmChance: 0.12, factoryN: 0,
        ruralFloors: 3, ruralTallChance: 0.25,
    },
    developedRural: {
        mode: "radial", spare: 0.6, urbanR: 0.35, towerProb: 0.05, block22: 0, block21: 0.1,
        villageMul: 1, vRadiusMul: 1.1, roadMul: 0.85, allowTower: false, houseOnly: false,
        gridHalfMul: 0.55, gridHole: 0.3, gridGap: 4,
        urbanGap: 0.02, parkChance: 0.03, farmChance: 0.14, factoryN: 0,
        ruralFloors: 4, ruralTallChance: 0.14,
    },
    remoteCity: {
        mode: "radial", spare: 0.28, urbanR: 0.55, towerProb: 0.35, block22: 0.2, block21: 0.18,
        villageMul: 0.7, vRadiusMul: 1, roadMul: 1, allowTower: true, houseOnly: false,
        gridHalfMul: 1, gridHole: 0.12, gridGap: 3,
        urbanGap: 0.12, parkChance: 0.05, farmChance: 0.12, factoryN: 1,
        ruralFloors: 2, ruralTallChance: 0,
    },
    developedCity: {
        mode: "mixed", spare: 0.1, urbanR: 0.7, towerProb: 0.65, block22: 0.42, block21: 0.28,
        villageMul: 0.4, vRadiusMul: 1, roadMul: 1.15, allowTower: true, houseOnly: false,
        gridHalfMul: 1, gridHole: 0.18, gridGap: 4,
        urbanGap: 0.3, parkChance: 0.06, farmChance: 0.1, factoryN: 2,
        ruralFloors: 2, ruralTallChance: 0,
    },
    metropolis: {
        mode: "mixed", spare: 0.02, urbanR: 0.85, towerProb: 0.85, block22: 0.55, block21: 0.32,
        villageMul: 0.15, vRadiusMul: 0.8, roadMul: 1.3, allowTower: true, houseOnly: false,
        gridHalfMul: 1, gridHole: 0.15, gridGap: 4,
        urbanGap: 0.38, parkChance: 0.06, farmChance: 0.08, factoryN: 3,
        ruralFloors: 2, ruralTallChance: 0,
    },
};

interface Village {
    readonly x: number;
    readonly y: number;
    readonly r: number;
}

/**
 * Cache/derivation key for one province's town. Owner is deliberately absent:
 * capturing a city must not reroll its streets. Farm and factory change it, so
 * a new building deterministically grows the town and demolishing restores it.
 */
export function townRevisionOf(
    province: Pick<Province, "population" | "isCapital" | "isCity" | "hasSettlement" | "buildings">,
): number {
    return revisionOf(
        province.population,
        province.isCapital,
        province.isCity,
        province.hasSettlement,
        province.buildings.includes("farm"),
        province.buildings.includes("factory"),
    );
}

function revisionOf(
    population: number,
    isCapital: boolean,
    isCity: boolean,
    hasSettlement: boolean,
    hasFarm: boolean,
    hasFactory: boolean,
): number {
    let bits = population & 0xff;
    if (hasFarm) bits |= 1 << 8;
    if (hasFactory) bits |= 1 << 9;
    if (isCapital) bits |= 1 << 10;
    if (isCity) bits |= 1 << 11;
    if (hasSettlement) bits |= 1 << 12;

    return mix32(bits, 0x2f6f4a1);
}

function townStyleOf(region: RegionType, capital: boolean): TownStyle {
    if (capital || region === "metropolis" || region === "developedCity" || region === "remoteCity") return "modern";
    return region === "developedRural" ? "wartime" : "rural";
}

/** Deterministic town plan for one province, or null when it has no settlement. */
export function planTown(options: TownOptions): TownPlan | null {
    const { region, center, polygon, hasFarm, hasFactory, capital, population } = options;
    // A province with a farm or factory but no settlement still gets a small
    // homestead, so the building the player paid for is visible on the map.
    const isHomestead = region === null;
    const shapeRegion = region ?? (hasFarm || hasFactory ? "remoteRural" : null);
    if (!shapeRegion) return null;

    // The square must stay inside the convex Voronoi cell with a rural buffer.
    const clearance = distanceToEdges(center, polygon) / TILE_WORLD;
    // A homestead only needs enough room for its one paid building, so it stays
    // close to a factory lot instead of claiming a whole village square.
    const wantRadius = isHomestead ? 5 : Math.floor(DIAMETERS[shapeRegion] / 2);
    const radius = Math.min(wantRadius, Math.floor(clearance * 0.7));
    if (radius < 4) return null;

    const cols = radius * 2 + 1;
    const rows = cols;
    const tx0 = Math.round(center.x / TILE_WORLD) - radius;
    const ty0 = Math.round(center.y / TILE_WORLD) - radius;
    const tiles = new Uint8Array(cols * rows);
    const isCity = shapeRegion === "remoteCity" || shapeRegion === "developedCity" || shapeRegion === "metropolis";
    const denseCity = shapeRegion === "developedCity" || shapeRegion === "metropolis";
    const revision = revisionOf(population, capital, isCity, true, hasFarm, hasFactory);
    const style = townStyleOf(shapeRegion, capital);
    const rand = new LCGRandom(mix32(
        mix32(options.seed, options.site * 0x9e3779b1),
        revision,
    ));

    // Ragged radial mask so the town fades into the countryside instead of
    // ending on the plan rectangle.
    const shape = new Uint8Array(24);
    const shapeSeed = mix32(options.site ^ options.seed, revision);
    for (let i = 0; i < shape.length; i++) shape[i] = mix32(shapeSeed, i) & 0xff;

    const inside = (lx: number, ly: number): boolean => {
        const wx = (tx0 + lx + 0.5) * TILE_WORLD;
        const wy = (ty0 + ly + 0.5) * TILE_WORLD;
        // Homesteads are a single farm/factory rectangle; only the cell edge
        // constrains them, so the farm stays square and readable.
        return insideInset(polygon, wx, wy, TILE_WORLD) && (isHomestead || insideTownShape(lx, ly, radius, shape));
    };
    const indexAt = (lx: number, ly: number): number => ly * cols + lx;
    const inBounds = (lx: number, ly: number): boolean => lx >= 0 && ly >= 0 && lx < cols && ly < rows;
    const paint = (lx: number, ly: number, kind: number): boolean => {
        if (!inBounds(lx, ly)) return false;
        const index = indexAt(lx, ly);
        if (tiles[index] !== TOWN_NONE && kinds[kind] <= kinds[tiles[index]]) return false;
        if (!inside(lx, ly)) return false;
        tiles[index] = kind;
        return true;
    };

    const cx = radius;
    const cy = radius;
    const level = LEVEL_CONFIG[shapeRegion];
    const mode = MODE_CONFIG[level.mode];
    const villages: Village[] = [];
    const buildings: TownBuilding[] = [];

    const tileAt = (lx: number, ly: number): number => (inBounds(lx, ly) ? tiles[indexAt(lx, ly)] : TOWN_NONE);
    const isRoad = (lx: number, ly: number): boolean => tileAt(lx, ly) === TOWN_ROAD;
    const nearRoad = (lx: number, ly: number, w: number, h: number): boolean => {
        for (let x = lx - 1; x <= lx + w; x++) {
            if (isRoad(x, ly - 1) || isRoad(x, ly + h)) return true;
        }
        for (let y = ly; y < ly + h; y++) {
            if (isRoad(lx - 1, y) || isRoad(lx + w, y)) return true;
        }
        return false;
    };
    const footprintFree = (lx: number, ly: number, w: number, h: number): boolean => {
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
                const x = lx + dx;
                const y = ly + dy;
                if (!inBounds(x, y) || !inside(x, y) || tiles[indexAt(x, y)] !== TOWN_NONE) return false;
            }
        }
        return true;
    };
    const placeBuilding = (lx: number, ly: number, w: number, h: number, kind: TownBuildingKind, floors: number, variant: number): void => {
        const tileKind = kind === "factory" ? TOWN_FACTORY
            : kind === "civic" ? TOWN_CIVIC
            : kind === "barn" ? TOWN_BARN
            : kind === "silo" ? TOWN_SILO
            : TOWN_HOUSE;
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) paint(lx + dx, ly + dy, tileKind);
        }
        buildings.push({ tx: tx0 + lx, ty: ty0 + ly, w, h, kind, floors, variant, style });
    };

    if (isHomestead) {
        // Ordinary province: a pure factory or one compact farm. Nothing else —
        // no streets, no village, no packed-earth yard.
        const farmW = Math.min(7, radius * 2 - 2);
        const farmH = Math.min(5, radius * 2 - 2);
        const fx0 = cx - Math.floor(farmW / 2);
        const fy0 = cy - Math.floor(farmH / 2);
        const yardH = Math.max(3, farmH - 2);
        const placeInFarm = (w: number, h: number, kind: TownBuildingKind, floors: number, px: number, py: number): boolean => {
            for (let oy = 0; oy <= 2; oy++) {
                for (let ox = 0; ox <= 2; ox++) {
                    for (const [sx, sy] of [[0, 0], [ox, -oy], [-ox, oy], [ox, oy], [-ox, -oy], [0, -oy], [0, oy]]) {
                        const x = px + sx;
                        const y = py + sy;
                        if (x < fx0 || y < fy0 || x + w > fx0 + farmW || y + h > fy0 + yardH) continue;
                        if (!footprintFree(x, y, w, h)) continue;
                        placeBuilding(x, y, w, h, kind, floors, kind === "barn" ? 2 : 0);
                        return true;
                    }
                }
            }
            return false;
        };
        if (hasFarm) {
            // Compact farmstead: barn, silo and farmhouse on the top band, two
            // rows of crops below. About 7 × 5 cells, so the whole farm reads at
            // roughly the same scale as a factory lot instead of dominating the
            // province.
            if (farmW >= 7) {
                placeInFarm(3, 2, "barn", 1, fx0 + 1, fy0 + 1);
                placeInFarm(1, 2, "silo", 4, fx0 + 4, fy0 + 1);
                placeInFarm(2, 2, "house", 2, fx0 + 5, fy0 + 1);
            } else {
                placeInFarm(3, 2, "barn", 1, fx0 + 1, fy0 + 1);
                placeInFarm(1, 2, "silo", 4, fx0 + 4, fy0 + 1);
                placeInFarm(1, 2, "house", 2, fx0 + 5, fy0 + 1);
            }
            // Gravel yard under the buildings, crop rows across the bottom.
            for (let y = fy0; y < fy0 + farmH; y++) {
                for (let x = fx0; x < fx0 + farmW; x++) {
                    paint(x, y, y < fy0 + yardH ? TOWN_LOT : TOWN_FIELD);
                }
            }
        }
        if (hasFactory) {
            const tryPlace = (w: number, h: number, kind: TownBuildingKind, floors: number): boolean => {
                for (let r = 0; r <= radius; r++) {
                    for (let dy = -r; dy <= r; dy++) {
                        for (let dx = -r; dx <= r; dx++) {
                            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                            const x = cx + dx - Math.floor(w / 2);
                            const y = cy + dy - Math.floor(h / 2);
                            if (!footprintFree(x, y, w, h)) continue;
                            placeBuilding(x, y, w, h, kind, floors, 0);
                            return true;
                        }
                    }
                }
                return false;
            };
            if (!tryPlace(3, 2, "factory", population >= 5 ? 2 : 1)) {
                placeBuilding(cx - 1, cy - 1, 3, 2, "factory", population >= 5 ? 2 : 1, 0);
            }
        }
        buildings.sort((a, b) => (a.ty + a.h) - (b.ty + b.h) || a.tx - b.tx);

        return { tx0, ty0, cols, rows, tiles, buildings, style };
    }

    // 1. Central street grid: thin streets that leave real blocks between them.
    //    The sample scales this square with the settlement radius.
    const gridHalf = Math.round(mode.gridHalf * level.gridHalfMul * (radius / 24));
    if (gridHalf > 0) {
        paint(cx, cy, TOWN_ROAD);

        let gy = cy - gridHalf;
        while (gy <= cy + gridHalf) {
            for (let x = cx - gridHalf; x <= cx + gridHalf; x++) {
                if (!inside(x, gy) || rand.nextFloat() < level.gridHole) continue;
                paint(x, gy, TOWN_ROAD);
            }
            gy += level.gridGap + rand.nextInt(0, 2);
        }

        let gx = cx - gridHalf;
        while (gx <= cx + gridHalf) {
            for (let y = cy - gridHalf; y <= cy + gridHalf; y++) {
                if (!inside(gx, y) || rand.nextFloat() < level.gridHole) continue;
                paint(gx, y, TOWN_ROAD);
            }
            gx += level.gridGap + rand.nextInt(0, 2);
        }

        // A few winding connector lanes break up the rigid grid.
        const curveCount = level.gridHalfMul >= 1 ? mode.curves : Math.floor(mode.curves * level.gridHalfMul);
        for (let i = 0; i < curveCount; i++) {
            let angle = rand.nextFloat() * Math.PI * 2;
            const sx = Math.round(cx + (rand.nextFloat() - 0.5) * 10);
            const sy = Math.round(cy + (rand.nextFloat() - 0.5) * 10);
            for (let d = 0; d < 10; d++) {
                angle += (rand.nextFloat() - 0.5) * 0.25;
                const nx = Math.round(sx + Math.cos(angle) * d);
                const ny = Math.round(sy + Math.sin(angle) * d);
                if (!inside(nx, ny)) break;
                paint(nx, ny, TOWN_ROAD);
            }
        }
    }

    // 2. Branching radial roads. These are the visible "rays" that pull
    //    buildings out of the centre; developed cities get a couple extra.
    const isTooCrowded = (lx: number, ly: number, angle: number): boolean => {
        const horizontal = Math.abs(Math.cos(angle)) > Math.abs(Math.sin(angle));
        for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
                if (ox === 0 && oy === 0) continue;
                if (!isRoad(lx + ox, ly + oy)) continue;
                if (horizontal && ox === 0) return true;
                if (!horizontal && oy === 0) return true;
                if (Math.abs(ox) === 1 && Math.abs(oy) === 1) return true;
            }
        }
        return false;
    };
    const branchBonus = denseCity ? 3 : 0;
    const branches = Math.max(3, Math.round(mode.branches * level.roadMul) + branchBonus);
    const forkProb = mode.fork + (denseCity ? 0.08 : 0);
    const maxDepth = Math.max(6, Math.round(radius * (level.mode === "mixed" ? (denseCity ? 1 : 0.95) : 0.8)));
    const growRoad = (sx: number, sy: number, angle: number, depth: number): void => {
        if (depth > maxDepth) return;
        let x = sx;
        let y = sy;
        let a = angle;
        const step = 1 + rand.nextInt(0, 2);
        for (let i = 0; i < step; i++) {
            a += (rand.nextFloat() - 0.5) * mode.curve;
            const nx = Math.round(x + Math.cos(a));
            const ny = Math.round(y + Math.sin(a));
            if (!inBounds(nx, ny) || !inside(nx, ny)) return;
            if (isRoad(nx, ny)) return;
            if (depth > 8 && isTooCrowded(nx, ny, a)) return;
            paint(nx, ny, TOWN_ROAD);
            x = nx;
            y = ny;
        }

        if (depth > 3 && depth < 10 && rand.nextFloat() < forkProb) {
            const forkAngle = a + (rand.nextFloat() > 0.5 ? 1 : -1) * (Math.PI / 3 + rand.nextFloat() * 0.3);
            growRoad(x, y, forkAngle, depth + 1);
        }
        if (rand.nextFloat() < 0.9) growRoad(x, y, a, depth + 1);
    };
    for (let b = 0; b < branches; b++) {
        const angle = (b / branches) * Math.PI * 2 + (rand.nextFloat() - 0.5) * 0.3;
        // Dense cities start their rays at the edge of the central grid; a ray
        // begun at the exact centre would stop at the first grid street. The
        // start tile is painted so the spokes visibly touch the grid instead of
        // floating one tile away from it.
        const start = denseCity ? Math.max(0, gridHalf + 1) : 0;
        const sx = start > 0 ? Math.round(cx + Math.cos(angle) * start) : cx;
        const sy = start > 0 ? Math.round(cy + Math.sin(angle) * start) : cy;
        if (!inBounds(sx, sy) || !inside(sx, sy)) continue;
        if (start > 0) paint(sx, sy, TOWN_ROAD);
        growRoad(sx, sy, angle, 0);
    }

    // 3. Satellite villages: a small crossroads plus a short connector toward
    //    the centre, so they read as settlements hanging off the main town.
    const [vMin, vMax] = mode.vDist;
    const baseN = mode.villageN[0] + rand.nextInt(0, mode.villageN[1] - mode.villageN[0] + 1);
    const numVillages = Math.max(0, Math.round(baseN * level.villageMul));
    for (let i = 0; i < numVillages; i++) {
        const angle = rand.nextFloat() * Math.PI * 2;
        const dist = radius * (vMin + rand.nextFloat() * (vMax - vMin));
        const vx = Math.floor(cx + Math.cos(angle) * dist);
        const vy = Math.floor(cy + Math.sin(angle) * dist);
        if (!inBounds(vx, vy) || !inside(vx, vy)) continue;

        const baseR = 1 + rand.nextInt(0, 2);
        const vr = Math.max(1, Math.round(baseR * level.vRadiusMul));
        villages.push({ x: vx, y: vy, r: vr });

        const roadAngle = rand.nextFloat() * Math.PI;
        for (let d = -vr; d <= vr; d++) {
            paint(Math.round(vx + Math.cos(roadAngle) * d), Math.round(vy + Math.sin(roadAngle) * d), TOWN_ROAD);
            const perp = roadAngle + Math.PI / 2;
            paint(Math.round(vx + Math.cos(perp) * d), Math.round(vy + Math.sin(perp) * d), TOWN_ROAD);
        }

        const toCenter = Math.atan2(cy - vy, cx - vx);
        for (let d = 1; d <= 3; d++) {
            paint(Math.round(vx + Math.cos(toCenter) * d), Math.round(vy + Math.sin(toCenter) * d), TOWN_ROAD);
        }
    }

    // 4. Factory: the paid-for building must be visible. Keep it close to the
    //    urban area or a village, and beside a road when possible.
    if (hasFactory) {
        const footprints: Array<[number, number]> = isCity ? [[4, 3], [3, 3], [3, 2]] : [[3, 2], [3, 3]];
        let placed = false;
        for (const [fw, fh] of footprints) {
            for (let pass = 0; pass < 2 && !placed; pass++) {
                for (let y = 1; y < rows - fh - 1 && !placed; y++) {
                    for (let x = 1; x < cols - fw - 1 && !placed; x++) {
                        if (!footprintFree(x, y, fw, fh)) continue;
                        if (pass === 0 && !nearRoad(x, y, fw, fh)) continue;
                        const d = Math.hypot(x + fw / 2 - cx, y + fh / 2 - cy) / Math.max(1, radius);
                        if (pass === 0 && d > 0.8) continue;
                        if (pass === 0 && isCity && d < 0.15) continue;
                        placeBuilding(x, y, fw, fh, "factory", population >= 5 ? 2 : 1, 0);
                        placed = true;
                    }
                }
            }
            if (placed) break;
        }
    }

    // 5. Capital civic building, just off the centre.
    if (capital) {
        let placed = false;
        const candidates: Array<[number, number]> = [
            [cx + 2, cy - 1], [cx - 2, cy - 1], [cx + 1, cy + 2], [cx - 3, cy + 2], [cx + 1, cy - 3],
        ];
        for (const [x, y] of candidates) {
            if (!footprintFree(x, y, 3, 2)) continue;
            placeBuilding(x, y, 3, 2, "civic", 2, 0);
            placed = true;
            break;
        }
        if (!placed) {
            // Force it over roads/packed ground rather than dropping the civic
            // building: a capital without its landmark looks unfinished.
            for (const [x, y] of candidates) {
                let allInside = true;
                for (let dy = 0; dy < 2 && allInside; dy++) {
                    for (let dx = 0; dx < 3; dx++) {
                        if (!inBounds(x + dx, y + dy) || !inside(x + dx, y + dy)) { allInside = false; break; }
                    }
                }
                if (!allInside) continue;
                placeBuilding(x, y, 3, 2, "civic", 2, 0);
                break;
            }
        }
    }

    // 5b. Decorative industry: a few small workshops on the urban fringe. The
    //     player-paid factory above stays larger and is always placed; these
    //     just keep the outer city from reading as an endless sea of houses.
    for (let i = 0; i < level.factoryN; i++) {
        for (let tries = 0; tries < 48; tries++) {
            const angle = rand.nextFloat() * Math.PI * 2;
            const dist = radius * (0.45 + rand.nextFloat() * 0.35);
            const fx = Math.round(cx + Math.cos(angle) * dist);
            const fy = Math.round(cy + Math.sin(angle) * dist);
            if (!footprintFree(fx, fy, 2, 2)) continue;
            if (!nearRoad(fx, fy, 2, 2)) continue;
            placeBuilding(fx, fy, 2, 2, "factory", rand.nextFloat() < 0.55 ? 1 : 2, 0);
            break;
        }
    }

    // 6. Fill every empty road frontage. Shuffling first keeps the result from
    //    growing in rigid scan order while staying fully deterministic.
    const spots: number[] = [];
    for (let y = 1; y < rows - 1; y++) {
        for (let x = 1; x < cols - 1; x++) {
            if (tiles[indexAt(x, y)] !== TOWN_NONE || !inside(x, y)) continue;
            if (!nearRoad(x, y, 1, 1)) continue;
            spots.push(indexAt(x, y));
        }
    }
    for (let i = spots.length - 1; i > 0; i--) {
        const j = rand.nextInt(0, i + 1);
        const swap = spots[i];
        spots[i] = spots[j];
        spots[j] = swap;
    }

    const maxFloors = isCity ? Math.min(14, 5 + population + (shapeRegion === "metropolis" ? 2 : 0)) : level.ruralFloors;
    const villageAt = (x: number, y: number): Village | null => {
        for (const v of villages) {
            if (Math.hypot(x - v.x, y - v.y) <= v.r) return v;
        }
        return null;
    };
    for (const index of spots) {
        const x = index % cols;
        const y = (index / cols) | 0;
        if (tiles[index] !== TOWN_NONE) continue;

        const dist = Math.hypot(x - cx, y - cy) / Math.max(1, radius);
        const village = villageAt(x, y);
        const isUrban = dist < level.urbanR;
        if (!village && !isUrban && rand.nextFloat() < level.spare) continue;
        // Dense cities leave part of the frontage open; most gaps become a
        // pocket park or a lot, a few stay as plain grass.
        if (isUrban && !village && rand.nextFloat() < level.urbanGap) {
            const roll = rand.nextFloat();
            if (roll < 0.4) paint(x, y, TOWN_PARK);
            else if (roll < 0.7) paint(x, y, TOWN_LOT);
            continue;
        }

        let bw = 1;
        let bh = 1;
        if (isUrban && !level.houseOnly) {
            if (dist < 0.3 && rand.nextFloat() < level.block22) {
                bw = 2; bh = 2;
            } else if (rand.nextFloat() < level.block21) {
                bw = 2; bh = 1;
            }
        } else if (!village && !level.houseOnly && rand.nextFloat() < 0.1) {
            bw = 1; bh = 2;
        }

        if (!footprintFree(x, y, bw, bh)) continue;
        // Transition buildings keep a one-tile breathing gap; urban blocks and
        // villages are allowed to touch, which is what makes them dense.
        if (!isUrban && !village && !buildingNear(x, y, bw, bh, 1, tileAt)) continue;

        const isTower = level.allowTower && isUrban && dist < 0.35 && rand.nextFloat() < level.towerProb;
        let floors = 1;
        if (isTower) {
            floors = Math.min(maxFloors, 6 + rand.nextInt(0, 4) + (shapeRegion === "metropolis" ? 1 : 0));
        } else if (isCity && isUrban) {
            floors = dist < 0.55 ? 2 + rand.nextInt(0, 2) : 1 + (rand.nextFloat() < 0.2 ? 1 : 0);
        } else if (!isCity) {
            // Rural settlements stay mostly single- and two-storey. A handful of
            // near-centre plots grow into taller mixed-use blocks, which keeps a
            // farm town from looking uniformly flat without turning it into a
            // city skyline.
            if (dist < 0.45 && rand.nextFloat() < level.ruralTallChance) {
                floors = 2 + rand.nextInt(1, level.ruralFloors);
            } else {
                floors = 1 + (rand.nextFloat() < (dist < 0.55 ? 0.3 : 0.08) ? 1 : 0);
            }
        } else if (rand.nextFloat() < 0.12) {
            floors = 2;
        }
        if (floors > maxFloors) floors = maxFloors;

        placeBuilding(x, y, bw, bh, "house", floors, (mix32(tx0 + x, ty0 + y) >>> 0) % 3);
    }

    // 7. Decorative farmland, pocket parks and vacant lots in empty ground.
    let hasLot = false;
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const index = indexAt(x, y);
            if (tiles[index] !== TOWN_NONE || !inside(x, y)) continue;
            const dist = Math.hypot(x - cx, y - cy) / Math.max(1, radius);
            const outside = dist > level.urbanR + 0.02;
            if (hasFarm && outside && rand.nextFloat() < 0.5) {
                paint(x, y, TOWN_FIELD);
            } else if (!hasFarm && outside && (x & 1) === 0 && (y & 1) === 0 && rand.nextFloat() < level.farmChance) {
                // Decorative smallholdings stay in 2x2 patches so they read as
                // gardens around the city, not as one gameplay farm.
                for (let dy = 0; dy < 2; dy++) {
                    for (let dx = 0; dx < 2; dx++) paint(x + dx, y + dy, TOWN_FIELD);
                }
            } else if (dist < level.urbanR && rand.nextFloat() < level.parkChance) {
                paint(x, y, TOWN_PARK);
            } else if (rand.nextFloat() < (denseCity ? 0.03 : 0.06)) {
                paint(x, y, TOWN_LOT);
                hasLot = true;
            }
        }
    }
    if (isCity && !hasLot) {
        for (let y = 0; y < rows && !hasLot; y++) {
            for (let x = 0; x < cols; x++) {
                if (tiles[indexAt(x, y)] !== TOWN_NONE || !inside(x, y)) continue;
                const dist = Math.hypot(x - cx, y - cy) / Math.max(1, radius);
                if (dist <= level.urbanR) continue;
                paint(x, y, TOWN_LOT);
                hasLot = true;
                break;
            }
        }
    }

    // 8. Guarantee a visible homestead for farm/factory/capital even when the
    //    road network left no frontage.
    if (buildings.filter((b) => b.kind === "house").length === 0 && (hasFarm || hasFactory || capital || region !== null)) {
        const canForceBuild = (lx: number, ly: number, w: number, h: number): boolean => {
            for (let dy = 0; dy < h; dy++) {
                for (let dx = 0; dx < w; dx++) {
                    const x = lx + dx;
                    const y = ly + dy;
                    if (!inBounds(x, y) || !inside(x, y)) return false;
                    const tile = tiles[indexAt(x, y)];
                    if (tile !== TOWN_NONE && tile !== TOWN_FIELD && tile !== TOWN_LOT && tile !== TOWN_PARK) return false;
                }
            }
            return true;
        };
        for (let r = 0; r <= radius && buildings.length === 0; r++) {
            for (let dy = -r; dy <= r && buildings.length === 0; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
                    const x = cx + dx - 1;
                    const y = cy + dy - 1;
                    if (canForceBuild(x, y, 2, 2)) {
                        placeBuilding(x, y, 2, 2, "house", 1, (mix32(tx0 + x, ty0 + y) >>> 0) % 3);
                        break;
                    }
                }
            }
        }
    }

    buildings.sort((a, b) => (a.ty + a.h) - (b.ty + b.h) || a.tx - b.tx);
    return { tx0, ty0, cols, rows, tiles, buildings, style };
}

export function townTileAt(town: TownPlan, tx: number, ty: number): number {
    const lx = tx - town.tx0;
    const ly = ty - town.ty0;
    if (lx < 0 || ly < 0 || lx >= town.cols || ly >= town.rows) return TOWN_NONE;

    return town.tiles[ly * town.cols + lx];
}

/** Tile kinds ordered by precedence: a later kind may replace an earlier one. */
const kinds: Readonly<Record<number, number>> = {
    [TOWN_NONE]: 0,
    [TOWN_FIELD]: 1,
    [TOWN_LOT]: 1,
    [TOWN_PARK]: 1,
    [TOWN_ROAD]: 2,
    [TOWN_HOUSE]: 3,
    [TOWN_FACTORY]: 4,
    [TOWN_CIVIC]: 4,
    [TOWN_BARN]: 4,
    [TOWN_SILO]: 4,
    [TOWN_PLAZA]: 5,
};

/** True when any tile in the footprint's `gap` ring already holds a building. */
function buildingNear(
    lx: number,
    ly: number,
    w: number,
    h: number,
    gap: number,
    tileAt: (x: number, y: number) => number,
): boolean {
    const isBuilding = (kind: number): boolean =>
        kind === TOWN_HOUSE || kind === TOWN_FACTORY || kind === TOWN_CIVIC;
    for (let y = ly - gap; y < ly + h + gap; y++) {
        for (let x = lx - gap; x < lx + w + gap; x++) {
            if (isBuilding(tileAt(x, y))) return true;
        }
    }
    return false;
}

function insideTownShape(
    lx: number,
    ly: number,
    radius: number,
    shape: Uint8Array,
): boolean {
    const dx = lx - radius;
    const dy = ly - radius;
    const distance = Math.sqrt(dx * dx + dy * dy);
    // Hamlets are small enough to keep their crossroads square; only larger
    // towns need the ragged fringe.
    if (radius <= 9) return true;
    if (distance <= radius * 0.78) return true;
    const angle = Math.atan2(dy, dx) + Math.PI;
    const bucket = Math.min(shape.length - 1, Math.floor((angle / (Math.PI * 2)) * shape.length));
    const limit = radius * (0.86 + (shape[bucket] / 255) * 0.14);

    return distance <= limit;
}

/** Whether every tile's centre sits inside the cell with a one-tile inset. */
function insideInset(polygon: readonly Vec2[], x: number, y: number, inset: number): boolean {
    if (!pointInPolygon(polygon, x, y)) return false;
    const limit = inset * inset;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        if (distanceSqToSegment(x, y, polygon[j], polygon[i]) < limit) return false;
    }

    return true;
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

function distanceToEdges(point: Vec2, polygon: readonly Vec2[]): number {
    let best = Infinity;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const distance = distanceSqToSegment(point.x, point.y, polygon[j], polygon[i]);
        if (distance < best) best = distance;
    }

    return Math.sqrt(best);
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

function mix32(a: number, b: number): number {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ (b | 0);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;

    return h >>> 0;
}
