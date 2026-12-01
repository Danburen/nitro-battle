/** Shared unit assignment dialog for state centres and the intelligence button. */

import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import type { Army } from "../../game/types/organization.ts";
import type { StateRegion } from "../../game/types/entities.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { armiesOfState, reserveArmies } from "../../game/armies.ts";
import { battleWidth, garrisonArmiesOf } from "../../game/battle.ts";
import { stateOwner, statesAdjacent, statesReachable } from "../../game/rules.ts";
import { armyComposition } from "../../game/stateArmies.ts";
import { RESERVE_STATE } from "../../game/types/organization.ts";
import { pendingOrderOfArmy } from "../../game/types/unitOrders.ts";
import type { UnitOrder } from "../../game/types/unitOrders.ts";
import { MAX_HP, UNIT_PROFILES, UnitKind } from "../../game/types/unit.ts";
import { t } from "../../i18n/index.ts";
import { escapeGameText, html } from "../../common/text/text.ts";
import { renderUiView, trustedParts } from "../../common/dom/view.ts";

interface AssignmentTexts {
    readonly title: string;
    readonly stationedTitle: string;
    readonly subtitle: string;
    readonly available: string;
    readonly groupHint: string;
    readonly leftHint: string;
    readonly sourceReserve: string;
    readonly sourceState: (name: string, garrison: number) => string;
    readonly seaSource: string;
    readonly targetCapacity: (used: number, limit: number) => string;
    readonly emptySlot: string;
    readonly hint: string;
    readonly noSources: string;
    readonly notAdjacent: string;
    readonly close: string;
    readonly recall: string;
    readonly cancel: string;
    readonly cancelTip: string;
    readonly pendingArrival: string;
    readonly pendingReinforcement: string;
    readonly garrisonSection: string;
    readonly armySection: string;
}

function assignmentTexts(state: GameState, targetId: number): AssignmentTexts {
    const region = state.states[targetId];
    return {
        title: t("panels.assign.title"),
        stationedTitle: t("panels.assign.stationedTitle"),
        subtitle: t("panels.assign.subtitle", {
            state: region?.name ?? "",
            garrison: Math.round(region?.garrison ?? 0),
            max: region?.garrisonMax ?? 0,
        }),
        available: t("panels.assign.available"),
        groupHint: t("panels.assign.groupHint"),
        leftHint: t("panels.assign.leftHint"),
        sourceReserve: t("panels.assign.sourceReserve"),
        sourceState: (name, garrison) => t("panels.assign.sourceState", { name, garrison }),
        seaSource: t("panels.assign.seaSource"),
        targetCapacity: (used, limit) => t("panels.assign.targetCapacity", { used, limit }),
        emptySlot: t("panels.assign.emptySlot"),
        hint: t("panels.assign.hint"),
        noSources: t("panels.assign.noSources"),
        notAdjacent: t("panels.assign.notAdjacent"),
        close: t("panels.assign.close"),
        recall: t("panels.assign.recall"),
        cancel: t("panels.assign.cancel"),
        cancelTip: t("panels.assign.cancelTip"),
        pendingArrival: t("panels.assign.pendingArrival"),
        pendingReinforcement: t("panels.assign.pendingReinforcement"),
        garrisonSection: t("panels.assign.garrisonSection"),
        armySection: t("panels.assign.armySection"),
    };
}

/** Square icon card matches training; queued units swap their move arrow for cancel. */
function unitCard(
    state: GameState,
    army: Army,
    color: string,
    texts: AssignmentTexts,
    targetId: number | null,
    disabled = false,
    readOnly = false,
): string {
    const glyphs = armyComposition(state, army.id).map((entry) => {
        const profile = UNIT_PROFILES[entry.kind];
        return html`<span class="assign-unit-glyph" title="${escapeGameText(profile.name)}">${profile.glyph}</span>`;
    }).join("");
    const order = pendingOrderOfArmy(state, army.id);
    const queued = order !== undefined && order.nation === army.nation && !readOnly;
    const toTarget = targetId !== null;
    const action = queued ? "cancel-unit-order" : toTarget ? "assign-legion" : "recall-legion";
    const data = queued ? ` data-order="${order!.id}"` : ` data-army="${army.id}"${toTarget ? ` data-state="${targetId}"` : ""}`;
    const title = queued ? texts.cancelTip : disabled ? texts.notAdjacent : toTarget ? texts.leftHint : texts.recall;
    const parts = trustedParts({ glyphs, data });
    const arrow = queued ? texts.cancel : toTarget ? "→" : "↩";
    const card = html`<div class="assign-unit-card${queued ? " unit-order-pending" : ""}" style="--nc:${color}">
        <span class="assign-unit-glyphs">${parts.glyphs}</span>
        <span class="assign-unit-name">${army.name}</span>
    </div>`;
    if (readOnly) return card;
    const trusted = trustedParts({ card });
    return html`<div class="assign-unit-entry" style="--nc:${color}">
        ${trusted.card}
        <button type="button" class="assign-unit-action${!queued && disabled ? " disabled" : ""}${queued ? " order-cancel" : ""}"
            data-action="${action}"${parts.data}
            title="${escapeGameText(title)}"${!queued && disabled ? " disabled" : ""}>${arrow}</button>
    </div>`;
}

