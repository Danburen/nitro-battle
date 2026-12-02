import {
    cellFillColor,
    drawBiomes,
    drawWrappedLine,
    fillWrappedPolygon,
} from "./terrainDrawing.ts";
import { periodicDelta, periodicDistance } from "../game/terrain/voronoi/index.ts";
import type { Vec2 } from "../game/terrain/voronoi/index.ts";
import { claimableStateIds, isPlayerState, stateSummary } from "../game/diplomacy.ts";
import { nationDisplayColor } from "../game/access.ts";
import { stateOwner } from "../game/rules.ts";
import { provinceResourceOutput } from "../game/economy.ts";
import { BIOME_PROFILES } from "../game/terrain/biome.ts";
import { armyCanJoinAssault, canAttackWithArmy } from "../game/stateBattle.ts";
import { canAssignLegion } from "../game/stateArmies.ts";
import { BUILDING_PROFILES } from "../game/types/building.ts";
import { MAX_HP, UNIT_PROFILES } from "../game/types/unit.ts";
import { pendingOrderOfArmy } from "../game/types/unitOrders.ts";
import { NEUTRAL } from "../game/types/world.ts";
import type { Army } from "../game/types/organization.ts";
import type { BuildingKind } from "../game/types/building.ts";
import type { EngineEvent } from "../game/types/events.ts";
import type { Province } from "../game/types/entities.ts";
import { terrainCityOf } from "../game/regionType.ts";
import type { UnitKind } from "../game/types/unit.ts";
import type { GameEngine } from "../game/engine.ts";
import { Camera, UI_REFERENCE_ZOOM } from "./camera.ts";
import { buildConstructionOverlay } from "./constructionOverlay.ts";
import type { ConstructionOverlay } from "./constructionOverlay.ts";
import { addWrappedPolygonPath, drawEdges } from "./geometry.ts";
import {
    drawClaimCoreLand,
    drawClaimFocus,
    drawClaimLand,
    drawClaimablePulse,
    drawConstructionLand,
    drawNationHighlight,
    drawWarStripes,
} from "./overlays.ts";
import {
    drawCityMarkers,
    drawProvinceCapacityMarkers,
    drawProvinceMarkers,
    drawRegionMarkers,
    drawResourceMarkers,
} from "./markers.ts";
import type { MarkerOptions } from "./markers.ts";
import { resourceTint } from "./resources.ts";
import { collectAttackArrows, drawAttackArrows } from "./attackArrows.ts";
import type { ArrowView } from "./attackArrows.ts";
import { drawIcon, iconVersion } from "./icons.ts";
import type { ColorMode, MapMode, NationHighlight } from "./types.ts";
export type { MapMode } from "./types.ts";
import { drawTerrainGroundCell, drawTerrainObjectsCell } from "./terrainDecor.ts";
import { DETAIL_MAX_ZOOM, DetailLayer, detailOpacity } from "./detail/detailLayer.ts";
import { ownerName, BIOME_ZH } from "../ui/common.ts";
import { chipToken, escapeGameText } from "../common/text/text.ts";
import { t } from "../i18n/index.ts";
import { MAP_TOOLTIP_DISMISS_EVENT, MAP_TOOLTIP_EVENT } from "../common/dom/tooltip.ts";
import type { MapTooltipRequest } from "../common/dom/tooltip.ts";

interface ProvinceFx {
    kind: "combat" | "capture" | "recruit";
    province: number;
    start: number;
    dur: number;
    color: string;
}

interface FloatText {
    x: number;
    y: number;
    text: string;
    color: string;
    start: number;
    dur: number;
}

interface CounterHit {
    x: number;
    y: number;
    w: number;
    h: number;
    site: number;
    armyId: number;
    nation: number;
}

/** Click target for the battle badge drawn at a contested state's centre. */
interface BattleHit {
    x: number;
    y: number;
    w: number;
    h: number;
    site: number;
    stateId: number;
}

/** Pointer gesture that drags one state-bound army onto another state. */
interface ArmyDrag {
    armyId: number;
    fromState: number;
    startX: number;
    startY: number;
    moved: boolean;
    targetState: number | null;
    valid: boolean;
    mode: "attack" | "move" | null;
}

const ATLAS_W = 172;
const MAP_HOVER_DELAY = 800;
const MAP_HOVER_SLOP = 6;
const FPS_STORAGE_KEY = "nitro-show-fps";
// Deep zoom tips the plane from straight overhead toward an angled bird's-eye view.
const TILT_START_ZOOM = 2.2;
const TILT_END_ZOOM = 3.5;
const MIN_TILT = 0.72;

export class MapRenderer {
    readonly camera: Camera;
    private readonly canvas: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D;
    private readonly engine: GameEngine;
    private base: HTMLCanvasElement;
    private baseCtx: CanvasRenderingContext2D;
    private spare: HTMLCanvasElement;
    private spareCtx: CanvasRenderingContext2D;
    private baseBuild: Generator<void, void, void> | null = null;
    private readonly onCellClick: (site: number, attackStateId?: number, armyId?: number) => void;
    private readonly onArmyDrop: ((armyId: number, targetStateId: number) => void) | null;

    private currentMapMode: MapMode = "province";
    private currentConstructionKind: BuildingKind | null = null;
    private constructionOverlay: ConstructionOverlay | null = null;
    private constructionDirty = true;
    private baseDirty = true;
    private readonly dirtySites = new Set<number>();
    private lastSeason = -1;
    private claimSignature = "";
    private claimFocus: number | null = null;
    private nationHighlight: NationHighlight | null = null;
    private claimsOverlay = false;
    private claimableCache: number[] = [];
    private claimCoreCache: number[] = [];
    private colorMode: ColorMode = "gradient";
    private deepZoom = 0.8;
    private tilt = 1;
    /** Fade of the province detail layer at the current zoom, 0..1. */
    private detailAlpha = 0;
    private readonly detail = new DetailLayer();
    private showFps = false;
    private fps = 0;
    private fpsFrames = 0;
    private fpsSince = 0;
    private fpsListener: ((fps: number | null) => void) | null = null;
    private colorLevel = "";
    private iconLoadVersion = -1;
    private hover: number | null = null;
    private tooltipHover: {
        site: number;
        key: number;
        x: number;
        y: number;
        since: number | null;
        cameraX: number;
        cameraY: number;
        zoom: number;
        state: GameEngine["state"];
        title: string | null;
        body: string | null;
    } | null = null;
    private dpr = 1;
    private viewW = 0;
    private viewH = 0;
    private fitted = false;
    private raf = 0;
    private destroyed = false;

    private fx: ProvinceFx[] = [];
    private floats: FloatText[] = [];
    private flakes: { x: number; y: number; r: number; vy: number; drift: number; phase: number }[] = [];
    private counterHits: CounterHit[] = [];
    private battleHits: BattleHit[] = [];
    private armyDrag: ArmyDrag | null = null;
    private assignmentHints = false;
    private lastFrame = 0;
    private readonly reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

    private pointerDown: {
        x: number;
        y: number;
        lastX: number;
        lastY: number;
        moved: boolean;
        button: number;
    } | null = null;
    private atlasVisible = true;
    /** True while the pointer is dragging the minimap to recentre the camera. */
    private miniDrag = false;
    private readonly resizeObserver: ResizeObserver;
    private readonly unsubscribe: () => void;

    constructor(
        canvas: HTMLCanvasElement,
        engine: GameEngine,
        onCellClick: (site: number, attackStateId?: number, armyId?: number) => void,
        onArmyDrop?: (armyId: number, targetStateId: number) => void,
    ) {
        this.canvas = canvas;
        this.engine = engine;
        this.onCellClick = onCellClick;
        this.onArmyDrop = onArmyDrop ?? null;
        this.readDisplaySettings();
        this.ctx = canvas.getContext("2d") as CanvasRenderingContext2D;

        const { width, height } = engine.state.graph.domain;
        this.camera = new Camera(width, height);
        this.base = document.createElement("canvas");
        this.base.width = width;
        this.base.height = height;
        this.baseCtx = this.base.getContext("2d") as CanvasRenderingContext2D;
        this.spare = document.createElement("canvas");
        this.spare.width = width;
        this.spare.height = height;
        this.spareCtx = this.spare.getContext("2d") as CanvasRenderingContext2D;
        this.lastSeason = engine.state.seasonIndex;

        this.unsubscribe = engine.subscribe((event) => this.onEngineEvent(event));
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(canvas);
        this.resize();

        canvas.addEventListener("pointerdown", this.handlePointerDown);
        canvas.addEventListener("pointermove", this.handlePointerMove);
        canvas.addEventListener("pointerup", this.handlePointerUp);
        canvas.addEventListener("pointerleave", this.handlePointerLeave);
        canvas.addEventListener("wheel", this.handleWheel, { passive: false });
        canvas.addEventListener("contextmenu", this.handleContextMenu);
        canvas.addEventListener("pointercancel", this.handlePointerCancel);
        canvas.addEventListener("lostpointercapture", this.handlePointerCancel);
        document.addEventListener("pointerover", this.handleDocumentPointer, true);
        document.addEventListener("pointermove", this.handleDocumentPointer, true);
        document.addEventListener("pointerdown", this.resetMapTooltip, true);
        document.addEventListener("wheel", this.resetMapTooltip, { capture: true, passive: true });
        document.addEventListener("scroll", this.resetMapTooltip, true);
        document.addEventListener("dragstart", this.resetMapTooltip, true);
        document.addEventListener("keydown", this.handleTooltipKey, true);
        document.addEventListener(MAP_TOOLTIP_DISMISS_EVENT, this.handleTooltipDismiss);
        window.addEventListener("blur", this.handlePointerCancel);

        this.raf = requestAnimationFrame(this.frame);
    }

