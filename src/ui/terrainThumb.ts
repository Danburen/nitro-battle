/** Runtime canvas-drawn terrain thumbnails: stacked pixel slices, no image assets. */
type StackKind = "tree" | "mountain" | "hill" | "dune" | "field" | "reed" | "ice" | "rock" | "wave" | "hut" | "building" | "tower";
type CityLevel = "none" | "settlement" | "city" | "capital";

interface SceneItem {
    readonly kind: StackKind;
    readonly x: number;
    readonly y: number;
    readonly variant: number;
}

const BASE = 20;
const GROUND_SIZE = 38;
const ITEM_SIZE = 28;
const LAYER_STEP = 2.0;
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

function makeRand(seed: number): () => number {
    let state = (seed >>> 0) || 0x9e3779b9;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

function newSlice(): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const canvas = document.createElement("canvas");
    canvas.width = BASE;
    canvas.height = BASE;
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

function groundSlices(biome: number, variant: number): HTMLCanvasElement[] {
    const key = `ground-${biome}-${variant}`;
    const cached = slices.get(key);
    if (cached) return cached;
    const [canvas, ctx] = newSlice();
    const rand = makeRand((biome + 1) * 73856093 ^ (variant + 1) * 19349663);
    const [base, light, dark] = GROUNDS[biome] ?? GROUNDS[2];
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, BASE, BASE);
    for (let i = 0; i < 26; i++) {
        ctx.fillStyle = rand() > 0.5 ? light : dark;
        ctx.fillRect(1 + Math.floor(rand() * (BASE - 2)), 1 + Math.floor(rand() * (BASE - 2)), 1, 1);
    }
    if (biome === 0 || biome === 1 || biome === 10 || biome === 11) {
        ctx.fillStyle = light;
        for (let y = 4; y < BASE - 2; y += 5) {
            const start = 2 + Math.floor(rand() * 4);
            ctx.fillRect(start, y, BASE - start - 2, 1);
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
        case "tree":
            count = 6;
            layers = (c, layer, total) => {
                const t = layer / (total - 1);
                if (layer < 2) {
                    c.fillStyle = "#5a3e2b";
                    c.fillRect(9, 10, 2, 3);
                    return;
                }
                const r = Math.max(1, Math.round(6 * (1 - t * 0.72)));
                disk(c, 10, 10, r, layer > 3 ? "#7cb86d" : "#4f8748");
                c.fillStyle = "#3d6b3a";
                c.fillRect(10 + r - 1, 10 - 1, 1, 2);
            };
            break;
        case "mountain":
            count = 8;
            layers = (c, layer, total) => {
                const t = layer / (total - 1);
                const r = Math.max(1, Math.round(9 * (1 - t * 0.82)));
                disk(c, 10, 10, r, t > 0.65 ? "#c7c9cf" : "#8d8a93");
                c.fillStyle = "#6f6d76";
                c.fillRect(10 + r - 1, 10 - 1, 1, 2);
                if (t > 0.62) {
                    c.fillStyle = "#e6ecf2";
                    c.fillRect(9, 9, 2, 2);
                }
            };
            break;
        case "hill":
            count = 4;
            layers = (c, layer, total) => {
                const t = layer / (total - 1);
                disk(c, 10, 10, Math.max(2, Math.round(7 * (1 - t * 0.55))), t > 0.5 ? "#84a76f" : "#6f925d");
            };
            break;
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
        case "wave":
            count = 1;
            layers = (c) => {
                c.fillStyle = "#addbe8";
                c.fillRect(3, 8, 8, 1);
                c.fillRect(9, 11, 8, 1);
            };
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
        const [canvas, ctx] = newSlice();
        layers(ctx, layer, count);
        result.push(canvas);
    }
    slices.set(key, result);
    return result;
}

function sceneFor(biome: number, city: CityLevel, site: number): SceneItem[] {
    const rand = makeRand((site + 1) * 2246822519 ^ (biome + 1) * 3266489917);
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
        case 0: add("wave", 3, 28, 68, 42, 50); break;
        case 1: add("dune", 2, 30, 66, 45, 50); add("wave", 1, 24, 72, 49, 50); break;
        case 2: add("rock", 3, 30, 68, 45, 50); break;
        case 3: add("ice", 3, 30, 68, 45, 50); break;
        case 4: add("rock", 2, 32, 66, 46, 50); add("ice", 1, 38, 60, 42, 47); break;
        case 5: add("mountain", 2, 36, 61, 43, 48); add("rock", 1, 28, 70, 49, 50); break;
        case 6: add("hill", 3, 30, 68, 46, 50); add("tree", 1, 34, 64, 41, 45); break;
        case 7: add("tree", 5, 28, 70, 44, 50); add("hill", 1, 34, 64, 48, 50); break;
        case 8: add("dune", 3, 30, 68, 45, 50); add("rock", 1, 36, 62, 49, 50); break;
        case 9: add("field", 3, 30, 68, 45, 50); break;
        case 10: add("reed", 4, 28, 70, 46, 50); add("wave", 1, 24, 72, 49, 50); break;
        case 11: add("wave", 2, 28, 68, 44, 50); add("reed", 1, 32, 64, 48, 50); break;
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

function drawTerrain(ctx: CanvasRenderingContext2D, biome: number, site: number, city: CityLevel): void {
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 96, 64);
    const variant = Math.abs(site) % 3;
    drawSlice(ctx, groundSlices(biome, variant)[0], 48, 45, GROUND_SIZE);
    for (const item of sceneFor(biome, city, site)) {
        const slicesForItem = stackSlices(item.kind, item.variant);
        for (let layer = 0; layer < slicesForItem.length; layer++) {
            drawSlice(ctx, slicesForItem[layer], item.x, item.y - layer * LAYER_STEP, ITEM_SIZE);
        }
    }
}

/** Paint every terrain thumbnail in a freshly rendered panel. */
export function paintTerrainThumbs(root: HTMLElement): void {
    for (const canvas of root.querySelectorAll<HTMLCanvasElement>("canvas[data-terrain-thumb]")) {
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        const city = canvas.dataset.terrainCity as CityLevel | undefined;
        drawTerrain(ctx, Number(canvas.dataset.terrainThumb), Number(canvas.dataset.terrainSite), city ?? "none");
    }
}