/** A unit scheduled to arrive next day is shown at the target with a cancel control. */
function pendingArrivalCard(state: GameState, order: UnitOrder, color: string, texts: AssignmentTexts): string {
    const army = order.armyId === undefined ? undefined : state.armies.get(order.armyId);
    const glyphs = army === undefined
        ? ""
        : armyComposition(state, army.id).map((entry) => {
            const profile = UNIT_PROFILES[entry.kind];
            return html`<span class="assign-unit-glyph" title="${escapeGameText(profile.name)}">${profile.glyph}</span>`;
        }).join("");
    const parts = trustedParts({ glyphs });
    const pendingLabel = order.kind === "reinforce" ? texts.pendingReinforcement : texts.pendingArrival;
    return html`<div class="assign-unit-entry" style="--nc:${color}">
        <div class="assign-unit-card unit-order-pending" style="--nc:${color}">
            <span class="assign-unit-glyphs">${parts.glyphs}</span>
            <span class="assign-unit-name">${army?.name ?? pendingLabel}</span>
            <span class="assign-pending-label">${pendingLabel}</span>
        </div>
        <button type="button" class="assign-unit-action order-cancel" data-action="cancel-unit-order"
            data-order="${order.id}" title="${escapeGameText(texts.cancelTip)}">${texts.cancel}</button>
    </div>`;
}

/** One independent, non-transferable card per state-bound garrison unit. */
function garrisonCards(state: GameState, region: StateRegion): string {
    const profile = UNIT_PROFILES[UnitKind.GARRISON];
    return garrisonArmiesOf(state, region.id).map((army) => {
        const hp = army.regiments.reduce((sum, regiment) => sum + Math.max(0, regiment.hp), 0);
        const pct = Math.min(100, (hp / MAX_HP) * 100);
        const parts = trustedParts({ bar: html`<i style="width:${pct.toFixed(1)}%"></i>` });
        return html`<div class="assign-unit-card assign-garrison-card" style="--hp:${pct.toFixed(1)}%"
            title="${escapeGameText(profile.desc)}">
            <span class="assign-unit-glyphs"><span class="assign-unit-glyph">${profile.glyph}</span></span>
            <strong class="assign-unit-name">${army.name}</strong>
            <span class="assign-garrison-bar">${parts.bar}</span>
        </div>`;
    }).join("");
}

function sourceGroup(
    key: string,
    label: string,
    cards: string,
    collapsed: ReadonlySet<string>,
    texts: AssignmentTexts,
): string {
    const isCollapsed = collapsed.has(key);
    const parts = trustedParts({ cards });
    return html`<div class="assign-source-group">
        <button type="button" class="assign-group-head" data-action="assign-group-toggle" data-group="${key}"
            aria-expanded="${String(!isCollapsed)}" title="${escapeGameText(texts.groupHint)}">
            <span>${label}</span><span class="assign-group-arrow${isCollapsed ? " collapsed" : ""}">▼</span>
        </button>
        <div class="assign-group-body${isCollapsed ? " collapsed" : ""}">${parts.cards}</div>
    </div>`;
}

