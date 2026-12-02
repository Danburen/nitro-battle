import type { Vec2 } from "../game/terrain/voronoi/index.ts";
import type { BuildingKind } from "../game/types/building.ts";
import type { StateRegion } from "../game/types/entities.ts";
import type { GameState } from "../game/types/state.ts";
import { BUILDING_PROFILES } from "../game/types/building.ts";
import { NEUTRAL_COLOR } from "../game/types/world.ts";
import { nationDisplayColor } from "../game/access.ts";
import { t } from "../i18n/index.ts";
import { PROVINCE_CAPACITY_MIN_ZOOM } from "./constructionOverlay.ts";
import type { ConstructionOverlay } from "./constructionOverlay.ts";
import { provinceResourceOutput } from "../game/economy.ts";
import { RESOURCE_MAP_COLORS } from "./resources.ts";
import { drawIcon } from "./icons.ts";
import { drawSprite } from "./spriteAtlas.ts";
import type { SpriteKind } from "./spriteAtlas.ts";
import { regionTypeOf } from "../game/regionType.ts";
import type { RegionType } from "../game/regionType.ts";
import type { MapMode } from "./types.ts";

/** Dense state building counters are dropped once the viewport grows this wide. */
export const REGION_COUNTER_MIN_ZOOM = 1;

const COUNTER_ICON_SIZE = 11;
const COUNTER_ROW_HEIGHT = 14;
const COUNTER_NAME_HEIGHT = 13;

/** Rural forms would clutter the overview; reveal them once provinces are legible. */
export const SETTLEMENT_MARKER_MIN_ZOOM = 1.6;

/** True when an own state still needs field units deployed. */
function isEmptyOwnState(state: GameState, region: StateRegion): boolean {
    if (state.provinces[region.center].owner !== 0) return false;
    for (const army of state.armies.values()) {
        if (army.stateId === region.id && army.boundState === undefined
            && army.regiments.some((regiment) => regiment.hp > 0)) return false;
    }
    return true;
}

/** State-centre glyph: white ring normally, amber ＋ ring when the state needs units. */
function drawStateCenterGlyph(ctx: CanvasRenderingContext2D, x: number, y: number, needsUnits: boolean): void {
    ctx.save();
    ctx.translate(x, y);
    const color = needsUnits ? "#d29922" : "#e6edf3";
    const radius = needsUnits ? 7 : 5;
    if (needsUnits) {
        ctx.shadowColor = "rgba(210, 153, 34, 0.85)";
        ctx.shadowBlur = 8;
    }
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = needsUnits ? "rgba(13, 17, 23, 0.92)" : color;
    ctx.fill();
    ctx.lineWidth = needsUnits ? 2 : 1.5;
    ctx.strokeStyle = needsUnits ? color : "#0d1117";
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (needsUnits) {
        ctx.font = '700 11px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = color;
        ctx.fillText("＋", 0, 0.5);
    } else {
        ctx.beginPath();
        ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = "#0d1117";
        ctx.fill();
    }
    ctx.restore();
}

/** Read-only rendering inputs shared by the map's label/marker helpers. */
export interface MarkerOptions {
    readonly mapMode: MapMode;
    readonly constructionActive: boolean;
    readonly constructionKind: BuildingKind | null;
    readonly constructionOverlay: ConstructionOverlay | null;
    readonly zoom: number;
    /** Vertical foreshortening of the map plane; 1 is straight top-down. */
    readonly tilt: number;
    /** Amber ＋ on empty own states only while assigning or drag-transferring units. */
    readonly showEmptyHints: boolean;
    /** False on the wide overview, where city/resource icons are too small to read. */
    readonly showDetailMarkers?: boolean;
}

