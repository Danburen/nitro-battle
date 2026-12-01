import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import { claimCostOf, canCancelStateClaim, hasStateClaim } from "../../game/diplomacy.ts";
import { nationDisplayColor } from "../../game/access.ts";
import type { StateRegion } from "../../game/types/entities.ts";
import { escapeGameText, game, html } from "../../common/text/text.ts";
import { tooltipAttrs } from "../../common/dom/tooltip.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { gameHtml, scopedTexts, trustedParts } from "../../common/dom/view.ts";
import { t } from "../../i18n/index.ts";

export interface ExpansionHooks {
    focus(stateId: number | null): void;
}

function expansionTexts(state: GameState) {
    const claimCost = claimCostOf(state, 0);
    const s = scopedTexts("panels.expansion.", {
        title: ["title"],
        helpTitle: ["helpTitle"],
        ended: ["ended"],
        manageEnter: ["manage.enter"],
        manageExit: ["manage.exit"],
        manageHintEnter: ["manage.hint.enter"],
        manageHintExit: ["manage.hint.exit"],
        ownerDead: ["owner.dead"],
        ownerNone: ["owner.none"],
        ownerSelf: ["owner.self"],
        reasonPrompt: ["reason.prompt"],
        pillCancel: ["pill.cancel"],
        pillClaimed: ["pill.claimed"],
        pillAdd: ["pill.add"],
        pillUnclaimed: ["pill.unclaimed"],
        draftUndoCancel: ["draft.undoCancel"],
        draftUndoAdd: ["draft.undoAdd"],
        draftMarkCancel: ["draft.markCancel"],
        draftMarkAdd: ["draft.markAdd"],
        draftUndo: ["draft.undo"],
        adjacent: ["adjacent"],
        notAdjacent: ["notAdjacent"],
        actionCancelClaim: ["action.cancelClaim"],
        actionCancel: ["action.cancel"],
        actionLocate: ["action.locate"],
        actionLocateTip: ["action.locateTip"],
        hintNoForeignLand: ["hint.noForeignLand"],
        hintNotAdjacent: ["hint.notAdjacent"],
        hintClickState: ["hint.clickState"],
    });
    return {
        ...s,
        help: () => t("panels.expansion.help", { cost: claimCost }),
        statusManage: (adds: number, cancels: number) => t("panels.expansion.status.manage", { adds, cancels }),
        statusClaims: (count: number) => t("panels.expansion.status.claims", { count }),
        stagedAdds: (count: number) => t("panels.expansion.staged.adds", { count }),
        claimsMine: (count: number) => t("panels.expansion.claims.mine", { count }),
        claimsEmpty: () => t("panels.expansion.claims.empty"),
        reasonStagedAdd: () => t("panels.expansion.reason.stagedAdd", { cost: claimCost }),
        focusDetails: (params: { owner: string; provinces: number; adjacency: string }) =>
            t("panels.expansion.focus.details", params),
        cancelClaimTip: () => t("panels.expansion.action.cancelClaimTip", { cost: claimCost }),
        cancelTip: () => t("panels.expansion.action.cancelTip", { cost: claimCost }),
        rowTip: (owner: string) => t("panels.expansion.row.tip", { owner }),
        hintInsufficient: () => t("panels.expansion.hint.insufficient", { cost: claimCost }),
    };
}
type ExpansionTexts = ReturnType<typeof expansionTexts>;

function adjacent(state: GameState, region: StateRegion): boolean {
    return region.provinces.some((site) =>
        state.graph.adjacency[site].some((edge) => state.provinces[edge.site].owner === 0));
}

function draftHint(state: GameState, region: StateRegion, ctx: ExpansionViewContext, text: ExpansionTexts): string {
    const owners = [...new Set(region.provinces.map((site) => state.provinces[site].legalOwner))]
        .filter((owner) => owner !== 0);
    const claimCost = claimCostOf(state, 0);
    const available = state.nations[0].politicalPower + (ctx.stagedCancels.size - ctx.stagedAdds.size) * claimCost;
    if (!owners.some((owner) => owner !== -1 && state.nations[owner] !== undefined)) return text.hintNoForeignLand;
    if (!adjacent(state, region) && !region.provinces.some((site) => state.provinces[site].coreNation === 0)) {
        return text.hintNotAdjacent;
    }
    if (available < claimCost) return text.hintInsufficient();
    return text.hintClickState;
}

function locateButton(region: StateRegion, text: ExpansionTexts): string {
    const parts = trustedParts({ tip: tooltipAttrs(text.actionLocate, text.actionLocateTip) });
    return html`<button class="btn btn-outline btn-sm" data-action="claim-locate" data-state="${region.id}" data-exp-focus="locate-${region.id}" ${parts.tip}>${text.actionLocate}</button>`;
}

