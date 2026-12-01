/** Screen-space attack/move arrows: collection and flat single-layer drawing. */

import { periodicDelta } from "../game/terrain/voronoi/index.ts";
import type { Domain, Vec2 } from "../game/terrain/voronoi/index.ts";
import { nationDisplayColor } from "../game/access.ts";
import { isLandingRoute, stateOwner } from "../game/rules.ts";
import { RESERVE_STATE } from "../game/types/organization.ts";
import type { GameState } from "../game/types/state.ts";

/** One flat arrow drawn from a source state centre to a target state centre. */
export interface AttackArrow {
    from: Vec2;
    to: Vec2;
    color: string;
    valid: boolean;
    preview: boolean;
    /** Queued friendly move: dashed arrow plus a turn counter at its midpoint. */
    pending?: boolean;
    turns?: number;
    /** Crossing open water; drawn with a blue dashed wake. */
    sea?: boolean;
}

/** Drag gesture inputs supplied by the renderer; no DOM or input coupling here. */
export interface ArrowDrag {
    fromState: number;
    targetState: number | null;
    valid: boolean;
    mode: "attack" | "move" | null;
    moved: boolean;
}

/** Camera, viewport and world inputs needed to project arrows into screen space. */
export interface ArrowView {
    camera: { x: number; y: number; zoom: number };
    /** Vertical foreshortening applied to the map plane. */
    tilt: number;
    viewW: number;
    viewH: number;
    domain: Domain;
    reduceMotion: boolean;
}

/** Blend two canvas colours without adding a dependency. */
function mixArrowColor(from: string, to: string, amount: number): string {
    const parse = (hex: string): [number, number, number] | null => {
        const match = /^#([0-9a-f]{6})$/i.exec(hex);
        if (!match) return null;
        const value = parseInt(match[1], 16);
        return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    };
    const a = parse(from);
    const b = parse(to);
    if (!a || !b) return from;
    const channel = (index: number): number => Math.round(a[index] + (b[index] - a[index]) * amount);
    return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

/** Flat arrow silhouette in local space, pointing toward +x. */
function arrowPath(ctx: CanvasRenderingContext2D, length: number, width: number, head: number): void {
    const half = length / 2;
    const shaft = width * 0.28;
    const wing = width * 0.72;
    ctx.beginPath();
    ctx.moveTo(-half, -shaft);
    ctx.lineTo(half - head, -shaft);
    ctx.lineTo(half - head, -wing);
    ctx.lineTo(half, 0);
    ctx.lineTo(half - head, wing);
    ctx.lineTo(half - head, shaft);
    ctx.lineTo(-half, shaft);
    ctx.closePath();
}

/** Clock face plus remaining turns, kept upright in screen space. */
export function drawTurnBadge(ctx: CanvasRenderingContext2D, x: number, y: number, turns: number): void {
    const label = String(Math.max(1, turns));
    ctx.save();
    ctx.fillStyle = "rgba(13, 17, 23, 0.94)";
    ctx.strokeStyle = "rgba(230, 237, 243, 0.92)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - 17, y - 9, 34, 18, 9);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#e6edf3";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x - 8, y, 5, 0, Math.PI * 2);
    ctx.moveTo(x - 8, y);
    ctx.lineTo(x - 8, y - 3.2);
    ctx.moveTo(x - 8, y);
    ctx.lineTo(x - 5.3, y + 0.8);
    ctx.stroke();
    ctx.fillStyle = "#e6edf3";
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + 5, y + 0.5);
    ctx.restore();
}