export function drawProvinceMarkers(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    site: number,
    options: MarkerOptions,
): void {
    if (options.constructionActive) return;
    const { graph, terrain, provinces } = state;
    const province = provinces[site];
    if (!terrain.passable[site]) return;
    const cell = graph.cells[site];
    const center = cell.bounded ? cell.centroid : graph.sites[site];
    const { width, height } = graph.domain;

    if (options.mapMode === "province") {
        const region = province.stateId >= 0 ? state.states[province.stateId] : undefined;
        if (region && region.center === site) {
            const needsUnits = options.showEmptyHints && isEmptyOwnState(state, region);
            for (let ox = -1; ox <= 1; ox++) {
                for (let oy = -1; oy <= 1; oy++) {
                    const x = center.x + ox * width;
                    const y = center.y + oy * height;
                    if (x < -28 || x > width + 28 || y < -38 || y > height + 32) continue;
                    drawStateCenterGlyph(ctx, x, y, needsUnits);
                }
            }
        }
    }
}

/**
 * City blocks are drawn per frame, not baked into the base map, so they can
 * stay upright while the ground plane foreshortens under the zoom tilt.
 */
export function drawCityMarkers(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    site: number,
    options: MarkerOptions,
    alpha = 1,
): void {
    if (alpha <= 0 || options.constructionActive || options.mapMode !== "province") return;
    const { graph, terrain, provinces } = state;
    if (!terrain.passable[site]) return;
    const province = provinces[site];
    const regionType = regionTypeOf(province);
    const urban = regionType === "remoteCity" || regionType === "developedCity" || regionType === "metropolis";
    if (!regionType || options.showDetailMarkers === false
        || (!urban && options.zoom < SETTLEMENT_MARKER_MIN_ZOOM)) return;
    const cell = graph.cells[site];
    const center = cell.bounded ? cell.centroid : graph.sites[site];
    // Past 4x the sprite keeps its screen size instead of growing with the map.
    const scale = Math.min(1, 4 / options.zoom);
    ctx.save();
    ctx.globalAlpha = alpha;
    drawCityMarker(ctx, center, graph.domain.width, graph.domain.height, regionType, province.isCapital, options.tilt, scale);
    ctx.restore();
}

/** Icon-and-count rows for every province in the resource map mode. */
export function drawResourceMarkers(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    site: number,
    options: MarkerOptions,
): void {
    if (options.mapMode !== "resource" || options.constructionActive) return;
    const { graph, terrain, provinces } = state;
    if (!terrain.passable[site]) return;
    const province = provinces[site];
    const { raw, food } = province.deposits;
    const { farmFood } = provinceResourceOutput(state, province);
    if (raw === 0 && food === 0 && farmFood <= 0) return;
    const rows: { icon: string; color: string; text: string }[] = [];
    if (raw > 0) rows.push({ icon: "raw", color: RESOURCE_MAP_COLORS.raw, text: `×${raw}` });
    if (food > 0 || farmFood > 0) {
        const farmPart = farmFood > 0 ? `+${Math.round(farmFood * 10) / 10}` : "";
        const depositPart = food > 0 ? `×${food}` : "";
        rows.push({
            icon: "food", color: RESOURCE_MAP_COLORS.food,
            text: [depositPart, farmPart].filter(Boolean).join(" "),
        });
    }
    const cell = graph.cells[site];
    const center = cell.bounded ? cell.centroid : graph.sites[site];
    const { width, height } = graph.domain;
    ctx.save();
    ctx.font = "600 9px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    let textWidth = 0;
    for (const row of rows) textWidth = Math.max(textWidth, ctx.measureText(row.text).width);
    // Keep the resource readout compact: the detailed figures live in the HUD.
    const iconSize = 9;
    const rowHeight = 11;
    const gap = 2;
    const pad = 3;
    const panelWidth = pad * 2 + iconSize + gap + Math.max(textWidth, 14);
    const panelHeight = pad * 2 + rows.length * rowHeight;
    for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
            const x = center.x + ox * width;
            // Resource mode hides city and state markers, so the box sits inside the tile itself.
            const top = center.y + oy * height - panelHeight / 2;
            const bottom = top + panelHeight;
            if (x < -panelWidth || x > width + panelWidth || bottom < -20 || top > height + 20) continue;
            const left = x - panelWidth / 2;
            ctx.fillStyle = "rgba(13, 17, 23, 0.82)";
            ctx.strokeStyle = "rgba(230, 237, 243, 0.55)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(left, top, panelWidth, panelHeight, 3);
            ctx.fill();
            ctx.stroke();
            for (let i = 0; i < rows.length; i++) {
                const rowCenter = top + pad + i * rowHeight + rowHeight / 2;
                drawIcon(ctx, rows[i].icon, rows[i].color, left + pad, rowCenter - iconSize / 2, iconSize);
                ctx.fillStyle = rows[i].color;
                ctx.fillText(rows[i].text, left + pad + iconSize + gap, rowCenter);
            }
        }
    }
    ctx.restore();
}