function focusedClaimHtml(state: GameState, region: StateRegion, ctx: ExpansionViewContext, text: ExpansionTexts): string {
    const claim = state.claims.find((entry) => entry.nation === 0 && entry.stateId === region.id);
    const stagedAdd = ctx.stagedAdds.has(region.id);
    const stagedCancel = ctx.stagedCancels.has(region.id);
    const owners = [...new Set(region.provinces.map((site) => state.provinces[site].legalOwner))]
        .filter((owner) => owner !== 0);
    const ownerText = owners.length
        ? owners.map((owner) => state.nations[owner]?.name ?? text.ownerDead).join("、")
        : text.ownerNone;
    const reason = claim ? ""
        : stagedAdd ? text.reasonStagedAdd()
            : ctx.managing ? draftHint(state, region, ctx, text)
                : text.reasonPrompt;
    const pill = claim ? (stagedCancel ? text.pillCancel : text.pillClaimed)
        : stagedAdd ? text.pillAdd : text.pillUnclaimed;
    const draftLabel = stagedCancel ? text.draftUndoCancel : stagedAdd ? text.draftUndoAdd
        : claim ? text.draftMarkCancel : text.draftMarkAdd;
    const canStage = stagedCancel || stagedAdd || !claim || canCancelStateClaim(state, 0, region.id);
    const draftDisabled = trustedParts({ disabled: canStage ? "" : " disabled" });
    const cancelParts = trustedParts({
        tip: tooltipAttrs(text.actionCancelClaim, escapeGameText(text.cancelClaimTip())),
        disabled: state.winner === null && canCancelStateClaim(state, 0, region.id) ? "" : " disabled",
    });
    const draftButton = ctx.managing
        ? html`<button class="btn ${claim || stagedCancel ? "btn-outline btn-danger" : "btn-outline"}" data-action="claim-draft" data-state="${region.id}" data-exp-focus="draft-${region.id}" ${draftDisabled.disabled}>${draftLabel}</button>`
        : claim ? html`<button class="btn btn-outline btn-danger" data-action="claim-cancel" data-nation="0" data-state="${region.id}" data-exp-focus="cancel-${region.id}" ${cancelParts.tip} ${cancelParts.disabled}>${text.actionCancelClaim}</button>`
            : "";
    const reasonRow = reason ? html`<p class="diplo-note">${reason}</p>` : "";
    const parts = trustedParts({
        reasonRow,
        draftButton,
        locate: locateButton(region, text),
    });
    return html`<div class="claim-focused diplo-card" data-claim-row="${region.id}">
        <div class="diplo-head"><span class="nation-dot" style="--pc:${claim ? nationDisplayColor(state, 0) : "#8b949e"}"></span><span class="diplo-name">${region.name}</span><span class="status-pill ${claim || stagedAdd ? "ready" : "idle"}">${pill}</span></div>
        <p class="diplo-note">${text.focusDetails({
            owner: escapeGameText(ownerText),
            provinces: region.provinces.length,
            adjacency: adjacent(state, region) ? text.adjacent : text.notAdjacent,
        })}</p>
        ${parts.reasonRow}
        <div class="diplo-button-row">
            ${parts.draftButton}
            ${parts.locate}
        </div>
    </div>`;
}

function claimRowHtml(state: GameState, region: StateRegion | undefined, ctx: ExpansionViewContext, text: ExpansionTexts): string {
    if (!region) return "";
    const owners = [...new Set(region.provinces.map((site) => state.provinces[site].legalOwner))]
        .filter((owner) => owner !== 0);
    const ownerText = owners.map((owner) => state.nations[owner]?.name ?? text.ownerDead).join("、") || text.ownerSelf;
    const focused = ctx.focusedState === region.id;
    const pending = ctx.stagedCancels.has(region.id);
    const draftDisabled = trustedParts({ disabled: canCancelStateClaim(state, 0, region.id) ? "" : " disabled" });
    const cancelTipParts = trustedParts({ tip: tooltipAttrs(text.actionCancel, escapeGameText(text.cancelTip())) });
    const actionDisabled = trustedParts({ disabled: state.winner === null && canCancelStateClaim(state, 0, region.id) ? "" : " disabled" });
    const cancelButton = ctx.managing
        ? html`<button class="btn btn-outline${pending ? "" : " btn-danger"}" data-action="claim-draft" data-state="${region.id}" data-exp-focus="draft-${region.id}" ${draftDisabled.disabled}>${pending ? text.draftUndo : text.draftMarkCancel}</button>`
        : html`<button class="btn btn-outline btn-danger" data-action="claim-cancel" data-nation="0" data-state="${region.id}" data-exp-focus="cancel-${region.id}" ${cancelTipParts.tip} ${actionDisabled.disabled}>${text.actionCancel}</button>`;
    const parts = trustedParts({
        tip: tooltipAttrs(escapeGameText(region.name), escapeGameText(text.rowTip(ownerText))),
        cancel: cancelButton,
        locate: locateButton(region, text),
    });
    return html`<div class="claim-row${focused ? " focused" : ""}${pending ? " pending" : ""}" data-action="claim-focus" data-state="${region.id}" data-claim-row="${region.id}" data-exp-focus="claim-row-${region.id}" tabindex="0" role="button" ${parts.tip}>
        <span class="nation-dot" style="--pc:${nationDisplayColor(state, 0)}"></span>
        <span class="claim-name">${region.name}</span>
        <span class="claim-owner">${ownerText}</span>
        <span class="claim-badge">${pending ? text.pillCancel : text.pillClaimed}</span>
        ${parts.cancel}${parts.locate}
    </div>`;
}

