import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import type { UnitKind } from "../../game/types/unit.ts";
import type { Army } from "../../game/types/organization.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { reserveArmies } from "../../game/armies.ts";
import { canTrain } from "../../game/economy.ts";
import { armyUnitCap, reservedUnitCount } from "../../game/stateArmies.ts";
import { RESERVE_STATE } from "../../game/types/organization.ts";
import { pendingOrderOfArmy } from "../../game/types/unitOrders.ts";
import type { UnitOrder } from "../../game/types/unitOrders.ts";
import { UNIT_KINDS, UNIT_PROFILES } from "../../game/types/unit.ts";
import { t } from "../../i18n/index.ts";
import { escapeGameText, game, html } from "../../common/text/text.ts";
import { tooltipAttrs } from "../../common/dom/tooltip.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { gameHtml, scopedTexts, trustedParts } from "../../common/dom/view.ts";

function deployTexts() {
    const base = scopedTexts("panels.deploy.", {
        title: ["title"],
        helpTitle: ["helpTitle"],
        help: ["help"],
        ended: ["ended"],
        orgLabel: ["orgLabel"],
        hpLabel: ["hpLabel"],
        hint: ["hint"],
        reserve: ["reserve"],
        reserveEmpty: ["reserveEmpty"],
        trainTitle: ["trainTitle"],
        assignShort: ["assignShort"],
        assignTip: ["assignTip"],
        removeOne: ["removeOne"],
        removeOneTip: ["removeOneTip"],
        cancel: ["cancel"],
        cancelTip: ["cancelTip"],
        recruitTitle: ["recruit.title"],
        recruitEmpty: ["recruit.empty"],
        pendingTitle: ["pending.title"],
        pendingEmpty: ["pending.empty"],
        pendingEta: ["pending.eta"],
        pendingReinforceEta: ["pending.eta.reinforce"],
        kindDeploy: ["pending.kind.deploy"],
        kindAssign: ["pending.kind.assign"],
        kindTransfer: ["pending.kind.transfer"],
        kindReinforce: ["pending.kind.reinforce"],
        noFunds: ["noFunds"],
        atCap: ["atCap"],
    });
    return {
        ...base,
        unitDetail: (params: { cost: string; upkeep: string; atk: number; def: number; days: number }) =>
            t("panels.deploy.unitDetail", params),
        status: (count: number, cap: number) => t("panels.deploy.status", { count, cap }),
        recruitProgress: (params: { done: number; total: number }) =>
            t("panels.deploy.recruit.progress", params),
        detailDeploy: (params: { name: string }) => t("panels.deploy.pending.detail.deploy", params),
        detailMove: (params: { name: string; from: string; to: string }) =>
            t("panels.deploy.pending.detail.move", params),
        detailReinforce: (params: { name: string; from: string; to: string }) =>
            t("panels.deploy.pending.detail.reinforce", params),
    };
}
type DeployTexts = ReturnType<typeof deployTexts>;

function unitButton(state: GameState, kind: UnitKind, color: string, atCap: boolean, texts: DeployTexts): string {
    const up = UNIT_PROFILES[kind];
    const affordable = canTrain(state, 0, kind);
    const costParts = [game`[[funds:${up.cost}]]`];
    if (up.industryCost > 0) costParts.push(game`[[industry:${up.industryCost}]]`);
    const upkeepParts = [game`[[funds:${up.upkeep}]]`, game`[[food:${up.foodUpkeep}]]`];
    if (up.industryUpkeep > 0) upkeepParts.push(game`[[industry:${up.industryUpkeep}]]`);
    const detail = `${up.desc}\n\n${texts.unitDetail({
        cost: costParts.join("，"), upkeep: upkeepParts.join("，"),
        atk: up.atk, def: up.def, days: up.trainDays,
    })}${atCap ? `\n\n${texts.atCap}` : affordable ? "" : `\n\n${texts.noFunds}`}`;
    const parts = trustedParts({
        tip: tooltipAttrs(escapeGameText(up.name), detail),
        cost: gameHtml(game`[[funds:${up.cost}]]`),
    });
    return html`<button class="deploy-kind" data-action="recruit-unit" data-kind="${kind}" style="--nc:${color}" ${parts.tip}>
        <span class="unit-glyph small" style="--pc:${color}">${up.glyph}</span>
        <span class="deploy-kind-name">${up.name}</span>
        <span class="deploy-kind-count">${parts.cost}</span>
    </button>`;
}