/** Screen-readable labels, one per visible periodic copy of a state center. */
export function drawRegionMarkers(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    options: MarkerOptions,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
): void {
    if (options.mapMode !== "state") return;
    const { graph, terrain, provinces, states } = state;
    const { width, height } = graph.domain;
    const construction = options.constructionActive;
    const overlayAreas = new Map(options.constructionOverlay?.areas.map((area) => [area.id, area]));
    // A zero/NaN zoom would make the wrap-loop below unbounded; guard before dividing.
    if (!(options.zoom > 0 && Number.isFinite(options.zoom))) return;
    // Counter scaling stays in world space; state names stay readable when zoomed out.
    const scale = Math.max(0.9, Math.min(1.15, options.zoom)) / options.zoom;
    // A wide viewport shows many states at once; skip the stacked counters then.
    const showCounters = construction || options.zoom >= REGION_COUNTER_MIN_ZOOM;
    const nameFont = "600 11px system-ui, sans-serif";
    const counterFont = "600 11px system-ui, sans-serif";
    const stripe = 3;
    const padX = 5;
    const padY = 4;
    const rowGap = 3;
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const region of states) {
        if (!terrain.passable[region.center]) continue;
        const capacity = construction ? overlayAreas.get(region.id) : undefined;
        if (construction && !capacity) continue;
        const rows: { icon: string; color: string; text: string }[] = [];
        let pendingText = "";
        let needsUnits = false;
        if (capacity) {
            // built+pending keeps the queued part visible: `1+2/8`, pending drawn in green.
            pendingText = capacity.pending > 0 ? `+${capacity.pending}` : "";
            const count = pendingText
                ? `${capacity.built}${pendingText}/${capacity.limit}`
                : `${capacity.built}/${capacity.limit}`;
            rows.push({
                icon: BUILDING_PROFILES[options.constructionKind!].icon,
                color: "#e6edf3",
                text: capacity.used >= capacity.limit ? t("misc.markers.full", { count }) : count,
            });
        } else {
            // The strategic state view always advertises its deployable units, even when zoomed out.
            if (showCounters || options.mapMode === "state") {
                let units = 0;
                for (const army of state.armies.values()) {
                    if (army.stateId === region.id && army.boundState === undefined
                        && army.regiments.some((regiment) => regiment.hp > 0)) units++;
                }
                if (units > 0) rows.push({ icon: "war", color: "#f0f6fc", text: `×${units}` });
                // Empty states use the amber centre glyph instead of a duplicate label row.
                needsUnits = options.showEmptyHints && state.provinces[region.center].owner === 0 && units === 0;
            }
            if (showCounters) {
                const farms = region.provinces.filter((site) => state.provinces[site].buildings.includes("farm")).length;
                const counts: readonly [BuildingKind, string][] = [
                    ["factory", `${region.factories}`],
                    ["farm", `${farms}`],
                    ["infrastructure", `L${region.infrastructure}`],
                ];
                for (const [kind, text] of counts) {
                    rows.push({ icon: BUILDING_PROFILES[kind].icon, color: "#e6edf3", text });
                }
                if (region.buildings.includes("admin")) {
                    rows.push({ icon: BUILDING_PROFILES.admin.icon, color: "#e6edf3", text: "1" });
                }
            }
        }
        const province = provinces[region.center];
        const point = graph.sites[region.center];
        ctx.font = nameFont;
        const nameWidth = ctx.measureText(region.name).width;
        ctx.font = counterFont;
        let textWidth = 0;
        for (const row of rows) textWidth = Math.max(textWidth, ctx.measureText(row.text).width);
        const labelWidth = Math.max(nameWidth, COUNTER_ICON_SIZE + rowGap + textWidth) + padX * 2 + stripe + 2;
        const labelHeight = padY * 2 + COUNTER_NAME_HEIGHT + rows.length * COUNTER_ROW_HEIGHT;
        const bottom = -Math.max(26, 34 / scale);
        const top = bottom - labelHeight;
        const marginX = (labelWidth / 2 + 4) * scale;
        const marginY = (Math.max(Math.abs(top), Math.abs(bottom)) + 8) * scale;
        // Labels crossing a periodic seam must survive offscreen-center culling.
        const firstX = Math.ceil((minX - point.x - marginX) / width);
        const lastX = Math.floor((maxX - point.x + marginX) / width);
        const firstY = Math.ceil((minY - point.y - marginY) / height);
        const lastY = Math.floor((maxY - point.y + marginY) / height);
        for (let ox = firstX; ox <= lastX; ox++) {
            for (let oy = firstY; oy <= lastY; oy++) {
                ctx.save();
                ctx.translate(point.x + ox * width, point.y + oy * height);
                ctx.scale(scale, scale / options.tilt);
                ctx.strokeStyle = "rgba(230, 237, 243, 0.65)";
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(0, bottom);
                ctx.lineTo(0, -6);
                ctx.stroke();
                drawStateCenterGlyph(ctx, 0, 0, needsUnits);
                const left = -labelWidth / 2;
                ctx.fillStyle = "rgba(13, 17, 23, 0.9)";
                ctx.strokeStyle = capacity && capacity.pending > 0
                    ? "rgba(63, 185, 80, 0.9)" : "rgba(230, 237, 243, 0.55)";
                ctx.lineWidth = capacity && capacity.pending > 0 ? 1.5 : 1;
                ctx.beginPath();
                ctx.roundRect(left, top, labelWidth, labelHeight, 4);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = capacity?.color ?? nationDisplayColor(state, province.owner) ?? NEUTRAL_COLOR;
                ctx.fillRect(left + 3, top + 5, stripe, 12);
                ctx.font = nameFont;
                ctx.fillStyle = "#f0f6fc";
                ctx.fillText(region.name, left + padX + stripe, top + padY + COUNTER_NAME_HEIGHT / 2);
                ctx.font = counterFont;
                const textX = left + padX + stripe + COUNTER_ICON_SIZE + rowGap;
                for (let i = 0; i < rows.length; i++) {
                    const rowY = top + padY + COUNTER_NAME_HEIGHT
                        + i * COUNTER_ROW_HEIGHT + COUNTER_ROW_HEIGHT / 2;
                    drawIcon(ctx, rows[i].icon, rows[i].color, textX - COUNTER_ICON_SIZE - rowGap, rowY - COUNTER_ICON_SIZE / 2, COUNTER_ICON_SIZE);
                    ctx.fillStyle = "#f0f6fc";
                    ctx.fillText(rows[i].text, textX, rowY);
                }
                if (capacity && pendingText) {
                    // Overdraw only the pending count so the green part stays compact.
                    const rowY = top + padY + COUNTER_NAME_HEIGHT + COUNTER_ROW_HEIGHT / 2;
                    ctx.fillStyle = "#3fb950";
                    ctx.fillText(pendingText, textX + ctx.measureText(`${capacity.built}`).width, rowY);
                }
                ctx.restore();
            }
        }
    }
    ctx.restore();
}