function draftRowHtml(state: GameState, region: StateRegion | undefined, text: ExpansionTexts): string {
    if (!region) return "";
    const owners = [...new Set(region.provinces.map((site) => state.provinces[site].legalOwner))]
        .filter((owner) => owner !== 0);
    const ownerText = owners.map((owner) => state.nations[owner]?.name ?? text.ownerDead).join("、") || text.ownerSelf;
    const parts = trustedParts({ locate: locateButton(region, text) });
    return html`<div class="claim-row pending">
        <span class="nation-dot" style="--pc:${nationDisplayColor(state, 0)}"></span>
        <span class="claim-name">${region.name}</span>
        <span class="claim-owner">${ownerText}</span>
        <span class="claim-badge">${text.pillAdd}</span>
        <button class="btn btn-outline" data-action="claim-draft" data-state="${region.id}" data-exp-focus="draft-${region.id}">${text.draftUndo}</button>${parts.locate}
    </div>`;
}

export interface ExpansionViewContext {
    readonly state: GameState;
    readonly managing: boolean;
    readonly stagedAdds: ReadonlySet<number>;
    readonly stagedCancels: ReadonlySet<number>;
    readonly focusedState: number | null;
}

/** Pure view builder: claim list plus staged management rows. */
export function expansionView(ctx: ExpansionViewContext): PanelView {
    const { state, managing, stagedAdds, stagedCancels, focusedState } = ctx;
    const text = expansionTexts(state);
    const player = state.nations[0];
    const mine = state.claims.filter((claim) => claim.nation === 0);
    const status = managing
        ? text.statusManage(stagedAdds.size, stagedCancels.size)
        : gameHtml(game`${text.statusClaims(mine.length)}，[[politics:${Math.floor(player.politicalPower)}]]`);
    const ended = state.winner !== null ? html`<p class="diplo-requirement">${text.ended}</p>` : "";
    const manageButton = html`<button class="btn ${managing ? "btn-outline" : "btn-primary"}" data-action="${managing ? "claim-manage-exit" : "claim-manage"}" data-exp-focus="manage">${managing ? text.manageExit : text.manageEnter}</button>`;
    const focused = focusedState !== null && state.states[focusedState]
        ? focusedClaimHtml(state, state.states[focusedState], ctx, text) : "";
    const staged = managing && stagedAdds.size
        ? [html`<div class="deploy-queue-head">${text.stagedAdds(stagedAdds.size)}</div>`,
            ...[...stagedAdds].map((id) => draftRowHtml(state, state.states[id], text))].join("")
        : "";
    const claims = mine.length
        ? mine.map((claim) => claimRowHtml(state, state.states[claim.stateId], ctx, text)).join("")
        : html`<p class="diplo-note">${text.claimsEmpty()}</p>`;
    const parts = trustedParts({ ended, manageButton, focused, staged, claims });

    return {
        head: panelHead({
            title: text.title,
            help: { title: text.helpTitle, body: text.help() },
            helpAttrs: 'data-exp-focus="objective"',
            status,
        }),
        bodyClass: "diplo-body",
        focusAttr: "data-exp-focus",
        body: html`${parts.ended}
            <div class="claim-manage-bar">
                ${parts.manageButton}
                <span class="claim-manage-hint">${managing ? text.manageHintExit : text.manageHintEnter}</span>
            </div>
            ${parts.focused}
            ${parts.staged}
            <div class="deploy-queue-head">${text.claimsMine(mine.length)}</div>
            ${parts.claims}`,
    };
}

/** Expansion tab: stages claim changes in a management mode, then commits them on Esc confirm. */
export class ExpansionPanel {
    private readonly engine: GameEngine;
    private readonly hooks: ExpansionHooks;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#expansion-panel") as HTMLElement);
    private readonly el = this.shell.el;
    private focusedState: number | null = null;
    private managing = false;
    private readonly stagedAdds = new Set<number>();
    private readonly stagedCancels = new Set<number>();