/** One card per reserve unit; a queued order swaps disband for cancel. */
function reserveCard(state: GameState, army: Army, color: string, texts: DeployTexts): string {
    const kind = army.regiments.find((regiment) => regiment.hp > 0)?.kind ?? army.regiments[0].kind;
    const profile = UNIT_PROFILES[kind];
    const order = pendingOrderOfArmy(state, army.id);
    const pending = order !== undefined && order.nation === army.nation;
    const action = pending ? "cancel-unit-order" : "disband-regiment";
    const data = pending ? ` data-order="${order!.id}"` : ` data-army="${army.id}" data-kind="${kind}"`;
    const label = pending ? texts.cancel : texts.removeOne;
    const tip = pending ? texts.cancelTip : texts.removeOneTip;
    const parts = trustedParts({
        tip: tooltipAttrs(escapeGameText(profile.name), tip),
        data,
    });
    return html`<div class="reserve-unit-card${pending ? " unit-order-pending" : ""}" style="--nc:${color}">
        <span class="reserve-unit-glyph unit-glyph small" style="--pc:${color}" ${parts.tip}>${profile.glyph}</span>
        <strong class="reserve-unit-label">${army.name}</strong>
        <button type="button" class="arm-edit-remove reserve-remove${pending ? " order-cancel" : ""}"
            data-action="${action}"${parts.data}
            aria-label="${label}" ${parts.tip}>${label}</button>
    </div>`;
}

function orderPlace(state: GameState, stateId: number): string {
    return stateId === RESERVE_STATE
        ? t("panels.assign.sourceReserve")
        : state.states[stateId]?.name ?? t("panels.deploy.noTarget");
}

/** Shared summary used by the pending list and map placeholder tooltips. */
export function orderSummary(state: GameState, order: UnitOrder, texts: DeployTexts): {
    glyph: string; label: string; detail: string; color: string; name: string;
} {
    const color = nationDisplayColor(state, order.nation);
    if (order.kind === "deploy" && order.unitKind !== undefined) {
        const profile = UNIT_PROFILES[order.unitKind];
        return {
            glyph: profile.glyph, label: texts.kindDeploy, color, name: profile.name,
            detail: texts.detailDeploy({ name: profile.name }),
        };
    }
    const army = order.armyId === undefined ? undefined : state.armies.get(order.armyId);
    const first = army?.regiments.find((regiment) => regiment.hp > 0);
    const name = army?.name ?? t("panels.deploy.armyFallback");
    const kind = order.kind === "assign" ? texts.kindAssign
        : order.kind === "reinforce" ? texts.kindReinforce
        : texts.kindTransfer;
    const from = order.fromState === undefined ? t("panels.assign.sourceReserve") : orderPlace(state, order.fromState);
    const to = orderPlace(state, order.toState);
    return {
        glyph: first === undefined ? "◎" : UNIT_PROFILES[first.kind].glyph,
        label: kind, name, color,
        detail: order.kind === "reinforce"
            ? texts.detailReinforce({ name, from, to })
            : texts.detailMove({ name, from, to }),
    };
}

/** Recruitment queue: each unit trains for its own duration before joining the reserve. */
function recruitQueueHtml(state: GameState, texts: DeployTexts): string {
    const orders = state.unitOrders.filter((order) => order.nation === 0 && order.kind === "deploy");
    const rows = orders.length === 0
        ? html`<div class="empty-hint">${texts.recruitEmpty}</div>`
        : orders.map((order) => {
            const summary = orderSummary(state, order, texts);
            const duration = Math.max(1, order.readyDay - order.issuedDay);
            const remaining = Math.max(0, order.readyDay - state.day);
            const done = Math.min(duration, duration - remaining);
            const parts = trustedParts({
                tip: tooltipAttrs(escapeGameText(summary.label), summary.detail),
                cancelTip: tooltipAttrs(escapeGameText(texts.cancel), texts.cancelTip),
                progress: texts.recruitProgress({ done, total: duration }),
            });
            return html`<div class="unit-order-row unit-order-pending" style="--nc:${summary.color}" ${parts.tip}>
                <span class="unit-glyph small" style="--pc:${summary.color}">${summary.glyph}</span>
                <span class="unit-order-label"><b>${summary.name}</b><span>${summary.detail}</span></span>
                <span class="unit-order-meta">${parts.progress}</span>
                <button type="button" class="unit-order-cancel" data-action="cancel-unit-order"
                    data-order="${order.id}" aria-label="${texts.cancel}" ${parts.cancelTip}>${texts.cancel}</button>
            </div>`;
        }).join("");
    const parts = trustedParts({ rows });
    return html`<div class="deploy-pane order-pane recruit-pane">
        <div class="deploy-pane-head"><span>${texts.recruitTitle}</span><span>${orders.length}</span></div>
        <div class="unit-order-list">${parts.rows}</div>
    </div>`;
}