    destroy(): void {
        this.destroyed = true;
        this.resetMapTooltip();
        this.fpsListener?.(null);
        this.fpsListener = null;
        cancelAnimationFrame(this.raf);
        this.unsubscribe();
        this.resizeObserver.disconnect();
        this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
        this.canvas.removeEventListener("pointermove", this.handlePointerMove);
        this.canvas.removeEventListener("pointerup", this.handlePointerUp);
        this.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
        this.canvas.removeEventListener("wheel", this.handleWheel);
        this.canvas.removeEventListener("contextmenu", this.handleContextMenu);
        this.canvas.removeEventListener("pointercancel", this.handlePointerCancel);
        this.canvas.removeEventListener("lostpointercapture", this.handlePointerCancel);
        document.removeEventListener("pointerover", this.handleDocumentPointer, true);
        document.removeEventListener("pointermove", this.handleDocumentPointer, true);
        document.removeEventListener("pointerdown", this.resetMapTooltip, true);
        document.removeEventListener("wheel", this.resetMapTooltip, true);
        document.removeEventListener("scroll", this.resetMapTooltip, true);
        document.removeEventListener("dragstart", this.resetMapTooltip, true);
        document.removeEventListener("keydown", this.handleTooltipKey, true);
        document.removeEventListener(MAP_TOOLTIP_DISMISS_EVENT, this.handleTooltipDismiss);
        window.removeEventListener("blur", this.handlePointerCancel);
    }

    public get mapMode(): MapMode {
        return this.currentMapMode;
    }

    private settleCameraZoom(): void {
        this.camera.zoom = Math.min(this.camera.maxZoom, Math.max(this.camera.zoom, 1.1));
    }

    public setMapMode(mode: MapMode): void {
        if (mode === this.currentMapMode) return;
        this.resetMapTooltip();
        this.currentMapMode = mode;
        this.syncZoomLimit();
        this.constructionDirty = true;
        this.baseDirty = true;
        this.dirtySites.clear();
        this.hover = null;
        this.counterHits = [];
        this.battleHits = [];
    }

    public get constructionKind(): BuildingKind | null {
        return this.currentConstructionKind;
    }

    public setConstructionView(kind: BuildingKind | null): void {
        if (kind === this.currentConstructionKind) return;
        this.resetMapTooltip();
        this.currentConstructionKind = kind;
        this.constructionDirty = true;
    }

    /** Show amber ＋ on empty own states only while the assignment dialog is open. */
    public setAssignmentHints(on: boolean): void {
        if (this.assignmentHints === on) return;
        this.assignmentHints = on;
        this.baseDirty = true;
        this.dirtySites.clear();
    }

    private get constructionActive(): boolean {
        return this.currentConstructionKind !== null
            && BUILDING_PROFILES[this.currentConstructionKind].scope === this.currentMapMode;
    }

    /** How far the current zoom has moved toward the angled view, 0..1. */
    private get tiltDepth(): number {
        return this.tilt >= 1 ? 0 : Math.min(1, (1 - this.tilt) / (1 - MIN_TILT));
    }

    /**
     * Screen-size keeper for world-sized widgets (army counters, battle badges,
     * floating text). At or below the old 3.5x ceiling this is exactly 1, so the
     * existing look is unchanged; beyond it the widgets stop growing.
     */
    private get uiScale(): number {
        return Math.min(1, UI_REFERENCE_ZOOM / this.camera.zoom);
    }

    /**
     * Only the province map has a detail layer, so every other mode keeps the
     * old zoom ceiling and cannot out-zoom its own artwork.
     */
    private syncZoomLimit(): void {
        const ceiling = this.currentMapMode === "province" ? DETAIL_MAX_ZOOM : null;
        if (this.camera.zoomCeiling === ceiling) return;
        this.camera.zoomCeiling = ceiling;
        if (this.viewW > 0 && this.viewH > 0) this.camera.setViewport(this.viewW, this.viewH);
    }

    private updateTilt(): void {
        const t = Math.min(1, Math.max(0,
            (this.camera.zoom - TILT_START_ZOOM) / (TILT_END_ZOOM - TILT_START_ZOOM)));
        // Quantise so wheel ticks do not repaint every frame at a new angle.
        const next = Math.round((1 - (1 - MIN_TILT) * t) * 50) / 50;
        if (next === this.tilt) return;
        this.tilt = next;
        this.camera.tilt = next;
    }

    /** Read-only inputs handed to the marker helpers in markers.ts. */
    private get markerOptions(): MarkerOptions {
        return {
            mapMode: this.currentMapMode,
            constructionActive: this.constructionActive,
            constructionKind: this.currentConstructionKind,
            constructionOverlay: this.constructionOverlay,
            zoom: this.camera.zoom,
            tilt: this.tilt,
            showEmptyHints: this.assignmentHints || this.armyDrag?.moved === true,
        };
    }

    private refreshConstructionOverlay(): void {
        if (!this.constructionDirty) return;
        this.constructionDirty = false;
        const next = this.constructionActive
            ? buildConstructionOverlay(this.engine.state, this.currentConstructionKind!) : null;
        if (next?.signature !== this.constructionOverlay?.signature) this.baseDirty = true;
        this.constructionOverlay = next;
    }

    centerOnCapital(): void {
        this.resetMapTooltip();
        const capital = this.engine.state.nations[0].capital;
        const site = this.engine.state.graph.sites[capital];
        if (!site) return;
        this.camera.centerOn(site.x, site.y);
        this.settleCameraZoom();
    }

    /**
     * Briefing inspection: centre on the geometric heart of a nation's land —
     * the average of every owned province tile's centroid — rather than its
     * capital, so scattered or oddly shaped realms frame nicely. Points are
     * unwrapped against the first province so a nation straddling the map seam
     * still averages to a sane spot.
     */
    public centerOnNation(nationId: number): void {
        const { graph, terrain, provinces } = this.engine.state;
        let anchor: Vec2 | null = null;
        let sumX = 0;
        let sumY = 0;
        let count = 0;
        for (const province of provinces) {
            if (province.owner !== nationId || !terrain.passable[province.site]) continue;
            const cell = graph.cells[province.site];
            const point = cell?.bounded ? cell.centroid : graph.sites[province.site];
            if (!point) continue;
            if (anchor === null) anchor = point;
            const delta = periodicDelta(anchor, point, graph.domain);
            sumX += delta.x;
            sumY += delta.y;
            count++;
        }
        if (anchor === null) return;
        this.resetMapTooltip();
        this.camera.centerOn(anchor.x + sumX / count, anchor.y + sumY / count);
        this.settleCameraZoom();
    }

    public setClaimFocus(stateId: number | null): void {
        this.claimFocus = stateId;
    }

    /** Briefing preview: tint and outline every province of one nation (null clears it). */
    public setNationHighlight(nationId: number | null): void {
        if (nationId === null) {
            this.nationHighlight = null;
            return;
        }
        const { graph, terrain, provinces } = this.engine.state;
        const nation = this.engine.state.nations[nationId];
        if (!nation) {
            this.nationHighlight = null;
            return;
        }
        const sites: number[] = [];
        const segments: [Vec2, Vec2][] = [];
        for (const province of provinces) {
            if (province.owner !== nationId || !terrain.passable[province.site]) continue;
            sites.push(province.site);
            const cell = graph.cells[province.site];
            if (!cell.bounded) continue;
            for (let k = 0; k < cell.neighbors.length; k++) {
                const neighbor = provinces[cell.neighbors[k]];
                if (neighbor && neighbor.owner === nationId) continue;
                segments.push([cell.polygon[k], cell.polygon[(k + 1) % cell.polygon.length]]);
            }
        }
        this.nationHighlight = { color: nationDisplayColor(this.engine.state, nationId), sites, segments };
    }

    public getColorMode(): ColorMode {
        return this.colorMode;
    }

    public getDeepZoom(): number {
        return this.deepZoom;
    }

    public getShowFps(): boolean {
        return this.showFps;
    }

    /** The HUD badge is DOM-owned; the renderer only reports measured values. */
    public setFpsListener(listener: ((fps: number | null) => void) | null): void {
        this.fpsListener = listener;
        listener?.(this.showFps ? this.fps : null);
    }

    public setShowFps(on: boolean): void {
        if (this.showFps === on) return;
        this.showFps = on;
        this.fps = 0;
        this.fpsFrames = 0;
        this.fpsSince = 0;
        this.fpsListener?.(on ? 0 : null);
        try { localStorage.setItem(FPS_STORAGE_KEY, on ? "1" : "0"); } catch { /* private mode */ }
    }

    public setColorMode(mode: ColorMode): void {
        if (this.colorMode === mode) return;
        this.colorMode = mode;
        try { localStorage.setItem("nitro-color-mode", mode); } catch { /* private mode */ }
        this.baseDirty = true;
    }

    public setDeepZoom(value: number): void {
        const next = Math.min(1.6, Math.max(0.4, value));
        if (this.deepZoom === next) return;
        this.deepZoom = next;
        try { localStorage.setItem("nitro-deep-zoom", String(next)); } catch { /* private mode */ }
        this.baseDirty = true;
    }

    private readDisplaySettings(): void {
        try {
            const mode = localStorage.getItem("nitro-color-mode");
            if (mode === "uniform" || mode === "gradient") this.colorMode = mode;
            const zoom = Number(localStorage.getItem("nitro-deep-zoom"));
            if (Number.isFinite(zoom) && zoom >= 0.4 && zoom <= 1.6) this.deepZoom = zoom;
            this.showFps = localStorage.getItem(FPS_STORAGE_KEY) === "1";
        } catch { /* private mode */ }
    }

    private tintAlpha(): number {
        if (this.colorMode === "uniform") return 0.34;
        if (this.camera.zoom <= this.deepZoom) return 0.5;
        return 0.22;
    }

