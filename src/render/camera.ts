import { pMod } from "../common/math/math.ts";

/**
 * Map sprites and province counters need this much magnification to stay
 * readable, so the zoom-in ceiling never drops below it on small windows.
 */
export const MIN_MAX_ZOOM = 3.5;

/** Screen size reference: world-sized UI stops growing once zoom passes this. */
export const UI_REFERENCE_ZOOM = 3.5;

/**
 * The map is a torus: a viewport wider or taller than the map itself would
 * repeat the same cells and break wrapped rendering. Keep the visible strip
 * comfortably inside the world on both axes.
 */
const MAX_VIEW_RATIO = 0.9;

export class Camera {
    x: number;
    y: number;
    zoom = 1;
    readonly worldW: number;
    readonly worldH: number;
    private viewW = 0;
    private viewH = 0;
    /** Vertical foreshortening of the map plane; 1 is straight top-down. */
    tilt = 1;
    /**
     * Optional absolute ceiling. The renderer raises it for the province map,
     * which has a detail layer, and clears it for modes that do not.
     */
    zoomCeiling: number | null = null;

    constructor(worldW: number, worldH: number) {
        this.worldW = worldW;
        this.worldH = worldH;
        this.x = worldW / 2;
        this.y = worldH / 2;
    }

    /**
     * Zoom-out floor derived from the viewport: at this zoom the visible world
     * is at most `MAX_VIEW_RATIO` of the map on either axis, so no periodic copy
     * can leak into view.
     */
    get minZoom(): number {
        if (!(this.viewW > 0 && this.viewH > 0)) return 0;
        if (!(this.worldW > 0 && this.worldH > 0)) return 0;
        return Math.max(
            this.viewW / (this.worldW * MAX_VIEW_RATIO),
            this.viewH / (this.worldH * MAX_VIEW_RATIO),
        );
    }

    /**
     * Zoom-in ceiling: at least MIN_MAX_ZOOM so map props stay legible, raised
     * further on very wide viewports. The torus floor still wins when the
     * window is larger than the map.
     */
    get maxZoom(): number {
        const shortSide = Math.min(this.worldW, this.worldH);
        if (!(shortSide > 0)) return MIN_MAX_ZOOM;
        const wide = Math.max(this.viewW, this.viewH) / shortSide;
        const natural = Math.max(MIN_MAX_ZOOM, wide, this.minZoom);
        if (this.zoomCeiling === null) return natural;

        // An explicit ceiling wins over the viewport-derived one, but never
        // drops below the zoom-out floor.
        return Math.max(this.minZoom, this.zoomCeiling);
    }

    private clampZoom(value: number): number {
        return Math.min(this.maxZoom, Math.max(this.minZoom, value));
    }

    /** Remember the canvas size and keep the current zoom inside its new bounds. */
    setViewport(viewW: number, viewH: number): void {
        this.viewW = viewW;
        this.viewH = viewH;
        this.zoom = this.clampZoom(this.zoom);
    }

    fit(viewW: number, viewH: number): void {
        this.setViewport(viewW, viewH);
        const fitZoom = this.worldW > 0 && this.worldH > 0
            ? Math.min(viewW / this.worldW, viewH / this.worldH) * 0.98
            : MIN_MAX_ZOOM;
        // A very large window cannot show the whole map without violating the
        // torus limit; the floor takes priority over a complete overview.
        this.zoom = this.clampZoom(fitZoom);
        this.x = this.worldW / 2;
        this.y = this.worldH / 2;
    }

    pan(dxScreen: number, dyScreen: number): void {
        this.x = pMod(this.x - dxScreen / this.zoom, this.worldW);
        this.y = pMod(this.y - dyScreen / (this.zoom * this.tilt), this.worldH);
    }

    zoomAt(sx: number, sy: number, factor: number, viewW: number, viewH: number): void {
        this.setViewport(viewW, viewH);
        const before = this.screenToWorld(sx, sy, viewW, viewH);
        this.zoom = this.clampZoom(this.zoom * factor);
        const after = this.screenToWorld(sx, sy, viewW, viewH);
        this.x = pMod(this.x + (before.x - after.x), this.worldW);
        this.y = pMod(this.y + (before.y - after.y), this.worldH);
    }

    screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
        return {
            x: this.x + (sx - viewW / 2) / this.zoom,
            y: this.y + (sy - viewH / 2) / (this.zoom * this.tilt),
        };
    }

    centerOn(x: number, y: number): void {
        this.x = pMod(x, this.worldW);
        this.y = pMod(y, this.worldH);
    }
}