/** Queued state moves appear as dashed rows with one uniform cancel control. */
function pendingOrdersHtml(state: GameState, texts: DeployTexts): string {
    const orders = state.unitOrders.filter((order) => order.nation === 0 && order.kind !== "deploy");
    const rows = orders.length === 0
        ? html`<div class="empty-hint">${texts.pendingEmpty}</div>`
        : orders.map((order) => {
            const summary = orderSummary(state, order, texts);
            const parts = trustedParts({
                tip: tooltipAttrs(escapeGameText(summary.label), summary.detail),
                cancelTip: tooltipAttrs(escapeGameText(texts.cancel), texts.cancelTip),
            });
            return html`<div class="unit-order-row unit-order-pending" style="--nc:${summary.color}" ${parts.tip}>
                <span class="unit-glyph small" style="--pc:${summary.color}">${summary.glyph}</span>
                <span class="unit-order-label"><b>${summary.label}</b><span>${summary.detail}</span></span>
                <span class="unit-order-meta">${order.kind === "reinforce" ? texts.pendingReinforceEta : texts.pendingEta}</span>
                <button type="button" class="unit-order-cancel" data-action="cancel-unit-order"
                    data-order="${order.id}" aria-label="${texts.cancel}" ${parts.cancelTip}>${texts.cancel}</button>
            </div>`;
        }).join("");
    const parts = trustedParts({ rows });
    return html`<div class="deploy-pane order-pane">
        <div class="deploy-pane-head"><span>${texts.pendingTitle}</span><span>${orders.length}</span></div>
        <div class="unit-order-list">${parts.rows}</div>
    </div>`;
}

/** Selected own state wins; otherwise the first owned state keeps Assign usable. */
function assignmentTarget(state: GameState): number | null {
    const site = state.selected;
    const province = site === null ? null : state.provinces[site] ?? null;
    const selected = province && province.stateId >= 0 ? state.states[province.stateId] : null;
    if (selected && state.provinces[selected.center].owner === 0) return selected.id;
    return state.states.find((region) => state.provinces[region.center].owner === 0)?.id ?? null;
}

/** Army workbench (dock tab 1): reserve by type on top, training palette below. */
export function deployView(state: GameState): PanelView {
    const text: DeployTexts = deployTexts();
    const head = panelHead({
        title: text.title,
        help: { title: text.helpTitle, body: text.help },
        status: text.status(reservedUnitCount(state, 0), armyUnitCap(state, 0)),
    });
    if (state.winner !== null) {
        return { head, body: html`<div class="empty-hint">${text.ended}</div>` };
    }

    const color = nationDisplayColor(state, 0);
    const player = state.nations[0];
    const atCap = reservedUnitCount(state, 0) >= armyUnitCap(state, 0);
    const targetId = assignmentTarget(state);
    const assignParts = trustedParts({
        tip: tooltipAttrs(text.assignShort, targetId === null ? "" : text.assignTip),
    });
    const assignControl = targetId === null
        ? html`<span class="deploy-pane-action disabled" ${assignParts.tip}>${text.assignShort}</span>`
        : html`<button type="button" class="deploy-pane-action" data-action="open-assign" data-state="${targetId}" ${assignParts.tip}>${text.assignShort}</button>`;
    const parts = trustedParts({
        funds: gameHtml(game`[[funds:${Math.floor(player.funds)}]]`),
        reserve: reserveArmies(state, 0)
            .filter((army) => army.regiments.some((regiment) => regiment.hp > 0))
            .map((army) => reserveCard(state, army, color, text))
            .join("") || html`<div class="empty-hint">${text.reserveEmpty}</div>`,
        train: UNIT_KINDS.map((kind) => unitButton(state, kind, color, atCap, text)).join(""),
        assign: assignControl,
        recruit: recruitQueueHtml(state, text),
        orders: pendingOrdersHtml(state, text),
    });

    return {
        head,
        body: html`<div class="deploy-section">
            <div class="deploy-pane reserve-pane">
                <div class="deploy-pane-head"><span>${text.reserve}</span>${parts.assign}</div>
                <div class="deploy-pane-body reserve-cards">${parts.reserve}</div>
            </div>
            <div class="deploy-pane train-pane">
                <div class="deploy-pane-head"><span>${text.trainTitle}</span><span>${parts.funds}</span></div>
                <div class="deploy-pane-body">${parts.train}</div>
            </div>
            ${parts.recruit}
            ${parts.orders}
            <p class="micro-hint">${text.hint}</p>
        </div>`,
    };
}

/** Army workbench (dock tab 1): recruit into the national reserve. */
export class DeployPanel {
    private readonly engine: GameEngine;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#deploy-panel") as HTMLElement);

    constructor(engine: GameEngine) {
        this.engine = engine;
    }

    setHidden(hidden: boolean): void {
        if (hidden) this.shell.hide();
        else this.shell.show();
    }

    render(): void {
        this.shell.render(deployView(this.engine.state));
    }
}