/** Compact capacity badges keep a fixed screen size, including periodic copies. */
export function drawProvinceCapacityMarkers(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    options: MarkerOptions,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
): void {
    if (!options.constructionActive || options.mapMode !== "province"
        || options.zoom < PROVINCE_CAPACITY_MIN_ZOOM || !options.constructionOverlay) return;
    const { graph } = state;
    const { width, height, periodicX, periodicY } = graph.domain;
    const scale = 1 / options.zoom;
    ctx.save();
    ctx.font = '600 13px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const area of options.constructionOverlay.areas) {
        const cell = graph.cells[area.center];
        const point = cell.bounded ? cell.centroid : graph.sites[area.center];
        const pending = area.pending > 0 ? `+${area.pending}` : "";
        const count = pending ? `${area.built}${pending}/${area.limit}` : `${area.built}/${area.limit}`;
        const label = `${BUILDING_PROFILES[options.constructionKind!].glyph} ${count}`;
        const labelWidth = ctx.measureText(label).width + 18;
        const labelHeight = 22;
        const marginX = (labelWidth / 2 + 1) * scale;
        const marginY = (labelHeight / 2 + 1) * scale;
        const firstX = periodicX ? Math.ceil((minX - point.x - marginX) / width) : 0;
        const lastX = periodicX ? Math.floor((maxX - point.x + marginX) / width) : 0;
        const firstY = periodicY ? Math.ceil((minY - point.y - marginY) / height) : 0;
        const lastY = periodicY ? Math.floor((maxY - point.y + marginY) / height) : 0;
        for (let ox = firstX; ox <= lastX; ox++) {
            for (let oy = firstY; oy <= lastY; oy++) {
                const x = point.x + ox * width;
                const y = point.y + oy * height;
                if (x + marginX < minX || x - marginX > maxX
                    || y + marginY < minY || y - marginY > maxY) continue;
                ctx.save();
                ctx.translate(x, y);
                ctx.scale(scale, scale / options.tilt);
                ctx.fillStyle = "rgba(13, 17, 23, 0.9)";
                ctx.strokeStyle = pending ? "rgba(63, 185, 80, 0.9)" : "rgba(230, 237, 243, 0.55)";
                ctx.lineWidth = pending ? 1.5 : 1;
                ctx.beginPath();
                ctx.roundRect(-labelWidth / 2, -labelHeight / 2, labelWidth, labelHeight, 4);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = area.color;
                ctx.fillRect(-labelWidth / 2 + 4, -6, 3, 12);
                ctx.fillStyle = "#f0f6fc";
                ctx.fillText(label, 3, 0);
                if (pending) {
                    const prefix = `${BUILDING_PROFILES[options.constructionKind!].glyph} ${area.built}`;
                    const start = 3 - ctx.measureText(label).width / 2;
                    ctx.save();
                    ctx.textAlign = "left";
                    ctx.fillStyle = "#3fb950";
                    ctx.fillText(pending, start + ctx.measureText(prefix).width, 0);
                    ctx.restore();
                }
                ctx.restore();
            }
        }
    }
    ctx.restore();
}

