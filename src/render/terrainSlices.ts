/**
 * Shared pixel-slice terrain art. The intel thumbnail and the Voronoi map cells
 * paint from the same cached stamps, so one province looks the same in both.
 * No image assets, no runtime dependencies, deterministic per-site variants.
 */
import type { TerrainCity } from "../game/regionType.ts";

type StackKind = "shadow" | "mountainBase" | "tree" | "mountain" | "hill" | "dune" | "field" | "reed" | "ice" | "rock" | "hut" | "building" | "tower";

interface SceneItem {
    readonly kind: StackKind;
    readonly x: number;
    readonly y: number;
    readonly variant: number;
}

export interface TerrainStamp {
    readonly ground: HTMLCanvasElement;
    readonly objects: HTMLCanvasElement;
    /** Stamp canvas coordinate that sits on the cell centre for the ground. */
    readonly groundX: number;
    readonly groundY: number;
    /** Stamp canvas coordinate that sits on the cell centre for object bases. */
    readonly baseY: number;
    readonly width: number;
    readonly height: number;
}

const BASE = 20;
const STAMP_WIDTH = 96;
const STAMP_HEIGHT = 64;
const GROUND_X = 48;
const GROUND_Y = 45;
const BASE_Y = 58;
const GROUND_SIZE = 38;
const ITEM_SIZE = 28;
const LAYER_STEP = 2.0;
const VOLUME_STEPS: Partial<Record<StackKind, number>> = {
    tree: 1.6,
    mountain: 2.8,
    hill: 2.0,
};
const ITEM_SCALES: Partial<Record<StackKind, number>> = {
    tree: 0.5,
    hill: 1.05,
};
const SQUASH = 0.56;

const GROUNDS: readonly (readonly [string, string, string])[] = [
    ["#3b3f73", "#4c538c", "#2b2e57"],
    ["#dfcea1", "#efe1b8", "#b9a67e"],
    ["#cdb790", "#dfcca8", "#a18e6d"],
    ["#e4eaed", "#ffffff", "#c4ced5"],
    ["#d6e0d9", "#e8eee7", "#aebbae"],
    ["#b9b6bd", "#d3d0d5", "#8d8a93"],
    ["#aab898", "#c3cfaa", "#849273"],
    ["#5f9e55", "#7cb86d", "#447640"],
    ["#e2b28a", "#f0c8a5", "#b88a66"],
    ["#d2dca9", "#e5edc2", "#aeb984"],
    ["#728657", "#8ba06a", "#546740"],
    ["#6fb9cf", "#a8e0ec", "#4e8ea6"],
];

const slices = new Map<string, HTMLCanvasElement[]>();
const stamps = new Map<string, TerrainStamp>();

/** Small deterministic scene variant; the panel and the map use the same one. */
export function terrainVariantOf(site: number): number {
    return Math.abs(site % 6);
}

function makeRand(seed: number): () => number {
    let state = (seed >>> 0) || 0x9e3779b9;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.imageSmoothingEnabled = false;
    return [canvas, ctx];
}

function disk(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: string): void {
    ctx.fillStyle = color;
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy <= radius * radius) ctx.fillRect(cx + dx, cy + dy, 1, 1);
        }
    }
}

/**
 * One horizontal slice of a volumetric stack. After the 45° rotation and
 * vertical squash, `dx + dy` is screen depth: negative faces the light,
 * positive is the shaded front wall.
 */
function volumeDisk(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    top: string,
    side: string,
    highlight: string,
    variant: number,
    jagged = false,
): void {
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy > radius * radius) continue;
            const depth = dx + dy;
            if (jagged && depth > radius * 0.15 && ((dx * 37 + dy * 17 + variant * 29) & 7) === 0) continue;
            ctx.fillStyle = depth < -radius * 0.35 ? highlight : depth < radius * 0.3 ? top : side;
            ctx.fillRect(cx + dx, cy + dy, 1, 1);
        }
    }
}