/** Active battles get one arrow per attacking origin, tinted by that nation. */
export function collectAttackArrows(state: GameState, drag: ArrowDrag | null): AttackArrow[] {
    const arrows: AttackArrow[] = [];
    for (const battle of state.battles) {
        const target = state.states[battle.stateId];
        if (!target) continue;
        for (const origin of battle.originStates) {
            if (origin === RESERVE_STATE) continue;
            const from = state.states[origin];
            if (!from) continue;
            const fromPoint = state.graph.sites[from.center];
            const toPoint = state.graph.sites[target.center];
            if (!fromPoint || !toPoint) continue;
            arrows.push({
                from: fromPoint,
                to: toPoint,
                color: nationDisplayColor(state, stateOwner(state, origin)),
                valid: true,
                preview: false,
                sea: isLandingRoute(state, origin, battle.stateId),
            });
        }
    }
    // Pending drag migrations stay visible until they land, one arrow per route.
    const pendingRoutes = new Set<string>();
    for (const order of state.unitOrders) {
        if (order.nation !== 0 || (order.kind !== "transfer" && order.kind !== "reinforce")) continue;
        if (order.fromState === undefined || order.fromState === RESERVE_STATE) continue;
        const route = `${order.fromState}:${order.toState}`;
        if (pendingRoutes.has(route)) continue;
        const from = state.states[order.fromState];
        const to = state.states[order.toState];
        const fromPoint = from ? state.graph.sites[from.center] : null;
        const toPoint = to ? state.graph.sites[to.center] : null;
        if (!fromPoint || !toPoint) continue;
        pendingRoutes.add(route);
        arrows.push({
            from: fromPoint,
            to: toPoint,
            color: "#e6edf3",
            valid: true,
            preview: false,
            pending: true,
            turns: Math.max(1, order.readyDay - state.day),
            sea: isLandingRoute(state, order.fromState, order.toState),
        });
    }
    if (drag?.moved) {
        const from = state.states[drag.fromState];
        const target = drag.targetState === null ? null : state.states[drag.targetState];
        const fromPoint = from ? state.graph.sites[from.center] : null;
        const toPoint = target ? state.graph.sites[target.center] : null;
        if (fromPoint && toPoint) {
            arrows.push({
                from: fromPoint,
                to: toPoint,
                color: !drag.valid ? "#f85149"
                    : drag.mode === "move" ? "#3fb950"
                    : nationDisplayColor(state, 0),
                valid: drag.valid,
                preview: true,
                sea: drag.valid && drag.targetState !== null && isLandingRoute(state, drag.fromState, drag.targetState),
            });
        }
    }
    return arrows;
}

/** Screen position of a wrapped world point nearest the current camera centre. */
function screenPoint(point: Vec2, view: ArrowView): { x: number; y: number } {
    const { camera, domain, viewW, viewH } = view;
    const delta = periodicDelta({ x: camera.x, y: camera.y }, point, domain);
    return {
        x: viewW / 2 + delta.x * camera.zoom,
        y: viewH / 2 + delta.y * camera.zoom * view.tilt,
    };
}

/** Flat arrow drawn in screen space on the map plane. */
function drawArrow(ctx: CanvasRenderingContext2D, arrow: AttackArrow, view: ArrowView, now: number): void {
    const { camera, domain } = view;
    const delta = periodicDelta(arrow.from, arrow.to, domain);
    const start = screenPoint(arrow.from, view);
    const end = {
        x: start.x + delta.x * camera.zoom,
        y: start.y + delta.y * camera.zoom * view.tilt,
    };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 12) return;
    const ux = dx / distance;
    const uy = dy / distance;
    const trim = Math.min(18, distance * 0.22);
    const sx = start.x + ux * trim;
    const sy = start.y + uy * trim;
    const ex = end.x - ux * trim;
    const ey = end.y - uy * trim;
    const length = Math.hypot(ex - sx, ey - sy);
    if (length < 10) return;

    const angle = Math.atan2(ey - sy, ex - sx);
    const width = arrow.pending ? 10 : arrow.preview ? 15 : 12;
    const head = Math.min(24, length * 0.42);
    const pulse = arrow.preview || arrow.pending || view.reduceMotion
        ? 1
        : 0.78 + 0.12 * Math.sin(now / 620);
    if (arrow.sea) {
        ctx.save();
        ctx.setLineDash([8, 5]);
        ctx.strokeStyle = "rgba(88, 166, 255, 0.9)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = arrow.valid ? pulse : pulse * 0.9;
    ctx.translate((sx + ex) / 2, (sy + ey) / 2 - 2);
    ctx.rotate(angle);
    arrowPath(ctx, length, width, head);
    ctx.fillStyle = mixArrowColor(arrow.color, "#ffffff", 0.18);
    ctx.fill();
    ctx.strokeStyle = "rgba(3, 6, 10, 0.82)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (arrow.pending) {
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = "rgba(230, 237, 243, 0.95)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    if (!arrow.valid) {
        ctx.setLineDash([5, 3]);
        ctx.strokeStyle = "rgba(248, 81, 73, 0.95)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
    }
    ctx.restore();
    if (arrow.pending && arrow.turns !== undefined) {
        drawTurnBadge(ctx, (sx + ex) / 2, (sy + ey) / 2 - 2, arrow.turns);
    }
}

/** Draw every collected arrow into the supplied 2D context. */
export function drawAttackArrows(
    ctx: CanvasRenderingContext2D,
    arrows: readonly AttackArrow[],
    view: ArrowView,
    now: number,
): void {
    for (const arrow of arrows) drawArrow(ctx, arrow, view, now);
}