    constructor(engine: GameEngine, hooks: ExpansionHooks) {
        this.engine = engine;
        this.hooks = hooks;
        this.el.addEventListener("keydown", this.onClaimRowKeyDown);
    }

    isManaging(): boolean {
        return this.managing;
    }

    enterManage(): boolean {
        if (this.engine.state.winner !== null) return false;
        this.managing = true;
        this.stagedAdds.clear();
        this.stagedCancels.clear();
        this.render();
        return true;
    }

    draft(): { adds: number[]; cancels: number[] } {
        return { adds: [...this.stagedAdds], cancels: [...this.stagedCancels] };
    }

    cancelDraft(): void {
        this.managing = false;
        this.stagedAdds.clear();
        this.stagedCancels.clear();
        this.render();
    }

    applyDraft(): { added: number; cancelled: number; failed: number } {
        let added = 0;
        let cancelled = 0;
        let failed = 0;
        for (const stateId of [...this.stagedCancels]) {
            if (this.engine.cancelClaim(stateId)) cancelled++;
            else failed++;
        }
        for (const stateId of [...this.stagedAdds]) {
            if (this.engine.claimState(stateId)) added++;
            else failed++;
        }
        this.managing = false;
        this.stagedAdds.clear();
        this.stagedCancels.clear();
        this.render();
        return { added, cancelled, failed };
    }

    /** Map click in management mode: stage an add, cancel, or undo of either. */
    toggleDraft(stateId: number): { ok: boolean; message: string } {
        const state = this.engine.state;
        const region = state.states[stateId];
        if (!region) return { ok: false, message: t("panels.expansion.toast.invalid") };
        if (state.winner !== null) return { ok: false, message: t("panels.expansion.toast.ended") };
        if (this.stagedAdds.has(stateId)) {
            this.stagedAdds.delete(stateId);
            this.render();
            return { ok: true, message: t("panels.expansion.toast.undoAdd", { name: region.name }) };
        }
        if (this.stagedCancels.has(stateId)) {
            this.stagedCancels.delete(stateId);
            this.render();
            return { ok: true, message: t("panels.expansion.toast.undoCancel", { name: region.name }) };
        }
        const claimCost = claimCostOf(state, 0);
        if (hasStateClaim(state, 0, stateId)) {
            if (!canCancelStateClaim(state, 0, stateId)) {
                return { ok: false, message: t("panels.expansion.toast.warCancel") };
            }
            this.stagedCancels.add(stateId);
            this.render();
            return { ok: true, message: t("panels.expansion.toast.markCancel", { name: region.name, cost: claimCost }) };
        }
        const available = state.nations[0].politicalPower + (this.stagedCancels.size - this.stagedAdds.size) * claimCost;
        if (available < claimCost) return { ok: false, message: t("panels.expansion.toast.insufficient", { cost: claimCost }) };
        const owners = [...new Set(region.provinces.map((site) => state.provinces[site].legalOwner))];
        if (!owners.some((owner) => owner !== 0 && owner !== -1 && state.nations[owner] !== undefined)) {
            return { ok: false, message: t("panels.expansion.toast.noForeignLand", { name: region.name }) };
        }
        if (!adjacent(state, region) && !region.provinces.some((site) => state.provinces[site].coreNation === 0)) {
            return { ok: false, message: t("panels.expansion.toast.notAdjacent") };
        }
        this.stagedAdds.add(stateId);
        this.render();
        return { ok: true, message: t("panels.expansion.toast.markAdd", { name: region.name, cost: claimCost }) };
    }

    focusFromMap(stateId: number): void {
        this.focusedState = stateId;
        this.hooks.focus(stateId);
        this.render();
        this.el.querySelector<HTMLElement>(`[data-claim-row="${stateId}"]`)?.scrollIntoView({ block: "nearest" });
    }

    clearFocus(): boolean {
        if (this.focusedState === null) return false;
        this.focusedState = null;
        this.hooks.focus(null);
        this.render();
        return true;
    }

    setHidden(hidden: boolean): void {
        if (hidden) this.shell.hide();
        else this.shell.show();
    }

    render(): void {
        this.shell.render(expansionView({
            state: this.engine.state,
            managing: this.managing,
            stagedAdds: this.stagedAdds,
            stagedCancels: this.stagedCancels,
            focusedState: this.focusedState,
        }));
    }

    private readonly onClaimRowKeyDown = (event: KeyboardEvent): void => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const row = (event.target as HTMLElement).closest<HTMLElement>("[data-action='claim-focus']");
        if (!row) return;
        event.preventDefault();
        event.stopPropagation();
        this.focusFromMap(Number(row.dataset.state));
    };
}