function groundSlices(biome: number, variant: number): HTMLCanvasElement[] {
    const key = `ground-${biome}-${variant}`;
    const cached = slices.get(key);
    if (cached) return cached;
    const [canvas, ctx] = makeCanvas(BASE, BASE);
    const rand = makeRand((biome + 1) * 73856093 ^ (variant + 1) * 19349663);
    const [base, light, dark] = GROUNDS[biome] ?? GROUNDS[2];
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, BASE, BASE);
    if (biome !== 0 && biome !== 11) {
        for (let i = 0; i < 26; i++) {
            ctx.fillStyle = rand() > 0.5 ? light : dark;
            ctx.fillRect(1 + Math.floor(rand() * (BASE - 2)), 1 + Math.floor(rand() * (BASE - 2)), 1, 1);
        }
    }
    if (biome === 3 || biome === 4) {
        ctx.fillStyle = light;
        for (let i = 0; i < 3; i++) {
            ctx.fillRect(2 + Math.floor(rand() * 12), 3 + Math.floor(rand() * 12), 3, 2);
        }
    }
    const result = [canvas];
    slices.set(key, result);
    return result;
}

function stackSlices(kind: StackKind, variant: number): HTMLCanvasElement[] {
    const key = `${kind}-${variant}`;
    const cached = slices.get(key);
    if (cached) return cached;
    const rand = makeRand(kind.length * 2654435761 ^ (variant + 1) * 40503);
    let layers: (ctx: CanvasRenderingContext2D, layer: number, total: number) => void;
    let count: number;

    switch (kind) {
        case "shadow":
            count = 1;
            layers = (c) => disk(c, 10, 10, 8, "rgba(24, 34, 24, 0.2)");
            break;
        case "mountainBase":
            count = 1;
            layers = (c) => volumeDisk(c, 10, 10, 9, "#7f7c86", "#50505a", "#a2a2ab", 0);
            break;
        case "tree": {
            const height = variant === 1 ? 5 : variant === 2 ? 4 : 3;
            count = height + 1;
            layers = (c, layer, total) => {
                if (layer === 0) {
                    c.fillStyle = "#4a3427";
                    c.fillRect(9, 11, 2, 3);
                    return;
                }
                const t = (layer - 1) / (total - 2);
                const r = t > 0.6 ? 2 : 3;
                volumeDisk(c, 10, 10, r, "#4b7b45", "#2e5532", "#84b76a", variant);
                if (layer === total - 1) {
                    c.fillStyle = "#9ac77d";
                    c.fillRect(9, 9, 2, 1);
                }
            };
            break;
        }
        case "mountain":
            count = 10;
            layers = (c, layer, total) => {
                const t = layer / (total - 1);
                const lean = variant === 1 ? 1 : variant === 2 ? -1 : 0;
                const base = layer < 2;
                const cx = base ? 10 : 10 + Math.round(lean * t * 2);
                const r = Math.max(2, Math.round(9 * (1 - t * 0.78)));
                const snowy = t > 0.68;
                volumeDisk(
                    c, cx, 10, r,
                    base ? "#7f7c86" : snowy ? "#d8dde2" : "#8f8f98",
                    base ? "#50505a" : snowy ? "#9aa0a8" : "#66646f",
                    base ? "#a2a2ab" : snowy ? "#ffffff" : "#b7bcc4",
                    variant,
                    !base,
                );
                if (snowy) {
                    c.fillStyle = "#f4f8fb";
                    c.fillRect(cx - 1, 9, 2, 2);
                } else if (layer % 3 === 1) {
                    c.fillStyle = "#55535c";
                    c.fillRect(cx + 1, 11, Math.max(1, r - 3), 1);
                }
            };
            break;
        case "hill": {
            count = 6;
            const shift = variant === 1 ? 1 : variant === 2 ? -1 : 0;
            const peaks = [
                { x: 7 + shift, y: 11, r: 6, end: 0.62, top: "#9a9c70", side: "#6d6a48", light: "#c2c295" },
                { x: 11 + shift, y: 9, r: 6, end: 0.9, top: "#a8a87b", side: "#77734e", light: "#cfcf9f" },
                { x: 14 + shift, y: 11, r: 5, end: 0.72, top: "#8f9168", side: "#625f43", light: "#b9bb8b" },
            ] as const;
            layers = (c, layer, total) => {
                const t = layer / (total - 1);
                for (const peak of peaks) {
                    const u = t / peak.end;
                    if (u >= 1) continue;
                    const r = Math.max(2, Math.round(peak.r * (1 - u * 0.58)));
                    volumeDisk(c, peak.x, peak.y, r, peak.top, peak.side, peak.light, variant);
                }
                if (layer < 3) {
                    c.fillStyle = "#5b5940";
                    c.fillRect(6 + shift, 12, 4, 1);
                    c.fillRect(13 + shift, 12, 4, 1);
                    c.fillStyle = "#8d8a80";
                    c.fillRect(9 + shift, 10, 2, 1);
                }
                if (layer === total - 1) {
                    c.fillStyle = "#d8d6ac";
                    c.fillRect(11 + shift, 8, 1, 1);
                }
            };
            break;
        }
        case "dune":
            count = 2;
            layers = (c, layer) => {
                disk(c, 10, 10, layer === 0 ? 8 : 5, layer === 0 ? "#c99a72" : "#efcaa4");
            };
            break;
        case "field":
            count = 1;
            layers = (c) => {
                c.fillStyle = "#a8ad68";
                c.fillRect(4, 6, 12, 8);
                c.fillStyle = "#d7cb7a";
                for (let x = 5; x < 16; x += 3) c.fillRect(x, 7, 1, 6);
            };
            break;
        case "reed":
            count = 3;
            layers = (c, layer) => {
                c.fillStyle = layer === 2 ? "#9fb06b" : "#5c7948";
                for (let i = 0; i < 4; i++) c.fillRect(5 + i * 3 + (layer % 2), 6 + layer, 1, 4);
            };
            break;
        case "ice":
            count = 3;
            layers = (c, layer) => {
                const r = 5 - layer;
                c.fillStyle = layer === 2 ? "#ffffff" : "#c4dbe6";
                for (let dy = -r; dy <= r; dy++) {
                    if (Math.abs(dy) <= r) c.fillRect(10 - (r - Math.abs(dy)), 10 + dy, 2 * (r - Math.abs(dy)) + 1, 1);
                }
            };
            break;
        case "rock":
            count = 2;
            layers = (c, layer) => disk(c, 10, 10, layer === 0 ? 4 : 2, layer === 0 ? "#8f8b92" : "#b4b0b6");
            break;
        case "hut":
            count = 3;
            layers = (c, layer) => {
                c.fillStyle = layer === 2 ? "#6b5140" : "#8d6a4f";
                c.fillRect(7 - layer, 11 - layer, 6 + layer * 2, 5);
                if (layer === 2) {
                    c.fillStyle = "#4b3b31";
                    c.fillRect(6, 10, 8, 1);
                }
            };
            break;
        case "building":
        case "tower": {
            const tower = kind === "tower";
            count = tower ? 7 : 5;
            const w = tower ? 6 : 9;
            const d = tower ? 6 : 7;
            layers = (c, layer, total) => {
                const t = layer / (total - 1);
                c.fillStyle = `hsl(${34 + variant * 4}, 8%, ${38 + Math.round(t * 14)}%)`;
                c.fillRect(Math.round((BASE - w) / 2), Math.round((BASE - d) / 2), w, d);
                if (layer > 0 && layer % 2 === 0 && t < 0.9) {
                    c.fillStyle = "#d8d2c4";
                    for (let x = 7; x < BASE - 6; x += 3) {
                        for (let y = 7; y < BASE - 6; y += 3) if (rand() > 0.35) c.fillRect(x, y, 1, 1);
                    }
                }
            };
            break;
        }
    }

    const result: HTMLCanvasElement[] = [];
    for (let layer = 0; layer < count; layer++) {
        const [canvas, ctx] = makeCanvas(BASE, BASE);
        layers(ctx, layer, count);
        result.push(canvas);
    }
    slices.set(key, result);
    return result;
}

