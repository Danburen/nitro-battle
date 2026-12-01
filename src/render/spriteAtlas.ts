/**
 * Sprite atlas for map props.
 *
 * A model is painted once in full-frame coordinates into a small canvas, then
 * drawn as a single image at the required size. Model art lives here; placement
 * sizes live in terrainDecor.ts (trees and mountains) and markers.ts (cities).
 */

export type SpriteKind =
    | "remoteRural"
    | "developedRural"
    | "remoteCity"
    | "developedCity"
    | "metropolis"
    | "capitalMetropolis";

type Point = readonly [number, number];
type Painter = (ctx: CanvasRenderingContext2D) => void;

interface Sprite {
    readonly frame: HTMLCanvasElement;
    readonly width: number;
    readonly height: number;
    readonly radius: number;
}

const CITY_WIDTH = 24;
const CITY_HEIGHT = 24;

let atlas: Readonly<Record<SpriteKind, Sprite>> | null = null;

function makeCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function polygon(ctx: CanvasRenderingContext2D, points: readonly Point[], fill: string, stroke?: string): void {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke !== undefined) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.8;
        ctx.stroke();
    }
}

function shadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number): void {
    ctx.fillStyle = "rgba(8, 12, 18, 0.35)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
}

/** Paint the model once into a frame sized to the sprite. */
function bake(width: number, height: number, paint: Painter): Sprite {
    const frame = makeCanvas(width, height);
    const ctx = frame.getContext("2d") as CanvasRenderingContext2D;
    ctx.imageSmoothingEnabled = false;
    paint(ctx);
    return { frame, width, height, radius: width / 2 };
}

/** 1940s concrete palette: grey masonry, brick, slate roofs and warm windows. */
const CONCRETE = "#92928a";
const CONCRETE_SHADE = "rgba(28, 31, 34, 0.58)";
const BRICK = "#7a5b50";
const BRICK_SHADE = "rgba(34, 20, 16, 0.55)";
const SLATE = "#4b525b";
const SLATE_LIGHT = "#707983";
const WINDOW = "#e6cf9a";
const STEEL = "#5d6874";

function block(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, wall: string, shade: string): void {
    ctx.fillStyle = wall;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = shade;
    ctx.fillRect(x + w * 0.58, y, w * 0.42, h);
}

function windows(ctx: CanvasRenderingContext2D, x: number, y: number, cols: number, rows: number, stepX = 2, stepY = 2.5): void {
    ctx.fillStyle = WINDOW;
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) ctx.fillRect(x + col * stepX, y + row * stepY, 1, 1.2);
    }
}

function gable(ctx: CanvasRenderingContext2D, left: number, right: number, base: number, peak: number, roof: string, shade: string): void {
    const mid = (left + right) / 2;
    polygon(ctx, [[left, base], [mid, peak], [right, base]], roof);
    polygon(ctx, [[mid, peak], [right, base], [mid, base]], shade);
}

/**
 * Five settlement forms, all built from the same wartime concrete vocabulary.
 * 0 remote rural, 1 developed rural, 2 remote city, 3 developed city,
 * 4 metropolis. The capital flag is painted on a separate sprite.
 */