export function drawCityMarker(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    width: number,
    height: number,
    regionType: RegionType = "remoteCity",
    capital = false,
    tilt = 1,
    scale = 1,
): void {
    const size = (regionType === "metropolis" ? 11.5
        : regionType === "developedCity" || regionType === "remoteCity" ? 9.8
            : 7.2) * scale;
    const inheritedAlpha = ctx.globalAlpha;
    const kind: SpriteKind = capital && regionType === "metropolis" ? "capitalMetropolis" : regionType;
    for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
            const x = center.x + ox * width;
            const y = center.y + oy * height;
            if (x < -28 || x > width + 28 || y < -38 || y > height + 32) continue;
            if (tilt < 1) {
                // A flat contact shadow anchors the billboarded blocks to the ground.
                ctx.save();
                ctx.globalAlpha = 0.2 * inheritedAlpha;
                ctx.fillStyle = "#05080d";
                ctx.beginPath();
                ctx.ellipse(x, y + size * 0.45, size * 0.55, Math.max(1, size * 0.2), 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            if (tilt < 1) {
                ctx.translate(x, y);
                ctx.scale(1, 1 / tilt);
                ctx.translate(-x, -y);
            }
            drawSprite(ctx, kind, x, y + 2 * scale, size);
            ctx.restore();
        }
    }
}