function sceneFor(biome: number, city: TerrainCity, variant: number): SceneItem[] {
    const rand = makeRand((variant + 1) * 2246822519 ^ (biome + 1) * 3266489917);
    const items: SceneItem[] = [];
    const add = (kind: StackKind, count: number, minX: number, maxX: number, minY: number, maxY: number): void => {
        for (let i = 0; i < count; i++) {
            items.push({
                kind,
                x: minX + rand() * (maxX - minX),
                y: minY + rand() * (maxY - minY),
                variant: Math.floor(rand() * 3),
            });
        }
    };
    switch (biome) {
        case 0: break;
        case 1: add("dune", 2, 30, 66, 45, 50); break;
        case 2: add("rock", 3, 30, 68, 45, 50); break;
        case 3: add("ice", 3, 30, 68, 45, 50); break;
        case 4: add("rock", 2, 32, 66, 46, 50); add("ice", 1, 38, 60, 42, 47); break;
        case 5: add("mountain", 2, 36, 61, 43, 48); add("rock", 1, 28, 70, 49, 50); break;
        case 6: add("hill", 3, 30, 68, 46, 50); add("tree", 1, 58, 66, 43, 46); break;
        case 7: add("tree", 12, 22, 76, 42, 52); break;
        case 8: add("dune", 3, 30, 68, 45, 50); add("rock", 1, 36, 62, 49, 50); break;
        case 9: add("field", 3, 30, 68, 45, 50); break;
        case 10: add("reed", 4, 28, 70, 46, 50); break;
        case 11: break;
    }
    if (city === "settlement") {
        add("hut", 2, 38, 60, 46, 50);
    } else if (city === "city") {
        add("building", 3, 34, 64, 46, 50);
        add("tower", 1, 42, 56, 48, 50);
    } else if (city === "capital") {
        add("building", 4, 32, 66, 46, 50);
        add("tower", 2, 38, 60, 48, 50);
    }
    return items.sort((a, b) => a.y - b.y);
}