function paintCity(ctx: CanvasRenderingContext2D, form: number, capital: boolean): void {
    shadow(ctx, 12, 23, 11);

    if (form === 0) {
        // Remote rural: farmyard, barn, silo and a dirt track.
        polygon(ctx, [[1, 23], [23, 23], [20, 19], [4, 19]], "#6d5f4c");
        block(ctx, 3, 13, 8, 6, BRICK, BRICK_SHADE);
        gable(ctx, 2, 12, 13, 9, SLATE, SLATE_LIGHT);
        windows(ctx, 5, 15, 2, 1);
        block(ctx, 13, 14, 6, 5, CONCRETE, CONCRETE_SHADE);
        gable(ctx, 12, 20, 14, 11.5, SLATE, SLATE_LIGHT);
        windows(ctx, 15, 15.5, 2, 1);
        block(ctx, 20, 9, 3, 10, CONCRETE, CONCRETE_SHADE);
        ctx.fillStyle = SLATE_LIGHT;
        ctx.fillRect(19.5, 8, 4, 1.5);
    } else if (form === 1) {
        // Developed rural: paved street, terraced houses, water tower, works chimney.
        ctx.fillStyle = "#4d5157";
        ctx.fillRect(1, 20, 22, 3);
        ctx.fillStyle = "#b6ac8f";
        for (let x = 3; x < 22; x += 5) ctx.fillRect(x, 21, 2, 0.6);
        block(ctx, 2, 13, 5, 7, BRICK, BRICK_SHADE);
        block(ctx, 8, 11, 6, 9, CONCRETE, CONCRETE_SHADE);
        block(ctx, 15, 14, 5, 6, BRICK, BRICK_SHADE);
        ctx.fillStyle = SLATE;
        ctx.fillRect(1.5, 12.2, 6, 1);
        ctx.fillRect(7.5, 10.2, 7, 1);
        ctx.fillRect(14.5, 13.2, 6, 1);
        windows(ctx, 3, 14.5, 2, 2, 2, 3);
        windows(ctx, 9, 12.5, 2, 3, 3, 3);
        windows(ctx, 16, 15.5, 2, 1, 2, 3);
        block(ctx, 19, 6, 4, 4, STEEL, CONCRETE_SHADE);
        ctx.strokeStyle = STEEL;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(19.5, 10); ctx.lineTo(19.5, 14);
        ctx.moveTo(22.5, 10); ctx.lineTo(22.5, 14);
        ctx.stroke();
        block(ctx, 11, 4, 2, 7, BRICK, BRICK_SHADE);
        ctx.fillStyle = SLATE;
        ctx.fillRect(10.5, 3.5, 3, 1);
    } else if (form === 2) {
        // Remote city: low concrete blocks, a church spire and a sawtooth works shed.
        ctx.fillStyle = "#4a4f55";
        ctx.fillRect(1, 20, 22, 3);
        block(ctx, 2, 12, 7, 8, CONCRETE, CONCRETE_SHADE);
        block(ctx, 10, 10, 6, 10, BRICK, BRICK_SHADE);
        block(ctx, 17, 13, 5, 7, CONCRETE, CONCRETE_SHADE);
        ctx.fillStyle = SLATE;
        ctx.fillRect(1.5, 11.2, 8, 1);
        ctx.fillRect(9.5, 9.2, 7, 1);
        ctx.fillRect(16.5, 12.2, 6, 1);
        windows(ctx, 3.5, 13.5, 2, 3, 2.5, 2.5);
        windows(ctx, 11, 11.5, 2, 3, 2.5, 2.5);
        windows(ctx, 18, 14.5, 2, 2, 2, 2.5);
        for (let i = 0; i < 3; i++) {
            const x = 3 + i * 2.4;
            polygon(ctx, [[x, 9], [x + 1.2, 7.5], [x + 2.4, 9]], SLATE_LIGHT, "rgba(20,24,28,0.5)");
        }
        block(ctx, 12, 3, 2, 7, CONCRETE, CONCRETE_SHADE);
        polygon(ctx, [[11.5, 3], [13, 0.5], [14.5, 3]], SLATE, SLATE_LIGHT);
        ctx.fillStyle = WINDOW;
        ctx.fillRect(12.5, 5, 1, 1);
    } else if (form === 3) {
        // Developed city: dense mid-rise concrete, viaduct, rooftop tanks and stacks.
        ctx.fillStyle = "#464b51";
        ctx.fillRect(0, 19.5, 24, 3.5);
        ctx.fillStyle = "#2f343b";
        for (let x = 2; x < 24; x += 4) ctx.fillRect(x, 20.5, 2, 2);
        block(ctx, 2, 9, 5, 10, CONCRETE, CONCRETE_SHADE);
        block(ctx, 7, 5, 5, 14, CONCRETE, CONCRETE_SHADE);
        block(ctx, 12, 8, 6, 11, BRICK, BRICK_SHADE);
        block(ctx, 18, 11, 4, 8, CONCRETE, CONCRETE_SHADE);
        ctx.fillStyle = SLATE;
        for (const [x, y, w] of [[1.5, 8.2, 6], [6.5, 4.2, 6], [11.5, 7.2, 7], [17.5, 10.2, 5]]) {
            ctx.fillRect(x, y, w, 0.9);
        }
        windows(ctx, 3, 10.5, 2, 4, 2.2, 2.2);
        windows(ctx, 8, 6.5, 2, 6, 2.2, 2.2);
        windows(ctx, 13.5, 9.5, 2, 4, 2.6, 2.2);
        windows(ctx, 19, 12.5, 2, 3, 1.8, 2.2);
        block(ctx, 8, 2.5, 3, 2, STEEL, CONCRETE_SHADE);
        block(ctx, 14, 2, 2, 6, BRICK, BRICK_SHADE);
        ctx.fillStyle = SLATE;
        ctx.fillRect(13.5, 1.5, 3, 1);
    } else {
        // Metropolis: 1940s stepped towers, art-deco crowns and a boulevard.
        polygon(ctx, [[8, 24], [16, 24], [14, 17], [10, 17]], "#3f444b");
        block(ctx, 1, 17, 22, 5, CONCRETE, CONCRETE_SHADE);
        ctx.fillStyle = SLATE;
        ctx.fillRect(0.5, 16.3, 23, 0.9);
        block(ctx, 3, 5, 4, 12, CONCRETE, CONCRETE_SHADE);
        block(ctx, 8, 2, 5, 15, BRICK, BRICK_SHADE);
        block(ctx, 14, 4, 5, 13, CONCRETE, CONCRETE_SHADE);
        block(ctx, 19, 7, 3, 10, STEEL, CONCRETE_SHADE);
        ctx.fillStyle = SLATE;
        ctx.fillRect(2.5, 4.2, 5, 0.9);
        ctx.fillRect(7.5, 1.2, 6, 0.9);
        ctx.fillRect(13.5, 3.2, 6, 0.9);
        ctx.fillRect(18.5, 6.2, 4, 0.9);
        block(ctx, 4, 3, 2, 2, CONCRETE, CONCRETE_SHADE);
        block(ctx, 9, 0.5, 3, 2, BRICK, BRICK_SHADE);
        block(ctx, 15, 2, 3, 2, CONCRETE, CONCRETE_SHADE);
        windows(ctx, 4, 6.5, 2, 5, 2, 2.2);
        windows(ctx, 9.5, 3.5, 2, 6, 2.2, 2.2);
        windows(ctx, 15, 5.5, 2, 5, 2.2, 2.2);
        windows(ctx, 19.5, 8, 1, 4, 2, 2.2);
        // Station dome on the podium.
        polygon(ctx, [[10.5, 17], [12, 14], [13.5, 17]], SLATE_LIGHT, "rgba(20,24,28,0.5)");
        ctx.fillStyle = WINDOW;
        ctx.fillRect(11.5, 15.5, 1, 1);
    }

    if (capital) {
        ctx.strokeStyle = "#f0f6fc";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(12, 5);
        ctx.stroke();
        polygon(ctx, [[12, 0], [17, 1], [12, 2]], "#d8b25a");
    }
}

function buildAtlas(): Readonly<Record<SpriteKind, Sprite>> {
    const settlement = (form: number, capital = false): Sprite =>
        bake(CITY_WIDTH, CITY_HEIGHT, (ctx) => paintCity(ctx, form, capital));

    return {
        remoteRural: settlement(0),
        developedRural: settlement(1),
        remoteCity: settlement(2),
        developedCity: settlement(3),
        metropolis: settlement(4),
        capitalMetropolis: settlement(4, true),
    };
}

/** Lazily create the atlas so Node-side tests can import render modules safely. */
function mapSprites(): Readonly<Record<SpriteKind, Sprite>> {
    atlas ??= buildAtlas();
    return atlas;
}

/** Draw one sprite with its base centred on (x, y); `size` is its half width. */
export function drawSprite(
    ctx: CanvasRenderingContext2D,
    kind: SpriteKind,
    x: number,
    y: number,
    size: number,
): void {
    const sprite = mapSprites()[kind];
    const scale = size / sprite.radius;
    const width = sprite.width * scale;
    const height = sprite.height * scale;
    const baseY = y + size * 0.45;
    ctx.drawImage(sprite.frame, x - width / 2, baseY - height, width, height);
}