/** Own states get sources + target; foreign states only list what is stationed there. */
export function assignmentHtml(state: GameState, targetId: number, collapsed: ReadonlySet<string>): string {
    const region = state.states[targetId];
    if (!region) return html`<div class="dialog-empty">${t("panels.deploy.noTarget")}</div>`;
    const texts = assignmentTexts(state, targetId);
    const own = stateOwner(state, targetId) === 0;
    const color = nationDisplayColor(state, stateOwner(state, targetId));
    const units = armiesOfState(state, targetId).filter((army) => own ? army.nation === 0 : true);
    const reserve = own ? reserveArmies(state, 0) : [];
    const arrivals = own
        ? state.unitOrders.filter((order) =>
            order.nation === 0 && order.toState === targetId && order.armyId !== undefined)
        : [];
    const sources: string[] = [];
    if (own) {
        if (reserve.length > 0) {
            sources.push(sourceGroup(
                "reserve", texts.sourceReserve,
                reserve.map((army) => unitCard(state, army, color, texts, targetId)).join(""),
                collapsed, texts,
            ));
        }
        for (const source of state.states) {
            if (source.id === targetId || stateOwner(state, source.id) !== 0) continue;
            const available = armiesOfState(state, source.id).filter((army) => army.nation === 0);
            if (available.length === 0) continue;
            const adjacent = statesReachable(state, source.id, targetId);
            const sea = adjacent && !statesAdjacent(state, source.id, targetId);
            sources.push(sourceGroup(
                `state:${source.id}`,
                texts.sourceState(source.name, Math.round(source.garrison)) + (sea ? texts.seaSource : ""),
                available.map((army) => unitCard(state, army, color, texts, targetId, !adjacent)).join(""),
                collapsed, texts,
            ));
        }
    }

    const limit = battleWidth(state, region);
    // The state may hold more units than the field width; keep them visible.
    const filled = units.map((army) => unitCard(state, army, color, texts, null, false, !own)).join("");
    const empty = own ? Array.from({ length: Math.max(0, Math.max(limit, units.length) - units.length) }, () =>
        html`<div class="assign-slot"><span class="assign-slot-glyph">＋</span><span class="assign-slot-label">${texts.emptySlot}</span></div>`).join("") : "";
    // Echo the map's amber ＋ only for an own state that still needs units.
    const emptyFlag = own && units.length === 0
        ? html`<span class="assign-empty-flag" title="${escapeGameText(texts.emptySlot)}">＋</span>`
        : "";
    const body = trustedParts({
        sources: own ? (sources.join("") || html`<div class="dialog-empty">${texts.noSources}</div>`) : "",
        garrison: garrisonCards(state, region),
        filled,
        pending: arrivals.map((order) => pendingArrivalCard(state, order, color, texts)).join(""),
        empty,
        emptyFlag,
    });
    const targetHead = html`<div class="assign-target-head"><strong>${region.name}${body.emptyFlag}</strong><span>${texts.targetCapacity(units.length, limit)}</span></div>`;
    const sections = html`<section class="assign-section">
        <h4 class="assign-section-title garrison">${texts.garrisonSection}</h4>
        <div class="assign-slots">${body.garrison}</div>
    </section>
    <section class="assign-section">
        <h4 class="assign-section-title">${texts.armySection}</h4>
        <div class="assign-slots">${body.filled}${body.pending}${body.empty}</div>
    </section>`;
    const layout = trustedParts({ targetHead, sections });
    const columns = own
        ? html`<div class="assign-columns">
            <div class="assign-left">
                <div class="assign-left-head"><span>${texts.available}</span><span>${texts.leftHint}</span></div>
                <div class="assign-left-scroll">${body.sources}</div>
            </div>
            <div class="assign-right">${layout.targetHead}${layout.sections}</div>
        </div>`
        : html`<div class="assign-columns assign-single"><div class="assign-right">${layout.targetHead}${layout.sections}</div></div>`;
    const foot = own ? html`<div class="dialog-foot">${texts.hint}</div>` : "";
    const parts = trustedParts({ columns, foot });
    const title = own ? texts.title : texts.stationedTitle;

    return html`<div class="dialog-card assign-dialog${own ? "" : " readonly"}" style="--nc:${color}">
        <div class="dialog-head">
            <div><h2>${title}</h2><p>${texts.subtitle}</p></div>
            <button type="button" class="btn btn-icon" data-action="assignment-close" aria-label="${texts.close}">×</button>
        </div>
        ${parts.columns}
        ${parts.foot}
    </div>`;
}

/** Owns the assignment overlay, its collapsed groups and the live engine view. */
export class AssignmentDialog {
    private readonly engine: GameEngine;
    private readonly el: HTMLElement;
    private readonly onVisibilityChange: (open: boolean) => void;
    private readonly collapsed = new Set<string>();
    private targetId: number | null = null;

    constructor(engine: GameEngine, el: HTMLElement, onVisibilityChange?: (open: boolean) => void) {
        this.engine = engine;
        this.el = el;
        this.onVisibilityChange = onVisibilityChange ?? (() => {});
    }

    get isOpen(): boolean {
        return !this.el.classList.contains("hidden");
    }

    open(stateId: number): void {
        if (stateId === RESERVE_STATE || !this.engine.state.states[stateId]) return;
        const wasOpen = this.isOpen;
        this.targetId = stateId;
        this.el.classList.remove("hidden");
        if (!wasOpen) this.onVisibilityChange(true);
        this.render();
    }

    close(): void {
        const wasOpen = this.isOpen;
        this.targetId = null;
        this.el.classList.add("hidden");
        if (wasOpen) this.onVisibilityChange(false);
    }

    toggleGroup(key: string): void {
        if (this.collapsed.has(key)) this.collapsed.delete(key);
        else this.collapsed.add(key);
        this.render();
    }

    render(): void {
        if (this.targetId === null) return;
        if (!this.engine.state.states[this.targetId]) {
            this.close();
            return;
        }
        renderUiView(this.el, { html: assignmentHtml(this.engine.state, this.targetId, this.collapsed) });
    }
}