function drawSlice(ctx: CanvasRenderingContext2D, slice: HTMLCanvasElement, x: number, y: number, size: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, SQUASH);
    ctx.rotate(Math.PI / 4);
    ctx.drawImage(slice, -size / 2, -size / 2, size, size);
    ctx.restore();
}

/** Cached ground + object canvases for one biome/variant/settlement density. */
export function terrainStamp(biome: number, variant: number, city: TerrainCity): TerrainStamp {
    const key = `${biome}-${variant}-${city}`;
    const cached = stamps.get(key);
    if (cached) return cached;
    const [ground, groundCtx] = makeCanvas(STAMP_WIDTH, STAMP_HEIGHT);
    const [objects, objectCtx] = makeCanvas(STAMP_WIDTH, STAMP_HEIGHT);
    drawSlice(groundCtx, groundSlices(biome, variant)[0], GROUND_X, GROUND_Y, GROUND_SIZE);
    for (const item of sceneFor(biome, city, variant)) {
        const size = ITEM_SIZE * (ITEM_SCALES[item.kind] ?? 1);
        // Shadows and rock plinths stay on the ground plane; only the stack
        // itself is billboarded against the tilted camera.
        if (item.kind === "tree" || item.kind === "mountain" || item.kind === "hill") {
            drawSlice(groundCtx, stackSlices("shadow", 0)[0], item.x, item.y + 2, size * 0.9);
        }
        if (item.kind === "mountain") {
            drawSlice(groundCtx, stackSlices("mountainBase", 0)[0], item.x, item.y + 2, size * 1.25);
        }
        const layers = stackSlices(item.kind, item.variant);
        const step = VOLUME_STEPS[item.kind] ?? LAYER_STEP;
        for (let layer = 0; layer < layers.length; layer++) {
            drawSlice(objectCtx, layers[layer], item.x, item.y - layer * step, size);
        }
    }
    const stamp: TerrainStamp = {
        ground,
        objects,
        groundX: GROUND_X,
        groundY: GROUND_Y,
        baseY: BASE_Y,
        width: STAMP_WIDTH,
        height: STAMP_HEIGHT,
    };
    stamps.set(key, stamp);
    return stamp;
}

/** Paint the full 96×64 thumbnail into a fresh canvas. */
export function paintTerrainScene(ctx: CanvasRenderingContext2D, biome: number, variant: number, city: TerrainCity): void {
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, STAMP_WIDTH, STAMP_HEIGHT);
    const stamp = terrainStamp(biome, variant, city);
    ctx.drawImage(stamp.ground, 0, 0);
    ctx.drawImage(stamp.objects, 0, 0);
}