    private landFactor(): number {
        if (this.colorMode === "uniform") return 0.86;
        if (this.camera.zoom <= this.deepZoom) return 0.76;
        return 0.92;
    }

    /** Claims management mode: pulse every claimable state in gold on the state map. */
    public setClaimsOverlay(on: boolean): void {
        if (this.claimsOverlay === on) return;
        this.claimsOverlay = on;
        this.refreshClaimCaches();
    }

    private refreshClaimCaches(): void {
        if (!this.claimsOverlay) {
            this.claimableCache = [];
            this.claimCoreCache = [];
            return;
        }
        const state = this.engine.state;
        this.claimableCache = claimableStateIds(state, 0);
        this.claimCoreCache = state.states.filter((region) => isPlayerState(state, region.id)).map((region) => region.id);
    }

    /** Pre-game briefing hides the world atlas and its hit area. */
    public setWorldAtlasVisible(visible: boolean): void {
        this.atlasVisible = visible;
        if (!visible) this.miniDrag = false;
    }

    /** Viewport-space bounds of the minimap; null while the atlas is hidden. */
    public worldAtlasViewportRect(): { x: number; y: number; w: number; h: number } | null {
        if (!this.atlasVisible) return null;
        const rect = this.canvas.getBoundingClientRect();
        const atlas = this.atlasRect();
        return { x: rect.left + atlas.x, y: rect.top + atlas.y, w: atlas.w, h: atlas.h };
    }

    public centerOnSite(site: number): void {
        this.resetMapTooltip();
        const point = this.engine.state.graph.sites[site];
        this.camera.centerOn(point.x, point.y);
        this.camera.zoom = Math.min(this.camera.maxZoom, Math.max(this.camera.minZoom, this.camera.zoom, 1.4));
    }

    public isSiteVisible(site: number): boolean {
        if (this.viewW <= 0 || this.viewH <= 0) return true;
        const point = this.engine.state.graph.sites[site];
        const delta = periodicDelta(
            { x: this.camera.x, y: this.camera.y },
            point,
            this.engine.state.graph.domain,
        );
        return Math.abs(delta.x) <= this.viewW / (2 * this.camera.zoom) &&
            Math.abs(delta.y) <= this.viewH / (2 * this.camera.zoom * this.tilt);
    }

    zoomBy(factor: number): void {
        this.resetMapTooltip();
        this.camera.zoomAt(this.viewW / 2, this.viewH / 2, factor, this.viewW, this.viewH);
    }

    fitMap(): void {
        this.resetMapTooltip();
        this.camera.fit(this.viewW, this.viewH);
    }

    private resize(): void {
        this.resetMapTooltip();
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.viewW = rect.width;
        this.viewH = rect.height;
        this.canvas.width = Math.round(rect.width * this.dpr);
        this.canvas.height = Math.round(rect.height * this.dpr);
        if (!this.fitted) {
            this.camera.fit(this.viewW, this.viewH);
            this.fitted = true;
        } else {
            // A resized window changes the zoom ceiling; pull the camera back under it.
            this.camera.setViewport(this.viewW, this.viewH);
        }
    }

    // ---- input ----

    private atlasRect(): { x: number; y: number; w: number; h: number } {
        const { width, height } = this.engine.state.graph.domain;
        const h = (ATLAS_W * height) / width;
        return { x: this.viewW - ATLAS_W - 16, y: this.viewH - h - 16, w: ATLAS_W, h };
    }

    private insideAtlas(sx: number, sy: number): boolean {
        if (!this.atlasVisible) return false;
        const atlas = this.atlasRect();
        return sx >= atlas.x && sx <= atlas.x + atlas.w && sy >= atlas.y && sy <= atlas.y + atlas.h;
    }

    private hitTest(sx: number, sy: number): number {
        const { graph } = this.engine.state;
        const world = this.camera.screenToWorld(sx, sy, this.viewW, this.viewH);
        const { width, height } = graph.domain;
        // Both axes wrap: the camera pans with `pMod` on both, so clamping y
        // would miss provinces near the north/south seam.
        const point: Vec2 = {
            x: ((world.x % width) + width) % width,
            y: ((world.y % height) + height) % height,
        };
        let best = 0;
        let bestDist = Infinity;
        for (let site = 0; site < graph.sites.length; site++) {
            const d = periodicDistance(point, graph.sites[site], graph.domain);
            if (d < bestDist) {
                bestDist = d;
                best = site;
            }
        }
        return best;
    }

    /** Map province under a client-space point; -1 when outside the map. */
    public siteAtClient(clientX: number, clientY: number): number {
        const rect = this.canvas.getBoundingClientRect();
        return this.hitTest(clientX - rect.left, clientY - rect.top);
    }

    private counterAt(sx: number, sy: number): CounterHit | null {
        for (let i = this.counterHits.length - 1; i >= 0; i--) {
            const hit = this.counterHits[i];
            if (sx >= hit.x && sx <= hit.x + hit.w && sy >= hit.y && sy <= hit.y + hit.h) return hit;
        }
        return null;
    }

    private handlePointerDown = (event: PointerEvent): void => {
        this.resetMapTooltip();
        const rect = this.canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;
        if (this.insideAtlas(sx, sy)) {
            // The minimap doubles as navigation: click or drag to recentre.
            this.miniDrag = true;
            this.jumpMini(sx, sy);
            this.canvas.setPointerCapture(event.pointerId);
            return;
        }
        const counter = event.button === 0 && !this.constructionActive && !this.claimsOverlay
            ? this.counterAt(sx, sy)
            : null;
        const army = counter ? this.engine.state.armies.get(counter.armyId) : undefined;
        if (counter && army && armyCanJoinAssault(this.engine.state, counter.armyId)) {
            this.armyDrag = {
                armyId: counter.armyId,
                fromState: army.stateId,
                startX: sx,
                startY: sy,
                moved: false,
                targetState: null,
                valid: false,
                mode: null,
            };
        }
        if (!this.armyDrag) {
            this.pointerDown = { x: sx, y: sy, lastX: sx, lastY: sy, moved: false, button: event.button };
        }
        this.canvas.setPointerCapture(event.pointerId);
    };

    private handlePointerMove = (event: PointerEvent): void => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;

        if (this.miniDrag) {
            this.jumpMini(sx, sy);
            return;
        }
        if (this.armyDrag) {
            const drag = this.armyDrag;
            if (!drag.moved && Math.abs(sx - drag.startX) + Math.abs(sy - drag.startY) > 8) {
                drag.moved = true;
                this.baseDirty = true;
            }
            if (drag.moved) {
                const site = this.hitTest(sx, sy);
                const stateId = this.engine.state.provinces[site]?.stateId ?? -1;
                drag.targetState = stateId >= 0 ? stateId : null;
                if (stateId < 0) {
                    drag.mode = null;
                    drag.valid = false;
                } else if (stateOwner(this.engine.state, stateId) === 0) {
                    drag.mode = "move";
                    drag.valid = canAssignLegion(this.engine.state, drag.armyId, stateId);
                } else {
                    drag.mode = "attack";
                    drag.valid = canAttackWithArmy(this.engine.state, drag.armyId, stateId);
                }
                this.resetMapTooltip();
            }
            return;
        }
        const pointer = this.pointerDown;
        if (pointer) {
            const dx = sx - pointer.lastX;
            const dy = sy - pointer.lastY;
            if (Math.abs(sx - pointer.x) + Math.abs(sy - pointer.y) > 5) pointer.moved = true;
            if (pointer.moved) this.camera.pan(dx, dy);
            pointer.lastX = sx;
            pointer.lastY = sy;
            return;
        }
        if (event.buttons || this.insideAtlas(sx, sy)) {
            this.handlePointerLeave();
            return;
        }
        this.hover = this.hitTest(sx, sy);
        if (this.currentConstructionKind !== null) {
            this.resetMapTooltip();
            return;
        }
        const key = this.currentMapMode === "state"
            ? this.engine.state.provinces[this.hover]?.stateId ?? this.hover
            : this.hover;
        const pending = this.tooltipHover;
        if (pending && pending.key === key && this.tooltipViewUnchanged()
            && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) <= MAP_HOVER_SLOP) return;
        this.resetMapTooltip();
        this.tooltipHover = {
            site: this.hover, key, x: event.clientX, y: event.clientY, since: null,
            cameraX: this.camera.x, cameraY: this.camera.y, zoom: this.camera.zoom,
            state: this.engine.state, title: null, body: null,
        };
    };

    private handlePointerUp = (event: PointerEvent): void => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = event.clientX - rect.left;
        const sy = event.clientY - rect.top;
        if (this.miniDrag) {
            this.miniDrag = false;
            this.canvas.releasePointerCapture(event.pointerId);
            return;
        }
        if (this.armyDrag) {
            const drag = this.armyDrag;
            this.armyDrag = null;
            if (drag.moved) {
                this.baseDirty = true;
                if (drag.valid && drag.targetState !== null) this.onArmyDrop?.(drag.armyId, drag.targetState);
                this.resetMapTooltip();
            } else {
                const counter = this.counterAt(sx, sy);
                if (counter) this.onCellClick(counter.site, undefined, counter.armyId);
                else this.onCellClick(this.hitTest(sx, sy));
            }
        } else if (this.pointerDown && !this.pointerDown.moved) {
            if (this.pointerDown.button === 2) {
                this.onCellClick(-1);
            } else {
                const battle = this.battleHits.find((hit) =>
                    sx >= hit.x && sx <= hit.x + hit.w && sy >= hit.y && sy <= hit.y + hit.h);
                const counter = this.counterAt(sx, sy);
                if (battle) {
                    this.onCellClick(battle.site, battle.stateId);
                } else if (counter) {
                    this.onCellClick(counter.site, undefined, counter.armyId);
                } else {
                    this.onCellClick(this.hitTest(sx, sy));
                }
            }
        }
        this.pointerDown = null;
        this.canvas.releasePointerCapture(event.pointerId);
    };

    private handlePointerLeave = (): void => {
        this.hover = null;
        this.resetMapTooltip();
    };

    private handlePointerCancel = (): void => {
        this.pointerDown = null;
        this.miniDrag = false;
        if (this.armyDrag?.moved) this.baseDirty = true;
        this.armyDrag = null;
        this.handlePointerLeave();
    };

    /** Centre the map camera on the world point under a minimap pixel. */
    private jumpMini(sx: number, sy: number): void {
        this.resetMapTooltip();
        const atlas = this.atlasRect();
        const { width, height } = this.engine.state.graph.domain;
        this.camera.centerOn(
            ((sx - atlas.x) / atlas.w) * width,
            ((sy - atlas.y) / atlas.h) * height,
        );
    }

    private handleWheel = (event: WheelEvent): void => {
        this.resetMapTooltip();
        event.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        this.camera.zoomAt(
            event.clientX - rect.left,
            event.clientY - rect.top,
            Math.exp(-event.deltaY * 0.0012),
            this.viewW,
            this.viewH,
        );
    };

    private handleContextMenu = (event: Event): void => {
        event.preventDefault();
    };

    // ---- delayed map details (one frame clock, no timers or layout polling) ----

    private requestMapTooltip(detail: MapTooltipRequest): void {
        document.dispatchEvent(new CustomEvent<MapTooltipRequest>(MAP_TOOLTIP_EVENT, { detail }));
    }

    private readonly resetMapTooltip = (): void => {
        const shown = this.tooltipHover !== null && this.tooltipHover.title !== null;
        this.tooltipHover = null;
        if (shown) this.requestMapTooltip({ action: "hide", anchor: this.canvas });
    };

    private readonly handleTooltipDismiss = (event: Event): void => {
        if ((event as CustomEvent<{ anchor: HTMLCanvasElement }>).detail?.anchor === this.canvas) this.resetMapTooltip();
    };

    private readonly handleDocumentPointer = (event: PointerEvent): void => {
        if (event.target !== this.canvas || event.buttons) this.handlePointerLeave();
    };

    private readonly handleTooltipKey = (event: KeyboardEvent): void => {
        if (["Escape", "Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) this.resetMapTooltip();
    };

    private tooltipViewUnchanged(): boolean {
        const pending = this.tooltipHover;
        return pending !== null && pending.state === this.engine.state
            && pending.cameraX === this.camera.x && pending.cameraY === this.camera.y && pending.zoom === this.camera.zoom;
    }

    private updateMapTooltip(now: number): void {
        const pending = this.tooltipHover;
        if (!pending) return;
        if (!this.tooltipViewUnchanged() || this.currentConstructionKind !== null
            || this.hover === null || this.pointerDown) {
            this.resetMapTooltip();
            return;
        }
        const state = this.engine.state;
        if (this.currentMapMode === "state") {
            // One-shot aggregate snapshot: computed at hover, never refreshed while shown.
            if (pending.title !== null) return;
            if (state.provinces[this.hover]?.stateId !== pending.key) {
                this.resetMapTooltip();
                return;
            }
            pending.since ??= now;
            if (now - pending.since < MAP_HOVER_DELAY) return;
            const region = state.states[pending.key];
            const summary = region ? stateSummary(state, region.id) : null;
            if (!region || !summary) {
                this.resetMapTooltip();
                return;
            }
            const chips = (ids: number[]): string => ids.length
                ? ids.map((id) => chipToken(nationDisplayColor(state, id), state.nations[id].name)).join(" ")
                : t("misc.common.none");
            const control = summary.control.length
                ? summary.control.map((entry) => `${chipToken(nationDisplayColor(state, entry.nation), state.nations[entry.nation].name)} ${entry.percent}%`).join(" / ")
                : t("misc.common.none");
            const title = escapeGameText(region.name);
            const body = t("misc.render.stateTooltip", {
                cores: chips(summary.cores),
                owners: chips(summary.owners),
                control,
                claimants: chips(summary.claimants),
            });
            pending.title = title;
            pending.body = body;
            this.requestMapTooltip({ action: "show", anchor: this.canvas, x: pending.x, y: pending.y,
                source: { kind: "state", site: pending.site, title, body } });
            return;
        }
        if (this.currentMapMode === "resource") {
            if (this.hover !== pending.site) {
                this.resetMapTooltip();
                return;
            }
            pending.since ??= now;
            if (now - pending.since < MAP_HOVER_DELAY) return;
            const province = state.provinces[pending.site];
            if (!province) {
                this.resetMapTooltip();
                return;
            }
            const output = provinceResourceOutput(state, province);
            const biome = state.terrain.biomeAt(pending.site);
            const terrain = BIOME_ZH[biome] ?? BIOME_PROFILES[biome].name;
            const none = t("misc.common.none");
            const raw = province.deposits.raw > 0
                ? `${t("misc.render.resourceLevel", { level: province.deposits.raw })} ${t("misc.render.resourceOutput", { value: output.raw.toFixed(1) })}`
                : none;
            const foodOutput = output.food + output.farmFood;
            const food = province.deposits.food > 0
                ? `${t("misc.render.resourceLevel", { level: province.deposits.food })} ${t("misc.render.resourceOutput", { value: foodOutput.toFixed(1) })}`
                : foodOutput > 0 ? t("misc.render.resourceOutput", { value: foodOutput.toFixed(1) }) : none;
            const title = escapeGameText(province.name);
            const body = t("misc.render.resourceTooltip", { terrain: escapeGameText(terrain), raw, food });
            if (title === pending.title && body === pending.body) return;
            pending.title = title;
            pending.body = body;
            this.requestMapTooltip({ action: "show", anchor: this.canvas, x: pending.x, y: pending.y,
                source: { kind: "province", site: pending.site, title, body } });
            return;
        }
        if (this.hover !== pending.site) {
            this.resetMapTooltip();
            return;
        }
        pending.since ??= now;
        if (now - pending.since < MAP_HOVER_DELAY) return;
        const province = state.provinces[pending.site];
        const region = state.states[province.stateId];
        const title = escapeGameText(province.name);
        const body = t("misc.render.provinceTooltip", {
            region: escapeGameText(region?.name ?? t("misc.render.unassignedState")),
            owner: escapeGameText(ownerName(state, province.owner)),
            legal: escapeGameText(ownerName(state, province.legalOwner)),
        });
        // Refresh stationary details without repeated DOM writes or measurements.
        if (title === pending.title && body === pending.body) return;
        pending.title = title;
        pending.body = body;
        this.requestMapTooltip({ action: "show", anchor: this.canvas, x: pending.x, y: pending.y,
            source: { kind: "province", site: pending.site, title, body } });
    }

    // ---- engine events ----

    /** Deployable units are stationed at state centres; reserve units have no map marker. */
    private armySite(army: Army): number {
        if (army.stateId < 0) return -1;
        return this.engine.state.states[army.stateId]?.center ?? -1;
    }

    private markDirty(site: number): void {
        // A center capture can recolor an entire state, not just this cell.
        if (this.currentMapMode === "state") this.baseDirty = true;
        this.dirtySites.add(site);
        for (const neighbor of this.engine.state.graph.cells[site].neighbors) {
            this.dirtySites.add(neighbor);
        }
    }

    private onEngineEvent(event: EngineEvent): void {
        const now = performance.now();
        const { graph } = this.engine.state;
        switch (event.type) {
            case "state": {
                this.constructionDirty = true;
                const signature = this.engine.state.claims
                    .filter((claim) => claim.nation === 0)
                    .map((claim) => claim.stateId).join(",");
                if (signature !== this.claimSignature) {
                    this.claimSignature = signature;
                    this.baseDirty = true;
                }
                if (this.claimsOverlay) this.refreshClaimCaches();
                break;
            }
            case "relations": {
                // Nation colours and the nation list changed; terrain/name cache must be repainted.
                this.baseDirty = true;
                break;
            }
            case "combat": {
                const province = this.engine.state.states[event.stateId].center;
                const site = graph.sites[province];
                // One cue per besieged state centre per tick.
                if (!this.fx.some((fx) => fx.kind === "combat" && fx.province === province)) {
                    this.fx.push({ kind: "combat", province, start: now, dur: 420, color: "#f85149" });
                }
                const garrisonLoss = Math.max(0, event.garrisonBefore - event.garrisonAfter);
                const title = event.outcome === "captured"
                    ? t("misc.digest.outcome.captured")
                    : event.outcome === "repelled"
                        ? t("misc.digest.outcome.repelled")
                        : garrisonLoss > 0
                            ? t("misc.render.combat.garrison", { count: garrisonLoss })
                            : t("misc.render.combat.defenders", { count: event.defenderLoss });
                this.floats.push({ x: site.x + 12, y: site.y - 20, text: title, color: "#f85149", start: now, dur: 1050 });
                break;
            }
            case "capture": {
                this.constructionDirty = true;
                if (this.claimsOverlay) this.refreshClaimCaches();
                if (event.eliminated !== null) this.baseDirty = true;
                else this.markDirty(event.province);
                this.fx.push({ kind: "capture", province: event.province, start: now, dur: 650, color: nationDisplayColor(this.engine.state, event.nationId) });
                break;
            }
            case "deploy": {
                const province = this.engine.state.nations[event.nationId].capital;
                this.fx.push({ kind: "recruit", province, start: now, dur: 340, color: "#3fb950" });
                break;
            }
            case "build": {
                this.constructionDirty = true;
                if (this.constructionActive) break;
                if (BUILDING_PROFILES[event.kind].scope === "state") {
                    this.baseDirty = true;
                    this.dirtySites.clear();
                } else {
                    this.markDirty(event.province);
                }
                break;
            }
            case "war":
            case "peace": {
                this.baseDirty = true;
                break;
            }
            case "battle-start":
            case "battle-end": {
                // The contested-state hatch is baked into the base land layer.
                this.baseDirty = true;
                break;
            }
            case "day": {
                // Snow cover only changes with the season; ordinary days leave
                // the base layer untouched.
                if (event.seasonIndex !== this.lastSeason) {
                    this.lastSeason = event.seasonIndex;
                    this.baseDirty = true;
                }
                break;
            }
            default:
                break;
        }
    }

    // ---- base layer ----

    /** Frame slices stay small enough to keep input and combat FX responsive. */
    private static readonly BASE_BUDGET_MS = 4;
    /** The first build has no previous frame to show, so spend the frame and avoid a long blank map. */
    private static readonly FIRST_BASE_BUDGET_MS = 14;
    /** Always make some progress even when the frame budget is eaten by load; keeps rebuilds deterministic. */
    private static readonly MIN_BASE_STEPS = 8;
    private static readonly CELL_CHUNK = 24;
    private static readonly PROVINCE_CHUNK = 32;
    private baseReady = false;

    private beginBaseRebuild(): void {
        this.baseDirty = false;
        this.dirtySites.clear();
        this.baseBuild = this.rebuildBaseSteps(this.spareCtx);
    }

    /** Advance the staged rebuild within a frame budget; swap buffers only when complete. */
    private advanceBaseRebuild(): void {
        if (!this.baseBuild) return;
        const budget = this.baseReady ? MapRenderer.BASE_BUDGET_MS : MapRenderer.FIRST_BASE_BUDGET_MS;
        const deadline = performance.now() + budget;
        let steps = 0;
        do {
            steps++;
            if (this.baseBuild.next().done) {
                this.baseBuild = null;
                const base = this.base;
                this.base = this.spare;
                this.spare = base;
                const ctx = this.baseCtx;
                this.baseCtx = this.spareCtx;
                this.spareCtx = ctx;
                this.baseReady = true;
                return;
            }
        } while (steps < MapRenderer.MIN_BASE_STEPS || performance.now() < deadline);
    }

    private *rebuildBaseSteps(ctx: CanvasRenderingContext2D): Generator<void, void, void> {
        const { graph, terrain, provinces, seasonIndex } = this.engine.state;
        const { width, height } = graph.domain;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);

        for (let from = 0; from < graph.cells.length; from += MapRenderer.CELL_CHUNK) {
            drawBiomes(ctx, graph, terrain, width, height, seasonIndex, from, Math.min(graph.cells.length, from + MapRenderer.CELL_CHUNK));
            yield;
        }

        if (this.currentMapMode === "state") {
            for (let from = 0; from < provinces.length; from += MapRenderer.PROVINCE_CHUNK) {
                const to = Math.min(provinces.length, from + MapRenderer.PROVINCE_CHUNK);
                for (let i = from; i < to; i++) this.paintStateProvince(ctx, provinces[i]);
                yield;
            }
            drawClaimLand(ctx, this.engine.state);
        } else {
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.imageSmoothingEnabled = false;
            for (let from = 0; from < graph.cells.length; from += MapRenderer.CELL_CHUNK) {
                const to = Math.min(graph.cells.length, from + MapRenderer.CELL_CHUNK);
                for (let i = from; i < to; i++) {
                    const site = graph.cells[i].site;
                    const province = provinces[site];
                    drawTerrainGroundCell(
                        ctx, graph, terrain, site,
                        province ? terrainCityOf(province) : "none",
                        this.camera.zoom > this.deepZoom,
                    );
                }
                yield;
            }
            ctx.restore();
            for (let from = 0; from < provinces.length; from += MapRenderer.PROVINCE_CHUNK) {
                const to = Math.min(provinces.length, from + MapRenderer.PROVINCE_CHUNK);
                for (let i = from; i < to; i++) this.paintProvinceTint(ctx, provinces[i]);
                yield;
            }
            ctx.globalAlpha = 1;
        }

        drawWarStripes(ctx, this.engine.state);
        drawConstructionLand(ctx, this.engine.state, this.constructionActive ? this.constructionOverlay : null);
        yield;
        drawEdges(ctx, this.engine.state, provinces.map((province) => province.site), this.currentMapMode);
        yield;
        for (let from = 0; from < provinces.length; from += MapRenderer.PROVINCE_CHUNK) {
            const to = Math.min(provinces.length, from + MapRenderer.PROVINCE_CHUNK);
            for (let i = from; i < to; i++) {
                drawProvinceMarkers(ctx, this.engine.state, provinces[i].site, this.markerOptions);
                drawResourceMarkers(ctx, this.engine.state, provinces[i].site, this.markerOptions);
            }
            yield;
        }
    }

    private paintStateProvince(ctx: CanvasRenderingContext2D, province: Province): void {
        const { graph, terrain, provinces, states } = this.engine.state;
        const { width, height } = graph.domain;
        const cell = graph.cells[province.site];
        if (!terrain.passable[province.site] || !cell.bounded) return;
        const region = states[province.stateId];
        const occupied = region && province.owner !== provinces[region.center].owner;
        const owner = occupied || !region ? province.owner : provinces[region.center].owner;
        if (this.currentMapMode === "resource") {
            const tint = resourceTint(province);
            ctx.globalAlpha = tint ? tint.alpha + 0.1 : 0.12;
            ctx.fillStyle = tint?.color ?? "#6e7681";
        } else {
            ctx.globalAlpha = 1;
            ctx.fillStyle = this.stateColor(owner, province.stateId, this.landFactor());
        }
        fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
        ctx.globalAlpha = 1;
        if (!occupied) return;
        ctx.save();
        ctx.beginPath();
        addWrappedPolygonPath(ctx, cell.polygon, width, height);
        ctx.clip();
        ctx.strokeStyle = "rgba(13, 17, 23, 0.28)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let x = -height; x < width; x += 12) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x + height, height);
        }
        ctx.stroke();
        ctx.restore();
    }

    private paintProvinceTint(ctx: CanvasRenderingContext2D, province: Province): void {
        const { graph, terrain } = this.engine.state;
        const { width, height } = graph.domain;
        if (!terrain.passable[province.site]) return;
        const cell = graph.cells[province.site];
        if (!cell.bounded) return;
        if (this.currentMapMode === "resource") {
            const tint = resourceTint(province);
            if (!tint) return;
            ctx.globalAlpha = tint.alpha;
            ctx.fillStyle = tint.color;
        } else {
            if (province.owner === NEUTRAL) return;
            ctx.globalAlpha = this.tintAlpha();
            ctx.fillStyle = nationDisplayColor(this.engine.state, province.owner);
        }
        fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
    }

    private stateColor(owner: number, stateId: number, factor = 1): string {
        const color = nationDisplayColor(this.engine.state, owner);
        const rgb = Number.parseInt(color.slice(1), 16);
        const shade = (((stateId + 1) * 37) % 11 - 5) * 0.022;
        const channel = (shift: number): number => {
            const value = (rgb >> shift) & 255;
            const shaded = shade > 0 ? value + (255 - value) * shade : value * (1 + shade);
            return Math.round(shaded * factor);
        };
        return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
    }

    /**
     * Repaint only changed provinces (plus their neighbors, whose shared
     * borders may change). Everything is clipped to the dirty region so
     * strokes cannot bleed into untouched cells.
     */
    private repaintDirty(): void {
        if (this.currentMapMode === "state" || this.constructionActive) {
            this.baseDirty = true;
            return;
        }
        const { graph, terrain, provinces } = this.engine.state;
        const { width, height } = graph.domain;
        const ctx = this.baseCtx;
        const sites = [...this.dirtySites];
        this.dirtySites.clear();

        ctx.save();
        ctx.beginPath();
        for (const site of sites) {
            const cell = graph.cells[site];
            if (cell.bounded) addWrappedPolygonPath(ctx, cell.polygon, width, height);
        }
        ctx.clip();

        for (const site of sites) {
            const cell = graph.cells[site];
            if (!cell.bounded) continue;
            ctx.fillStyle = cellFillColor(terrain, site, this.engine.state.seasonIndex);
            fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
            const snow = terrain.snowCover[site];
            if (snow > 0) {
                ctx.fillStyle = snow >= 2 ? "rgba(255, 255, 255, 0.9)" : "rgba(255, 255, 255, 0.5)";
                fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
            }
        }

        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = false;
        for (const site of sites) {
            const province = provinces[site];
            drawTerrainGroundCell(
                ctx, graph, terrain, site,
                province ? terrainCityOf(province) : "none",
                this.camera.zoom > this.deepZoom,
            );
        }
        for (const site of sites) this.paintProvinceTint(ctx, provinces[site]);
        ctx.globalAlpha = 1;

        drawEdges(ctx, this.engine.state, sites, this.currentMapMode);
        // A marker in a clean neighbor may extend into the clipped dirty area.
        for (const province of provinces) {
            drawProvinceMarkers(ctx, this.engine.state, province.site, this.markerOptions);
            drawResourceMarkers(ctx, this.engine.state, province.site, this.markerOptions);
        }
        ctx.restore();
    }

    // ---- frame ----

    private frame = (now: number): void => {
        if (this.destroyed) return;
        this.raf = requestAnimationFrame(this.frame);
        this.updateMapTooltip(now);
        if (this.viewW === 0) return;
        this.syncZoomLimit();
        this.updateTilt();
        this.detailAlpha = this.currentMapMode === "province" ? detailOpacity(this.camera.zoom) : 0;
        // Coalesce partial-day events so cached fills and labels share the latest capacity.
        this.refreshConstructionOverlay();
        const detail = this.camera.zoom > this.deepZoom;
        const mode = this.colorMode === "uniform" ? "u" : detail ? "g" : "d";
        const level = `${mode}-${detail ? 1 : 0}`;
        if (level !== this.colorLevel) {
            this.colorLevel = level;
            this.baseDirty = true;
        }
        // Marker icons load asynchronously; repaint once when the artwork arrives.
        if (this.iconLoadVersion !== iconVersion()) {
            this.iconLoadVersion = iconVersion();
            this.baseDirty = true;
        }
        if (this.baseDirty && !this.baseBuild) this.beginBaseRebuild();
        if (this.baseBuild) this.advanceBaseRebuild();
        else if (this.dirtySites.size > 0) {
            this.repaintDirty();
            if (this.baseDirty && !this.baseBuild) {
                this.beginBaseRebuild();
                this.advanceBaseRebuild();
            }
        }

        const dt = this.lastFrame === 0 ? 16 : Math.min(50, now - this.lastFrame);
        this.lastFrame = now;

        if (this.showFps) {
            if (this.fpsSince === 0) this.fpsSince = now;
            this.fpsFrames++;
            const span = now - this.fpsSince;
            if (span >= 400) {
                this.fps = Math.round((this.fpsFrames * 1000) / span);
                this.fpsFrames = 0;
                this.fpsSince = now;
                this.fpsListener?.(this.fps);
            }
        }

        this.fx = this.fx.filter((effect) => now - effect.start < effect.dur);
        this.floats = this.floats.filter((text) => now - text.start < text.dur);

        const { graph } = this.engine.state;
        const { width, height } = graph.domain;
        const ctx = this.ctx;
        const cam = this.camera;

        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.fillStyle = "#0d1117";
        ctx.fillRect(0, 0, this.viewW, this.viewH);


        const minX = cam.x - this.viewW / (2 * cam.zoom);
        const maxX = cam.x + this.viewW / (2 * cam.zoom);
        const minY = cam.y - this.viewH / (2 * cam.zoom * this.tilt);
        const maxY = cam.y + this.viewH / (2 * cam.zoom * this.tilt);
        const offsets: [number, number][] = [];
        for (let ox = Math.floor(minX / width); ox <= Math.floor(maxX / width); ox++) {
            for (let oy = Math.floor(minY / height); oy <= Math.floor(maxY / height); oy++) {
                offsets.push([ox * width, oy * height]);
            }
        }

        ctx.setTransform(
            this.dpr * cam.zoom, 0, 0, this.dpr * cam.zoom * this.tilt,
            this.dpr * (this.viewW / 2 - cam.x * cam.zoom),
            this.dpr * (this.viewH / 2 - cam.y * cam.zoom * this.tilt),
        );

        // Deep zoom scales the cached bitmap up; keep its pixel sprites crisp
        // without changing the smooth overview look at normal magnification.
        ctx.imageSmoothingEnabled = cam.zoom <= 1.5;
        for (const [ox, oy] of offsets) ctx.drawImage(this.base, ox, oy);
        ctx.imageSmoothingEnabled = true;
        const visibleSites = this.currentMapMode === "state" ? [] : this.visibleSites();
        if (this.detailAlpha > 0) {
            // Two rasters per frame while the layer is fading in, so the first
            // zoom-in does not sit on blocky base art.
            this.detail.prepare(
                this.engine.state, minX, maxX, minY, maxY,
                this.detailAlpha < 1 ? 2 : 1,
            );
            for (const [ox, oy] of offsets) {
                ctx.save();
                ctx.translate(ox, oy);
                this.detail.drawGround(ctx, this.engine.state, visibleSites, this.detailAlpha);
                this.detail.drawBuildings(
                    ctx, visibleSites, this.detailAlpha, this.tilt,
                    minX - ox, maxX - ox, minY - oy, maxY - oy,
                    180,
                );
                this.detail.drawOverlay(ctx, this.engine.state, visibleSites, this.detailAlpha, cam.zoom);
                ctx.restore();
            }
        }
        // L1 terrain stacks hand over to the detail ground as it fades in. The
        // town models inside the stamp are part of the province-scale artwork
        // and must not survive into the detail view, so they go first.
        const terrainAlpha = Math.max(0, 1 - this.detailAlpha * 1.6);
        for (const [ox, oy] of offsets) {
            ctx.save();
            ctx.translate(ox, oy);
            this.drawTerrainObjects(ctx, visibleSites, terrainAlpha);
            this.drawCityLayer(ctx, visibleSites);
            if (this.nationHighlight) {
                drawNationHighlight(ctx, this.engine.state, now, this.nationHighlight, this.reduceMotion);
            }
            if (this.claimsOverlay && this.currentMapMode === "state") {
                drawClaimCoreLand(ctx, this.engine.state, this.claimCoreCache);
                if (this.claimableCache.length > 0) {
                    drawClaimablePulse(ctx, this.engine.state, now, this.claimableCache, this.reduceMotion, true);
                }
            }
            drawClaimFocus(ctx, this.engine.state, this.claimFocus, this.currentMapMode);
            ctx.restore();
        }

        const state = this.engine.state;
        const selected = state.selected;
        const tactical = this.currentMapMode === "province";

        this.counterHits = [];
        this.battleHits = [];
        for (const [ox, oy] of offsets) {
            ctx.save();
            ctx.translate(ox, oy);

            for (const effect of this.fx) {
                const cell = graph.cells[effect.province];
                if (!cell.bounded) continue;
                const p = Math.min(1, Math.max(0, (now - effect.start) / effect.dur));
                if (effect.kind === "combat") {
                    if (!tactical) continue;
                    // One soft pulse, not a strobe: the badge ring carries the attack cue.
                    ctx.globalAlpha = 0.34 * Math.sin(p * Math.PI);
                    ctx.fillStyle = "#ffffff";
                    fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
                    ctx.globalAlpha = 1;
                } else if (effect.kind === "capture") {
                    const center = graph.sites[effect.province];
                    const ui = this.uiScale;
                    ctx.globalAlpha = 1 - p;
                    ctx.strokeStyle = effect.color;
                    ctx.lineWidth = 3 * ui;
                    ctx.beginPath();
                    ctx.arc(center.x, center.y, (12 + p * 55) * ui, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.globalAlpha = 1;
                }
            }

            const sameState = this.currentMapMode === "state" && this.hover !== null && selected !== null
                && state.provinces[this.hover].stateId >= 0
                && state.provinces[this.hover].stateId === state.provinces[selected].stateId;
            if (this.hover !== null && this.hover !== selected && !sameState) {
                this.highlightSite(ctx, this.hover, false);
            }
            if (selected !== null) this.highlightSite(ctx, selected, true);
            ctx.restore();
        }

        drawRegionMarkers(ctx, this.engine.state, this.markerOptions, minX, maxX, minY, maxY);
        drawProvinceCapacityMarkers(ctx, this.engine.state, this.markerOptions, minX, maxX, minY, maxY);

        for (const [ox, oy] of offsets) {
            ctx.save();
            ctx.translate(ox, oy);
            this.drawPendingStateBorders(ctx, now);
            this.drawBattleCues(ctx, ox, oy);
            if (!tactical) {
                ctx.restore();
                continue;
            }

            for (const army of state.armies.values()) {
                if (army.boundState !== undefined) continue;
                const site = this.armySite(army);
                if (site < 0) continue;
                const fighting = this.fx.some((effect) => effect.kind === "combat" && effect.province === site);
                this.drawArmyCounter(ctx, army, now, fighting, ox, oy);
            }
            this.drawPendingDeploys(ctx);

            for (const text of this.floats) {
                const p = (now - text.start) / text.dur;
                if (p < 0) continue;
                const ui = this.uiScale;
                ctx.save();
                if (ui < 1) {
                    ctx.translate(text.x, text.y);
                    ctx.scale(ui, ui);
                    ctx.translate(-text.x, -text.y);
                }
                ctx.globalAlpha = 1 - p * p;
                ctx.font = "700 17px system-ui, sans-serif";
                ctx.textAlign = "center";
                ctx.lineWidth = 3;
                ctx.strokeStyle = "rgba(13,17,23,0.9)";
                ctx.strokeText(text.text, text.x, text.y - p * 34);
                ctx.fillStyle = text.color;
                ctx.fillText(text.text, text.x, text.y - p * 34);
                ctx.restore();
            }

            ctx.restore();
        }

        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        if (this.tilt < 1) {
            // Faint distance haze sells the angled overhead view.
            const haze = ctx.createLinearGradient(0, 0, 0, this.viewH * 0.4);
            const alpha = 0.28 * this.tiltDepth;
            haze.addColorStop(0, `rgba(13, 17, 23, ${alpha})`);
            haze.addColorStop(1, "rgba(13, 17, 23, 0)");
            ctx.fillStyle = haze;
            ctx.fillRect(0, 0, this.viewW, this.viewH * 0.4);
        }
        this.drawSnow(ctx, now, dt);
        drawAttackArrows(ctx, collectAttackArrows(state, this.armyDrag), this.arrowView, now);
        this.drawWorldAtlas(ctx, minX, maxX, minY, maxY);
    };

    /** Projection inputs for the screen-space arrow layer. */
    private get arrowView(): ArrowView {
        return {
            camera: this.camera,
            tilt: this.tilt,
            viewW: this.viewW,
            viewH: this.viewH,
            domain: this.engine.state.graph.domain,
            reduceMotion: this.reduceMotion,
        };
    }

    private highlightSite(ctx: CanvasRenderingContext2D, site: number, selected: boolean): void {
        const { graph, provinces, states, terrain } = this.engine.state;
        const region = states[provinces[site].stateId];
        const color = selected ? "#e6edf3" : "rgba(230, 237, 243, 0.65)";
        const lineWidth = selected ? 2.4 : 1.6;
        if (this.currentMapMode !== "state" || !region) {
            this.strokeCell(ctx, site, color, lineWidth);
            return;
        }
        const { width, height } = graph.domain;
        ctx.save();
        // Clip per tile to avoid double-blending highlights across periodic seams.
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        ctx.clip();
        if (!this.constructionActive) {
            ctx.fillStyle = selected ? "rgba(230, 237, 243, 0.09)" : "rgba(230, 237, 243, 0.04)";
            for (const member of region.provinces) {
                const cell = graph.cells[member];
                if (cell.bounded) fillWrappedPolygon(ctx, cell.polygon, graph, width, height);
            }
        }
        // Only the state's outer edges light up; shared member edges stay dark.
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth / Math.min(1, this.camera.zoom);
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (const member of region.provinces) {
            const cell = graph.cells[member];
            if (!cell.bounded) continue;
            for (let k = 0; k < cell.neighbors.length; k++) {
                const neighbor = cell.neighbors[k];
                if (terrain.passable[neighbor] && provinces[neighbor].stateId === region.id) continue;
                drawWrappedLine(ctx, cell.polygon[k], cell.polygon[(k + 1) % cell.polygon.length], width, height, true, true, false);
            }
        }
        ctx.stroke();
        if (selected && region.provinces.length > 1) {
            ctx.setLineDash([4, 4]);
            this.strokeCell(ctx, site, "rgba(230, 237, 243, 0.4)", 1 / Math.min(1, this.camera.zoom));
        }
        ctx.restore();
    }

    private strokeCell(ctx: CanvasRenderingContext2D, site: number, color: string, lineWidth: number): void {
        const { graph } = this.engine.state;
        const cell = graph.cells[site];
        if (!cell.bounded) return;
        const { width, height } = graph.domain;
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
                ctx.beginPath();
                const polygon = cell.polygon;
                ctx.moveTo(polygon[0].x + ox * width, polygon[0].y + oy * height);
                for (let i = 1; i < polygon.length; i++) {
                    ctx.lineTo(polygon[i].x + ox * width, polygon[i].y + oy * height);
                }
                ctx.closePath();
                ctx.stroke();
            }
        }
    }

    /** Visible cells, nearest-copy unwrapped and sorted back-to-front. */
    private visibleSites(): number[] {
        const { graph } = this.engine.state;
        const cam = this.camera;
        const halfW = this.viewW / (2 * cam.zoom);
        const halfH = this.viewH / (2 * cam.zoom * this.tilt);
        const margin = 96;
        const sites: { site: number; y: number }[] = [];
        for (const cell of graph.cells) {
            if (!cell.bounded) continue;
            const delta = periodicDelta({ x: cam.x, y: cam.y }, cell.centroid, graph.domain);
            if (Math.abs(delta.x) > halfW + margin || Math.abs(delta.y) > halfH + margin) continue;
            sites.push({ site: cell.site, y: cell.centroid.y });
        }
        sites.sort((a, b) => a.y - b.y || a.site - b.site);
        return sites.map((entry) => entry.site);
    }

    /**
     * Volumetric terrain is drawn outside the cached base so its stack can
     * stay upright while the ground plane tilts.
     */
    private drawTerrainObjects(ctx: CanvasRenderingContext2D, sites: readonly number[], alpha = 1): void {
        if (this.camera.zoom <= this.deepZoom || this.currentMapMode === "state" || alpha <= 0) return;
        const { graph, terrain, provinces } = this.engine.state;
        for (const site of sites) {
            if (!terrain.passable[site]) continue;
            const province = provinces[site];
            if (!province) continue;
            drawTerrainObjectsCell(ctx, graph, terrain, site, terrainCityOf(province), this.tilt, undefined, alpha);
        }
    }

    /** City blocks are billboards too; they hover over the tilted ground plane. */
    private drawCityLayer(ctx: CanvasRenderingContext2D, sites: readonly number[]): void {
        if (this.currentMapMode !== "province") return;
        // Province-scale settlement sprites hand over to the detail town art.
        const alpha = 1 - this.detailAlpha;
        if (alpha <= 0) return;
        const options = this.markerOptions;
        for (const site of sites) drawCityMarkers(ctx, this.engine.state, site, options, alpha);
    }

    /** War badge over each battled state; the red hatch marks the contested land. */
    private drawBattleCues(ctx: CanvasRenderingContext2D, ox: number, oy: number): void {
        const state = this.engine.state;
        if (state.battles.length === 0) return;
        const { graph } = state;
        for (const battle of state.battles) {
            const region = state.states[battle.stateId];
            if (!region) continue;
            const site = region.center;
            const point = graph.sites[site];
            const ui = this.uiScale;
            const bx = point.x;
            const by = point.y - 17 * ui;
            ctx.save();
            if (this.tilt < 1) {
                ctx.translate(bx, by);
                ctx.scale(1, 1 / this.tilt);
                ctx.translate(-bx, -by);
            }
            if (ui < 1) {
                ctx.translate(bx, by);
                ctx.scale(ui, ui);
                ctx.translate(-bx, -by);
            }
            ctx.beginPath();
            ctx.arc(bx, by, 9, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(139, 20, 24, 0.95)";
            ctx.fill();
            ctx.strokeStyle = "#f0f6fc";
            ctx.lineWidth = 1.8;
            ctx.stroke();
            if (!drawIcon(ctx, "war", "#ffffff", bx - 5.5, by - 5.5, 11)) {
                ctx.beginPath();
                ctx.moveTo(bx - 4, by - 4);
                ctx.lineTo(bx + 4, by + 4);
                ctx.moveTo(bx + 4, by - 4);
                ctx.lineTo(bx - 4, by + 4);
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 2.2;
                ctx.stroke();
            }
            ctx.restore();
            const screenX = this.viewW / 2 + (bx + ox - this.camera.x) * this.camera.zoom;
            const screenY = this.viewH / 2 + (by + oy - this.camera.y) * this.camera.zoom * this.tilt;
            const radius = 10 * this.camera.zoom * ui;
            this.battleHits.push({
                x: screenX - radius,
                y: screenY - radius,
                w: radius * 2,
                h: radius * 2,
                site,
                stateId: battle.stateId,
            });
        }
    }

    private drawArmyCounter(
        ctx: CanvasRenderingContext2D,
        army: Army,
        now: number,
        fighting: boolean,
        ox: number,
        oy: number,
    ): void {
        const state = this.engine.state;
        const site = this.armySite(army);
        const pos = state.graph.sites[site];
        let x = pos.x;
        const y = pos.y;
        let scale = 1;
        for (const effect of this.fx) {
            if (effect.province !== site) continue;
            const p = Math.min(1, Math.max(0, (now - effect.start) / effect.dur));
            if (effect.kind === "recruit") scale = 1 + 0.28 * Math.sin(p * Math.PI);
            if (effect.kind === "combat") x += Math.sin(p * Math.PI * 2) * 2 * (1 - p);
        }

        const color = nationDisplayColor(state, army.nation);
        const order = pendingOrderOfArmy(state, army.id);
        const queued = order !== undefined && order.nation === army.nation;
        // A single badge that grows with its regiment count, capped so large stacks stay readable.
        const count = army.regiments.length;
        const growth = 1 + Math.min(0.5, Math.max(0, count - 1) * 0.08);
        const w = 30 * growth * scale;
        const h = 20 * growth * scale;
        const topY = y - h / 2;
        const selected = state.selected === site;

        ctx.save();
        if (this.tilt < 1) {
            // Counters are billboards: cancel the ground plane's foreshortening.
            ctx.translate(x, y);
            ctx.scale(1, 1 / this.tilt);
            ctx.translate(-x, -y);
        }
        const ui = this.uiScale;
        if (ui < 1) {
            // Past the old zoom ceiling the badge keeps its screen size.
            ctx.translate(x, y);
            ctx.scale(ui, ui);
            ctx.translate(-x, -y);
        }

        if (selected) {
            ctx.strokeStyle = "#e6edf3";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(x - w / 2 - 3, topY - 3, w + 6, h + 6, 8);
            ctx.stroke();
        }
        if (fighting) {
            ctx.strokeStyle = "rgba(248, 81, 73, 0.9)";
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.roundRect(x - w / 2 - 1.5, topY - 1.5, w + 3, h + 3, 7);
            ctx.stroke();
        }

        ctx.fillStyle = color;
        ctx.strokeStyle = "rgba(13, 17, 23, 0.92)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x - w / 2, topY, w, h, 5);
        ctx.fill();
        ctx.stroke();

        // One uniform dashed outline marks every queued order, whatever its kind.
        if (queued) {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = "rgba(230, 237, 243, 0.95)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(x - w / 2 - 4, topY - 4, w + 8, h + 8, 7);
            ctx.stroke();
            ctx.restore();
        }

        if (count > 1) {
            ctx.fillStyle = "rgba(13, 17, 23, 0.92)";
            ctx.strokeStyle = "rgba(230, 237, 243, 0.85)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(x + w / 2 - 1, topY + 1, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#e6edf3";
            ctx.font = "700 9px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`×${count}`, x + w / 2 - 1, topY + 4.2);
        }

        // Dominant regiment kind as the counter symbol.
        const kindCounts = new Map<UnitKind, number>();
        let hpTotal = 0;
        for (const regiment of army.regiments) {
            kindCounts.set(regiment.kind, (kindCounts.get(regiment.kind) ?? 0) + 1);
            hpTotal += regiment.hp;
        }
        let dominant: UnitKind = 0;
        let bestCount = -1;
        for (const [kind, n] of kindCounts) {
            if (n > bestCount) {
                bestCount = n;
                dominant = kind;
            }
        }
        ctx.strokeStyle = "#ffffff";
        ctx.fillStyle = "#ffffff";
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        const gy = y - 1;
        if (dominant === 0) {
            ctx.beginPath();
            ctx.moveTo(x - 7, gy - 5);
            ctx.lineTo(x + 7, gy + 5);
            ctx.moveTo(x + 7, gy - 5);
            ctx.lineTo(x - 7, gy + 5);
            ctx.stroke();
        } else if (dominant === 1) {
            ctx.beginPath();
            ctx.roundRect(x - 8, gy - 4.5, 16, 9, 4);
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.arc(x, gy, 4.2, 0, Math.PI * 2);
            ctx.fill();
        }

        // HP is always visible; organisation only belongs to the selected province/army.
        // Clamp and reject non-finite values so malformed/legacy data can never
        // make a bar span the map (nor leave a NaN-sized rect on the canvas).
        const hpRaw = count > 0 ? hpTotal / count / MAX_HP : 0;
        const hpRatio = Number.isFinite(hpRaw) ? Math.max(0, Math.min(1, hpRaw)) : 0;
        const barX = x - w / 2 + 4;
        const barW = w - 8;
        if (selected) {
            const orgRaw = army.org / 100;
            const orgRatio = Number.isFinite(orgRaw) ? Math.max(0, Math.min(1, orgRaw)) : 0;
            ctx.fillStyle = "rgba(13, 17, 23, 0.65)";
            ctx.fillRect(barX, y + h / 2 - 11, barW, 2.5);
            ctx.fillStyle = "#58a6ff";
            ctx.fillRect(barX, y + h / 2 - 11, barW * orgRatio, 2.5);
        }
        ctx.fillStyle = "rgba(13, 17, 23, 0.65)";
        ctx.fillRect(barX, y + h / 2 - 6.5, barW, 3.5);
        ctx.fillStyle = hpRatio > 0.6 ? "#3fb950" : hpRatio > 0.3 ? "#d29922" : "#f85149";
        ctx.fillRect(barX, y + h / 2 - 6.5, barW * hpRatio, 3.5);

        const screenX = this.viewW / 2 + (x + ox - this.camera.x) * this.camera.zoom;
        const screenY = this.viewH / 2 + (y + oy - this.camera.y) * this.camera.zoom * this.tilt;
        this.counterHits.push({
            x: screenX - (w * this.camera.zoom * ui) / 2,
            y: screenY - (h * this.camera.zoom * ui) / 2,
            w: w * this.camera.zoom * ui,
            h: h * this.camera.zoom * ui,
            site,
            armyId: army.id,
            nation: army.nation,
        });

        ctx.restore();
    }

    /** Pending drag migrations keep a dashed outline around their destination state. */
    private drawPendingStateBorders(ctx: CanvasRenderingContext2D, now: number): void {
        const state = this.engine.state;
        const targets = new Set<number>();
        for (const order of state.unitOrders) {
            if (order.nation === 0 && (order.kind === "transfer" || order.kind === "reinforce") && order.toState >= 0) {
                targets.add(order.toState);
            }
        }
        if (targets.size === 0) return;

        const { graph, provinces, states, terrain } = state;
        const { width, height } = graph.domain;
        // Constant on-screen dashes: the ui factor cancels the extra deep zoom.
        const scale = Math.min(1, this.camera.zoom) / this.uiScale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        ctx.clip();
        ctx.strokeStyle = "rgba(230, 237, 243, 0.92)";
        ctx.lineWidth = 2 / scale;
        ctx.lineJoin = "round";
        ctx.setLineDash([7 / scale, 5 / scale]);
        ctx.lineDashOffset = -((now / 90) % 12) / scale;
        ctx.beginPath();
        for (const targetId of targets) {
            const region = states[targetId];
            if (!region) continue;
            for (const member of region.provinces) {
                const cell = graph.cells[member];
                if (!cell.bounded) continue;
                for (let k = 0; k < cell.neighbors.length; k++) {
                    const neighbor = cell.neighbors[k];
                    if (terrain.passable[neighbor] && provinces[neighbor].stateId === region.id) continue;
                    drawWrappedLine(ctx, cell.polygon[k], cell.polygon[(k + 1) % cell.polygon.length],
                        width, height, true, true, false);
                }
            }
        }
        ctx.stroke();
        ctx.restore();
    }

    /** Pending recruits appear at their reserve capital as dashed, fill-only counters. */
    private drawPendingDeploys(ctx: CanvasRenderingContext2D): void {
        const state = this.engine.state;
        for (const order of state.unitOrders) {
            if (order.kind !== "deploy" || order.unitKind === undefined) continue;
            const capital = state.nations[order.nation]?.capital;
            const pos = capital === undefined ? undefined : state.graph.sites[capital];
            if (!pos) continue;
            const ui = this.uiScale;
            const x = pos.x;
            const y = pos.y - 15 * ui;
            const w = 26;
            const h = 18;
            const topY = y - h / 2;
            const color = nationDisplayColor(state, order.nation);
            ctx.save();
            if (this.tilt < 1) {
                ctx.translate(x, y);
                ctx.scale(1, 1 / this.tilt);
                ctx.translate(-x, -y);
            }
            if (ui < 1) {
                ctx.translate(x, y);
                ctx.scale(ui, ui);
                ctx.translate(-x, -y);
            }
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(x - w / 2, topY, w, h, 5);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = "rgba(230, 237, 243, 0.95)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(x - w / 2 - 3, topY - 3, w + 6, h + 6, 7);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = "#e6edf3";
            ctx.font = "700 11px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(UNIT_PROFILES[order.unitKind].glyph, x, y + 0.5);
            ctx.restore();
        }
    }

    private drawSnow(ctx: CanvasRenderingContext2D, now: number, dt: number): void {
        if (this.engine.state.seasonIndex !== 3 || this.reduceMotion) {
            this.flakes.length = 0;
            return;
        }
        if (this.flakes.length === 0) {
            for (let i = 0; i < 70; i++) {
                this.flakes.push({
                    x: Math.random() * this.viewW,
                    y: Math.random() * this.viewH,
                    r: 0.8 + Math.random() * 1.8,
                    vy: 0.35 + Math.random() * 0.8,
                    drift: 0.15 + Math.random() * 0.4,
                    phase: Math.random() * Math.PI * 2,
                });
            }
        }
        ctx.fillStyle = "#ffffff";
        for (const flake of this.flakes) {
            flake.y += (flake.vy * dt) / 16;
            flake.x += (Math.sin(now / 900 + flake.phase) * flake.drift * dt) / 16;
            if (flake.y > this.viewH + 4) {
                flake.y = -4;
                flake.x = Math.random() * this.viewW;
            }
            if (flake.x > this.viewW + 4) flake.x = -4;
            else if (flake.x < -4) flake.x = this.viewW + 4;
            ctx.globalAlpha = 0.25 + flake.r * 0.18;
            ctx.beginPath();
            ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    /**
     * Minimap in the bottom-right corner. It reuses the flat base plate, marks
     * army positions and outlines the slice of the torus currently on screen.
     */
    private drawWorldAtlas(
        ctx: CanvasRenderingContext2D,
        minX: number,
        maxX: number,
        minY: number,
        maxY: number,
    ): void {
        if (!this.atlasVisible) return;
        const state = this.engine.state;
        const { width, height } = state.graph.domain;
        const atlas = this.atlasRect();

        ctx.save();
        ctx.globalAlpha = 0.94;
        ctx.fillStyle = "#161b22";
        ctx.strokeStyle = "#30363d";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(atlas.x - 3, atlas.y - 3, atlas.w + 6, atlas.h + 6, 8);
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.roundRect(atlas.x, atlas.y, atlas.w, atlas.h, 5);
        ctx.clip();
        ctx.drawImage(this.base, atlas.x, atlas.y, atlas.w, atlas.h);

        const sx = atlas.w / width;
        const sy = atlas.h / height;
        for (const army of state.armies.values()) {
            if (army.boundState !== undefined) continue;
            const site = this.armySite(army);
            if (site < 0) continue;
            const point = state.graph.sites[site];
            ctx.fillStyle = nationDisplayColor(state, army.nation);
            ctx.fillRect(atlas.x + point.x * sx - 1.5, atlas.y + point.y * sy - 1.5, 3, 3);
        }

        this.drawAtlasCameraFrame(ctx, atlas, minX, maxX, minY, maxY);

        ctx.restore();

        const label = this.currentMapMode === "resource" ? t("misc.layout.layer.resource")
            : t(this.currentMapMode === "state" ? "misc.common.area.state" : "misc.common.area.province");
        ctx.save();
        ctx.font = "600 9px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        const labelWidth = ctx.measureText(label).width;
        ctx.fillStyle = "rgba(11, 15, 20, 0.82)";
        ctx.beginPath();
        ctx.roundRect(atlas.x + 5, atlas.y + 5, labelWidth + 10, 12, 3);
        ctx.fill();
        ctx.fillStyle = "#e6edf3";
        ctx.fillText(label, atlas.x + 10, atlas.y + 11);
        ctx.restore();
    }

    /** White frame on the minimap showing which slice of the torus is on screen. */
    private drawAtlasCameraFrame(
        ctx: CanvasRenderingContext2D,
        atlas: { x: number; y: number; w: number; h: number },
        minX: number,
        maxX: number,
        minY: number,
        maxY: number,
    ): void {
        const { width, height } = this.engine.state.graph.domain;
        if (!(width > 0 && height > 0)) return;
        const sx = atlas.w / width;
        const sy = atlas.h / height;
        const rw = (maxX - minX) * sx;
        const rh = (maxY - minY) * sy;
        ctx.save();
        ctx.strokeStyle = "#e6edf3";
        ctx.lineWidth = 1.4;
        for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
                const rx = atlas.x + (minX + ox * width) * sx;
                const ry = atlas.y + (minY + oy * height) * sy;
                if (rx + rw < atlas.x || rx > atlas.x + atlas.w) continue;
                if (ry + rh < atlas.y || ry > atlas.y + atlas.h) continue;
                ctx.strokeRect(rx, ry, rw, rh);
            }
        }
        ctx.restore();
    }
}
