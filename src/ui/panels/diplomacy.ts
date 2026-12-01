import type { GameEngine } from "../../game/engine.ts";
import type { SoundManager } from "../../audio/index.ts";
import {
    DIPLOMATIC_PROFILES, canDeclareWar, canPrepareDiplomaticAction, cancelRefund,
    decidePeace, isAtWar, truceDays, warDuration, warPrepDays,
} from "../../game/diplomacy.ts";
import { nationArmyCount, nationProvinceCount } from "../../game/rules.ts";
import { warGoalProgress } from "../../game/settlement.ts";
import { tendencyProfileOf } from "../../game/ai/tendencies.ts";
import {
    canProposeDefensePact, decideDefensePact, defensePactCooldownDays, DEFENSE_PACT_COOLDOWN,
} from "../../game/defensePact.ts";
import { hasDefensePact, nationDisplayColor } from "../../game/access.ts";
import { requestCooldownDays } from "../../game/requests.ts";
import { tradePartners, tradeResourceKinds } from "../../game/trade.ts";
import type { DiplomaticAction, DiplomaticActionKind, DiplomaticRequestKind } from "../../game/types/diplomacy.ts";
import type { GameState } from "../../game/types/state.ts";
import { escapeGameText, game, html, iconMaskStyle, setGameHtml } from "../../common/text/text.ts";
import { tooltipAttrs } from "../../common/dom/tooltip.ts";
import { decisionTooltipAttrs } from "../decision-tip.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { nationOverviewBody, nationStats } from "../nation-info.ts";
import { nationFlagHtmlFor } from "../flags.ts";
import { proposalCooldownTip, resourceNames } from "../trade.ts";
import { gameHtml, scopedTexts, trustedParts } from "../../common/dom/view.ts";
import { t } from "../../i18n/index.ts";

function diplomacyTexts() {
    const s = scopedTexts("panels.diplomacy.", {
        title: ["title"],
        helpTitle: ["help.title"],
        helpBody: ["help.body"],
        nationFallback: ["nation.fallback"],
        nationTargetFallback: ["nation.targetFallback"],
        enemyFallback: ["enemy.fallback"],
        requestTooFrequent: ["request.tooFrequent"],
        tradeGive: ["trade.request.give"],
        tradeProvides: ["trade.provides"],
        tradeWeProvide: ["trade.weProvide"],
        statusLabel: ["status.label"],
        statusDead: ["status.dead"],
        statusAtWar: ["status.atWar"],
        statusTruce: ["status.truce"],
        statusAi: ["status.ai"],
        pactProposeLabel: ["defensePact.propose.label"],
        pactBreakLabel: ["defensePact.break.label"],
        overviewTargets: ["overview.targets"],
        overviewEnded: ["overview.ended"],
        overviewNoTarget: ["overview.noTarget"],
        stateUnspecified: ["state.unspecified"],
        stateInvalid: ["state.invalid"],
        projectAnnex: ["project.annex"],
        projectExpired: ["project.expired"],
        projectTipExpired: ["project.tip.expired"],
        projectTipPreparing: ["project.tip.preparing"],
        projectTipReady: ["project.tip.ready"],
        projectCancelHint: ["project.cancelHint"],
        declareLabel: ["declare.label"],
        declareTargetFallback: ["declare.targetFallback"],
        declareTipReady: ["declare.tip.ready"],
        declareClose: ["declare.close"],
        declareHint: ["declare.hint"],
        declareConfirm: ["declare.confirm"],
        craftStart: ["craft.start"],
        craftStop: ["craft.stop"],
        craftTipStart: ["craft.tip.start"],
        craftTipStop: ["craft.tip.stop"],
        craftTipAtWar: ["craft.tip.atWar"],
        craftAnnex: ["craft.annex"],
        craftConquest: ["craft.conquest"],
        craftBlockWar: ["craft.block.war"],
        craftBlockEnded: ["craft.block.ended"],
        craftBlockBusy: ["craft.block.busy"],
        goalAnnex: ["goal.annex"],
        goalOurs: ["goal.ours"],
        goalTheirs: ["goal.theirs"],
        goalRequirementAnnex: ["goal.requirement.annex"],
        goalRequirementConquest: ["goal.requirement.conquest"],
        goalEnforceNote: ["goal.enforceNote"],
        goalTitle: ["goal.title"],
        goalEnforceLabel: ["goal.enforce.label"],
        goalEnforceTip: ["goal.enforce.tip"],
        goalEnforceButton: ["goal.enforce.button"],
        actionsHead: ["actions.head"],
        peaceAcceptLabel: ["peace.accept.label"],
        peaceAcceptTip: ["peace.accept.tip"],
        peaceRejectLabel: ["peace.reject.label"],
        peaceRejectTip: ["peace.reject.tip"],
        peaceRejectButton: ["peace.reject.button"],
        peaceProposeLabel: ["peace.propose.label"],
        peaceProposeDisabledTip: ["peace.propose.disabledTip"],
        refundClear: ["refund.clear"],
        refundAbandon: ["refund.abandon"],
        menuClose: ["menu.close"],
        menuConfirm: ["menu.confirm"],
        menuCancel: ["menu.cancel"],
        menuNote: ["menu.note"],
        menuSectionCurrent: ["menu.section.current"],
        menuSectionNew: ["menu.section.new"],
        menuEmptyCurrent: ["menu.empty.current"],
        menuEmptyClaims: ["menu.empty.claims"],
        toastCrafted: ["toast.crafted"],
        toastNone: ["toast.none"],
        toastSeparator: ["toast.separator"],
    });
    return {
        ...s,
        craftConquest: (name: string) => t("panels.diplomacy.craft.conquest", { name }),
        craftAnnex: (name: string) => t("panels.diplomacy.craft.annex", { name }),
        statusWarAll: (name: string, enemies: string) => t("panels.diplomacy.status.war.all", { name, enemies }),
        statusWarOne: (name: string, enemy: string) => t("panels.diplomacy.status.war.one", { name, enemy }),
        statusTrade: (name: string, partner: string, count: number, kinds: string) =>
            t("panels.diplomacy.status.trade", { name, partner, count, kinds }),
        statusAtWarDays: (days: number) => t("panels.diplomacy.status.atWarDays", { days }),
        statusTruceDays: (days: number) => t("panels.diplomacy.status.truceDays", { days }),
        pactProposeTip: (name: string) => t("panels.diplomacy.defensePact.propose.tip", { name }),
        pactBreakTip: (days: number) => t("panels.diplomacy.defensePact.break.tip", { days }),
        pactStatus: (name: string) => t("panels.diplomacy.defensePact.status", { name }),
        nationSwatchLabel: (name: string, status: string) =>
            t("panels.diplomacy.nation.swatchLabel", { name, status }),
        nationTip: (status: string, tendency: string, armies: number, states: number, provinces: number) =>
            t("panels.diplomacy.nation.tip", { status, tendency, armies, states, provinces }),
        overviewAnnexed: (count: number, total: number) => t("panels.diplomacy.overview.annexed", { count, total }),
        overviewWars: (count: number) => t("panels.diplomacy.overview.wars", { count }),
        overviewReady: (count: number) => t("panels.diplomacy.overview.ready", { count }),
        actionFullLabel: (label: string, scope: string) => t("panels.diplomacy.action.fullLabel", { label, scope }),
        projectConquest: (name: string) => t("panels.diplomacy.project.conquest", { name }),
        projectTip: (label: string, status: string, cancelHint: string) =>
            t("panels.diplomacy.project.tip", { label, status, cancelHint }),
        timeRemaining: (days: number) => t("panels.diplomacy.time.remaining", { days }),
        timeReadyRemaining: (days: number) => t("panels.diplomacy.time.readyRemaining", { days }),
        timePreparingRemaining: (days: number) => t("panels.diplomacy.time.preparingRemaining", { days }),
        declareTipTruce: (days: number) => t("panels.diplomacy.declare.tip.truce", { days }),
        declareTipNone: (count: number) => t("panels.diplomacy.declare.tip.none", { count }),
        declareAriaLabel: (name: string) => t("panels.diplomacy.declare.ariaLabel", { name }),
        declareValid: (days: number) => t("panels.diplomacy.declare.valid", { days }),
        declareTitle: (name: string) => t("panels.diplomacy.declare.title", { name }),
        craftCost: (cost: number, days: number, upkeep: number) =>
            t("panels.diplomacy.craft.cost", { cost, days, upkeep }),
        craftCostAnnex: (cost: number, days: number, upkeep: number) =>
            t("panels.diplomacy.craft.costAnnex", { cost, days, upkeep }),
        goalConquest: (name: string) => t("panels.diplomacy.goal.conquest", { name }),
        goalSummary: (side: string, goal: string, held: number, total: number, enforceNote: string) =>
            t("panels.diplomacy.goal.summary", { side, goal, held, total, enforceNote }),
        peaceProposeWhite: (name: string) => t("panels.diplomacy.peace.propose.white", { name }),
        actionsDialogLabel: (name: string) => t("panels.diplomacy.actions.dialogLabel", { name }),
        menuDelta: (sign: string, amount: number) => t("panels.diplomacy.menu.delta", { sign, amount }),
        refundCancel: (refund: number, spent: number) => t("panels.diplomacy.refund.cancel", { refund, spent }),
        toastCancelled: (count: number) => t("panels.diplomacy.toast.cancelled", { count }),
    };
}
type DiplomacyTexts = ReturnType<typeof diplomacyTexts>;

/** Compact war / trade relationship strip between nation stats and 外交行动. */
function statusBarHtml(state: GameState, nationId: number, text: DiplomacyTexts): string {
    const nation = state.nations[nationId];
    if (!nation) return "";
    const enemies = state.nations.filter((other) => other.id !== nationId && isAtWar(state, nationId, other.id));
    const partners = tradePartners(state, nationId);
    const pactPartners = state.defensePacts
        .filter((pact) => pact.a === nationId || pact.b === nationId)
        .map((pact) => pact.a === nationId ? pact.b : pact.a)
        .filter((id) => state.nations[id]?.alive === true);
    const listSep = t("common.listSeparator");
    const label = text.statusLabel;
    const rows: string[] = [];
    if (enemies.length) {
        const allTip = text.statusWarAll(nation.name, enemies.map((enemy) => enemy.name).join(listSep));
        const selfParts = trustedParts({
            tip: tooltipAttrs(escapeGameText(nation.name), escapeGameText(allTip)),
            flag: nationFlagHtmlFor(state, nationId, 18),
        });
        const self = html`<span class="diplo-status-flag" ${selfParts.tip}>${selfParts.flag}</span>`;
        const flags = enemies.map((enemy) => {
            const oneTip = text.statusWarOne(nation.name, enemy.name);
            const flagParts = trustedParts({
                tip: tooltipAttrs(escapeGameText(enemy.name), escapeGameText(oneTip)),
                flag: nationFlagHtmlFor(state, enemy.id, 18),
            });
            return html`<span class="diplo-status-flag" ${flagParts.tip}>${flagParts.flag}</span>`;
        }).join("");
        const rowParts = trustedParts({ icon: iconMaskStyle("war"), self, flags });
        rows.push(html`<div class="diplo-status-row"><span class="icon-glyph diplo-status-icon diplo-status-icon--war" aria-hidden="true" ${rowParts.icon}></span><span class="diplo-status-items">${rowParts.self}${rowParts.flags}</span></div>`);
    }
    if (partners.length) {
        const flags = partners.map((partnerId) => {
            const partner = state.nations[partnerId];
            if (!partner) return "";
            const kinds = tradeResourceKinds(state, nationId, partnerId);
            const body = text.statusTrade(nation.name, partner.name, kinds.length, resourceNames(kinds));
            const flagParts = trustedParts({
                tip: tooltipAttrs(escapeGameText(partner.name), escapeGameText(body)),
                flag: nationFlagHtmlFor(state, partnerId, 18),
            });
            return html`<span class="diplo-status-flag" ${flagParts.tip}>${flagParts.flag}</span>`;
        }).join("");
        const rowParts = trustedParts({ icon: iconMaskStyle("trade"), flags });
        rows.push(html`<div class="diplo-status-row"><span class="icon-glyph diplo-status-icon diplo-status-icon--trade" aria-hidden="true" ${rowParts.icon}></span><span class="diplo-status-items">${rowParts.flags}</span></div>`);
    }
    if (pactPartners.length) {
        const flags = pactPartners.map((partnerId) => {
            const partner = state.nations[partnerId];
            if (!partner) return "";
            const flagParts = trustedParts({
                tip: tooltipAttrs(escapeGameText(partner.name), escapeGameText(text.pactStatus(partner.name))),
                flag: nationFlagHtmlFor(state, partnerId, 18),
            });
            return html`<span class="diplo-status-flag" ${flagParts.tip}>${flagParts.flag}</span>`;
        }).join("");
        const rowParts = trustedParts({ icon: iconMaskStyle("treaty"), flags });
        rows.push(html`<div class="diplo-status-row"><span class="icon-glyph diplo-status-icon diplo-status-icon--pact" aria-hidden="true" ${rowParts.icon}></span><span class="diplo-status-items">${rowParts.flags}</span></div>`);
    }
    const parts = trustedParts({ rows: rows.join("") });
    return rows.length ? html`<div class="diplo-status" aria-label="${label}">${parts.rows}</div>` : "";
}

function readyActions(state: GameState, nationId: number): DiplomaticAction[] {
    return state.diplomaticActions.filter((action) => action.nation === 0 && action.target === nationId
        && state.day >= action.readyDay && state.day < action.expiresDay
        && canDeclareWar(state, 0, nationId, action.id));
}

function stateName(state: GameState, stateId: number | null, text: DiplomacyTexts): string {
    return stateId === null ? text.stateUnspecified : state.states[stateId]?.name ?? text.stateInvalid;
}

function actionLabel(state: GameState, action: DiplomaticAction, text: DiplomacyTexts): string {
    const scope = action.kind === "annex"
        ? state.nations[action.target]?.name ?? text.nationTargetFallback
        : stateName(state, action.stateId, text);
    return text.actionFullLabel(DIPLOMATIC_PROFILES[action.kind].label, scope);
}

function projectsHtml(state: GameState, nationId: number, text: DiplomacyTexts): string {
    const projects = state.diplomaticActions.filter((action) => action.nation === 0 && action.target === nationId);
    if (!projects.length) return "";
    const cancelHint = text.projectCancelHint;
    const chips = projects.map((action) => {
        const preparing = state.day < action.readyDay;
        const expired = state.day >= action.expiresDay;
        const ready = !preparing && !expired;
        const short = action.kind === "annex" ? text.projectAnnex : text.projectConquest(stateName(state, action.stateId, text));
        const time = expired ? text.projectExpired
            : preparing ? text.timeRemaining(action.readyDay - state.day)
                : text.timeReadyRemaining(action.expiresDay - state.day);
        const status = expired ? text.projectTipExpired
            : preparing ? text.projectTipPreparing : text.projectTipReady;
        const tip = text.projectTip(actionLabel(state, action, text), status, cancelHint);
        const chipParts = trustedParts({ tip: tooltipAttrs(escapeGameText(short), tip) });
        return html`<span class="diplo-project-chip${ready ? " ready" : ""}${expired ? " expired" : ""}" ${chipParts.tip}>${short}，${time}</span>`;
    }).join("");
    const parts = trustedParts({ chips });
    return html`<div class="diplo-projects">${parts.chips}</div>`;
}

/** Cooldown wins over the normal tooltip; the button stays visible but inert. */
function requestGate(
    state: GameState, kind: DiplomaticRequestKind, nationId: number, normalTip: string, text: DiplomacyTexts,
): { readonly blocked: boolean; readonly attrs: string; readonly tip: string } {
    const days = Math.max(
        requestCooldownDays(state, kind, nationId),
        kind === "defense-pact" ? defensePactCooldownDays(state, 0, nationId) : 0,
    );
    return days > 0
        ? {
            blocked: true,
            attrs: 'aria-disabled="true"',
            tip: tooltipAttrs(text.requestTooFrequent, proposalCooldownTip(days)),
        }
        : { blocked: false, attrs: "", tip: normalTip };
}

/** Preview authorization as if the marked cancellations (and their refunds) had already been applied. */
function craftAllowed(
    state: GameState, cancels: ReadonlySet<number>, kind: DiplomaticActionKind, target: number, stateId: number | null,
): boolean {
    const refund = state.diplomaticActions.reduce(
        (sum, action) => sum + (cancels.has(action.id) ? cancelRefund(state, action) : 0), 0);
    const nations = state.nations.slice();
    nations[0] = { ...nations[0], politicalPower: nations[0].politicalPower + refund };
    const preview = {
        ...state,
        nations,
        diplomaticActions: state.diplomaticActions.filter((action) => !cancels.has(action.id)),
    };
    return canPrepareDiplomaticAction(preview, 0, kind, target, stateId);
}

/** Bilateral defense pact action rendered inline with the other diplomatic actions. */
function defensePactActionsHtml(state: GameState, nationId: number, text: DiplomacyTexts): string {
    if (state.winner !== null) return "";
    if (hasDefensePact(state, 0, nationId)) {
        const label = text.pactBreakLabel;
        const parts = trustedParts({ tip: tooltipAttrs(label, text.pactBreakTip(DEFENSE_PACT_COOLDOWN)) });
        return html`<button class="btn btn-outline" data-action="break-defense-pact" data-nation="${nationId}" ${parts.tip}>${label}</button>`;
    }
    const target = state.nations[nationId];
    if (!target?.alive) return "";
    const label = text.pactProposeLabel;
    const tip = decisionTooltipAttrs(
        text.pactProposeTip(escapeGameText(target.name)),
        [{ decision: decideDefensePact(state, 0, nationId) }],
    );
    const gate = requestGate(state, "defense-pact", nationId, tip, text);
    const disabled = canProposeDefensePact(state, 0, nationId) ? "" : " disabled";
    const parts = trustedParts({ attrs: `${gate.attrs}${disabled}`, tip: gate.tip });
    return html`<button class="btn btn-outline${gate.blocked ? " cooldown" : ""}" data-action="propose-defense-pact" data-nation="${nationId}" ${parts.attrs} ${parts.tip}>${label}</button>`;
}

function nationHtml(state: GameState, nationId: number, text: DiplomacyTexts): string {
    const nation = state.nations[nationId];
    const atWar = isAtWar(state, 0, nationId);
    const hasOffer = state.peaceOffers.includes(nationId);
    const truce = truceDays(state, 0, nationId);
    const status = !nation.alive ? text.statusDead
        : atWar ? text.statusAtWarDays(warDuration(state, 0, nationId))
            : truce > 0 ? text.statusTruceDays(truce) : text.statusAi;
    const summary = nationStats(state, nationId);
    const pillClass = !nation.alive ? "dead" : atWar ? "war" : "idle";
    const headParts = trustedParts({ flag: nationFlagHtmlFor(state, nation.id, 26) });
    const head = html`<div class="diplo-head">${headParts.flag}<span class="diplo-name">${nation.name}</span><span class="status-pill ${pillClass}">${status}</span></div>`;
    const stats = nationOverviewBody(state, summary, " diplo-kv");
    const baseParts = trustedParts({ head, stats });
    const base = html`${baseParts.head}${baseParts.stats}<div class="diplo-divider"></div>`;
    if (!nation.alive) {
        const parts = trustedParts({ base, projects: projectsHtml(state, nationId, text) });
        return html`<div class="diplo-row dead diplo-card" data-diplo-card="${nationId}" tabindex="-1">${parts.base}${parts.projects}</div>`;
    }

    const ready = readyActions(state, nationId);
    const claimCount = state.claims.filter((claim) => claim.nation === 0 &&
        state.states[claim.stateId]?.provinces.some((site) => state.provinces[site].legalOwner === nationId)).length;
    const declareTip = ready.length ? text.declareTipReady
        : truce > 0 ? text.declareTipTruce(truce) : text.declareTipNone(claimCount);
    const declareLabel = text.declareLabel;
    const declareParts = trustedParts({
        disabled: ready.length && state.winner === null ? "" : " disabled",
        tip: tooltipAttrs(declareLabel, declareTip),
    });
    const declareBtn = html`<button class="btn btn-primary" data-action="declare-open" data-nation="${nationId}" data-diplo-focus="declare-${nationId}" ${declareParts.disabled} ${declareParts.tip}>${declareLabel}</button>`;

    const preparing = state.diplomaticActions.some((action) => action.nation === 0 && action.target === nationId && state.day < action.readyDay);
    const craftLabel = preparing ? text.craftStop : text.craftStart;
    const craftTip = preparing ? text.craftTipStop : text.craftTipStart;
    const craftParts = trustedParts({
        disabled: atWar || state.winner !== null ? " disabled" : "",
        tip: tooltipAttrs(craftLabel, atWar ? text.craftTipAtWar : craftTip),
    });
    const craftBtn = html`<button class="btn btn-outline" data-action="diplo-menu-open" data-nation="${nationId}" data-diplo-focus="menu-${nationId}" ${craftParts.disabled} ${craftParts.tip}>${craftLabel}</button>`;

    let goalHtml = "";
    const actionButtons: string[] = [craftBtn];
    if (atWar) {
        const war = state.wars.find((item) => (item.aggressor === 0 && item.defender === nationId) || (item.aggressor === nationId && item.defender === 0));
        if (war) {
            const progress = warGoalProgress(state, war);
            const ours = war.aggressor === 0;
            const goal = war.goal === "annex" ? text.goalAnnex : text.goalConquest(stateName(state, war.stateId, text));
            const requirement = war.goal === "annex" ? text.goalRequirementAnnex : text.goalRequirementConquest;
            const summary = text.goalSummary(
                ours ? text.goalOurs : text.goalTheirs, goal, progress.held, progress.total,
                progress.canEnforce ? text.goalEnforceNote : "",
            );
            const goalParts = trustedParts({ tip: tooltipAttrs(text.goalTitle, escapeGameText(requirement)) });
            goalHtml = html`<div class="diplo-goal" ${goalParts.tip}>${summary}</div>`;
            if (ours) {
                const enforceParts = trustedParts({
                    disabled: progress.canEnforce && state.winner === null ? "" : " disabled",
                    tip: tooltipAttrs(text.goalEnforceLabel, text.goalEnforceTip),
                });
                actionButtons.push(html`<button class="btn btn-outline" data-action="enforce-war-goal" data-nation="${nationId}" data-diplo-focus="enforce-${nationId}" ${enforceParts.disabled} ${enforceParts.tip}>${text.goalEnforceButton}</button>`);
            }
        }
        const peaceEnabled = state.winner === null ? "" : " disabled";
        const offerParts = trustedParts({
            disabled: peaceEnabled,
            acceptTip: tooltipAttrs(text.peaceAcceptLabel, text.peaceAcceptTip),
            rejectTip: tooltipAttrs(text.peaceRejectLabel, text.peaceRejectTip),
        });
        const proposeParts = trustedParts({
            disabled: peaceEnabled,
            tip: decisionTooltipAttrs(text.peaceProposeWhite(escapeGameText(nation.name)), [{ decision: decidePeace(state, nationId, 0) }]),
        });
        actionButtons.push(hasOffer
            ? html`<button class="btn btn-outline" data-action="accept-peace" data-nation="${nationId}" data-diplo-focus="accept-${nationId}" ${offerParts.disabled} ${offerParts.acceptTip}>${text.peaceAcceptLabel}</button><button class="btn btn-outline" data-action="reject-peace" data-nation="${nationId}" data-diplo-focus="reject-${nationId}" ${offerParts.disabled} ${offerParts.rejectTip}>${text.peaceRejectButton}</button>`
            : html`<button class="btn btn-outline" data-action="propose-peace" data-nation="${nationId}" data-diplo-focus="peace-${nationId}" ${proposeParts.disabled} ${proposeParts.tip}>${text.peaceProposeLabel}</button>`);
    } else {
        const disabledParts = trustedParts({ tip: tooltipAttrs(text.peaceProposeLabel, text.peaceProposeDisabledTip) });
        actionButtons.push(html`<button class="btn btn-outline" data-action="propose-peace" data-nation="${nationId}" data-diplo-focus="peace-${nationId}" disabled ${disabledParts.tip}>${text.peaceProposeLabel}</button>`);
        actionButtons.push(declareBtn);
    }

    actionButtons.push(defensePactActionsHtml(state, nationId, text));
    const parts = trustedParts({
        base,
        statusBar: statusBarHtml(state, nationId, text),
        actions: actionButtons.join(""),
        goal: goalHtml,
        projects: projectsHtml(state, nationId, text),
    });
    return html`<div class="diplo-row diplo-card${hasOffer ? " offer" : ""}" data-diplo-card="${nationId}" tabindex="-1">
        ${parts.base}
        ${parts.statusBar}
        <div class="diplo-actions-head">${text.actionsHead}</div>
        <div class="diplo-button-row">${parts.actions}</div>
        ${parts.goal}${parts.projects}
    </div>`;
}

function relationsHtml(state: GameState, target: number | null, text: DiplomacyTexts): string {
    const others = state.nations.filter((nation) => !nation.isPlayer);
    const conquered = others.filter((nation) => !nation.alive).length;
    const wars = others.filter((nation) => nation.alive && isAtWar(state, 0, nation.id)).length;
    const ready = state.diplomaticActions.filter((action) => action.nation === 0
        && state.day >= action.readyDay && state.day < action.expiresDay
        && canDeclareWar(state, 0, action.target, action.id)).length;
    const annexed = text.overviewAnnexed(conquered, others.length);
    const warsText = text.overviewWars(wars);
    const readyText = text.overviewReady(ready);
    const tabs = others.map((nation) => {
        const selected = target === nation.id;
        const war = nation.alive && isAtWar(state, 0, nation.id);
        const truce = nation.alive && !war && truceDays(state, 0, nation.id) > 0;
        const status = !nation.alive ? text.statusDead
            : war ? text.statusAtWar : truce ? text.statusTruce : text.statusAi;
        const controlledStates = state.states.filter((region) =>
            region.provinces.some((site) => state.provinces[site].owner === nation.id)).length;
        const tip = text.nationTip(
            status, tendencyProfileOf(nation.tendency).name,
            nationArmyCount(state, nation.id), controlledStates, nationProvinceCount(state, nation.id),
        );
        const label = text.nationSwatchLabel(nation.name, status);
        const color = nationDisplayColor(state, nation.id);
        const swatchParts = trustedParts({
            tip: tooltipAttrs(escapeGameText(nation.name), tip),
            flag: nationFlagHtmlFor(state, nation.id, 22),
        });
        return html`<button class="diplo-swatch${selected ? " selected" : ""}${nation.alive ? "" : " dead"}${war ? " war" : ""}${truce ? " truce" : ""}" role="tab" aria-selected="${selected}"
            aria-label="${label}" style="--pc:${color}"
            data-action="diplo-target" data-nation="${nation.id}" data-diplo-focus="nation-${nation.id}"
            ${swatchParts.tip}>${swatchParts.flag}</button>`;
    }).join("");
    const ended = state.winner !== null ? html`<p class="diplo-requirement">${text.overviewEnded}</p>` : "";
    const card = target !== null ? nationHtml(state, target, text) : html`<p class="diplo-note">${text.overviewNoTarget}</p>`;
    const parts = trustedParts({ tabs, ended, card });
    return html`
        <div class="diplo-overview-stats">
            <span class="status-pill ready">${annexed}</span>
            <span class="status-pill ${wars ? "war" : "idle"}">${warsText}</span>
            <span class="status-pill ${ready ? "ready" : "idle"}">${readyText}</span>
        </div>
        <div class="diplo-swatches" role="tablist" aria-label="${text.overviewTargets}">${parts.tabs}</div>
        ${parts.ended}
        ${parts.card}
    `;
}

export interface DiplomacyViewContext {
    readonly state: GameState;
    readonly target: number | null;
}

/** Pure view builder: the static diplomacy panel body, head and focus contract. */
export function diplomacyView(ctx: DiplomacyViewContext): PanelView {
    const { state, target } = ctx;
    const text = diplomacyTexts();
    const player = state.nations[0];
    const status = gameHtml(game`[[politics:${Math.floor(player.politicalPower)}]]`);
    const parts = trustedParts({ body: relationsHtml(state, target, text) });
    return {
        head: panelHead({
            title: text.title,
            help: { title: text.helpTitle, body: text.helpBody },
            helpAttrs: 'data-diplo-focus="objective"',
            status,
        }),
        bodyClass: "diplo-body",
        focusAttr: "data-diplo-focus",
        body: html`${parts.body}`,
    };
}

export interface DiplomacyHooks {
    toast(message: string): void;
    sound: SoundManager;
}

interface CraftPick {
    kind: DiplomaticActionKind;
    stateId: number | null;
}

/** Compact diplomacy: color-swatch nation tabs, one nation card, declare popover and a centered CB menu. */
export class DiplomacyPanel {
    private readonly engine: GameEngine;
    private readonly hooks: DiplomacyHooks;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#diplomacy-panel") as HTMLElement);
    private readonly el = this.shell.el;
    private readonly hud = this.el.closest<HTMLElement>("#hud") as HTMLElement;
    private scrollTop = 0;
    private target: number | null = null;
    private viewSignature = "";
    private declarePop: HTMLElement | null = null;
    private declareNation: number | null = null;
    private declarePick: number | null = null;
    private scrollBody: HTMLElement | null = null;
    private menuEl: HTMLElement | null = null;
    private menuNation: number | null = null;
    private menuCancels = new Set<number>();
    private menuCraft: CraftPick | null = null;

    constructor(engine: GameEngine, hooks: DiplomacyHooks) {
        this.engine = engine;
        this.hooks = hooks;
        this.el.addEventListener("keydown", this.onPanelKeyDown);
        this.el.addEventListener("click", this.onPanelClick);
    }

    setTarget(nationId: number): void {
        const nation = this.engine.state.nations[nationId];
        if (!nation || nation.isPlayer) return;
        this.closeDeclare();
        this.closeActionMenu();
        this.target = nationId;
        this.render();
    }

    setHidden(hidden: boolean): void {
        const body = this.el.querySelector<HTMLElement>(".diplo-body");
        if (hidden && body && body.clientHeight > 0) this.scrollTop = body.scrollTop;
        if (hidden) {
            this.closeDeclare();
            this.closeActionMenu();
            this.shell.hide();
        } else {
            this.shell.show();
            if (body) body.scrollTop = this.scrollTop;
        }
    }

    destroy(): void {
        this.closeDeclare();
        this.closeActionMenu();
    }

    render(): void {
        const oldBody = this.el.querySelector<HTMLElement>(".diplo-body");
        if (oldBody && oldBody.clientHeight > 0) this.scrollTop = oldBody.scrollTop;
        const active = document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement)
            ? document.activeElement : null;
        const focusKey = active?.dataset.diploFocus;
        const focusCard = active?.closest<HTMLElement>("[data-diplo-card]")?.dataset.diploCard;

        const state = this.engine.state;
        const others = state.nations.filter((nation) => !nation.isPlayer);
        if (this.target === null || !others.some((nation) => nation.id === this.target)) {
            this.target = others.find((nation) => nation.alive && isAtWar(state, 0, nation.id))?.id
                ?? others.find((nation) => nation.alive)?.id ?? others[0]?.id ?? null;
        }

        const signature = `${this.target}:${this.target !== null && isAtWar(state, 0, this.target)}`;
        if (signature !== this.viewSignature) {
            this.scrollTop = 0;
            if (oldBody) oldBody.scrollTop = 0;
        }
        this.viewSignature = signature;

        this.shell.render(diplomacyView({
            state,
            target: this.target,
        }));

        // renderPanel restores data-diplo-focus; the old card fallback is still needed.
        if (active && focusCard !== undefined) {
            const restored = focusKey !== undefined && document.activeElement instanceof HTMLElement
                && document.activeElement.getAttribute("data-diplo-focus") === focusKey;
            if (!restored) {
                [...this.el.querySelectorAll<HTMLElement>("[data-diplo-card]")]
                    .find((element) => element.dataset.diploCard === focusCard)
                    ?.focus({ preventScroll: true });
            }
        }
        this.syncDeclare();
        this.syncActionMenu();
    }

    private readonly onPanelKeyDown = (event: KeyboardEvent): void => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-action='diplo-target']");
        if (!tab || !this.el.contains(tab)) return;
        event.preventDefault();
        event.stopPropagation();
        this.setTarget(Number(tab.dataset.nation));
    };

    private readonly onPanelClick = (event: MouseEvent): void => {
        if (!this.el.contains(event.target as Node)) return;
    };

    /* ---- centered diplomatic-action menu ---- */

    openActionMenu(nationId: number): void {
        if (this.menuEl && this.menuNation === nationId) {
            this.closeActionMenu();
            return;
        }
        this.closeActionMenu();
        const nation = this.engine.state.nations[nationId];
        if (!nation || nation.isPlayer || !nation.alive) return;
        const text = diplomacyTexts();
        this.menuNation = nationId;
        this.menuCancels.clear();
        this.menuCraft = null;
        const scrim = document.createElement("div");
        scrim.className = "diplo-menu-scrim";
        const label = text.actionsDialogLabel(nation.name);
        setGameHtml(scrim, html`<div class="diplo-menu" role="dialog" aria-label="${label}" tabindex="-1"></div>`);
        this.hud.appendChild(scrim);
        this.menuEl = scrim;
        scrim.addEventListener("click", this.onMenuClick);
        scrim.addEventListener("change", this.onMenuChange);
        this.fillActionMenu();
        scrim.querySelector<HTMLElement>(".diplo-menu")?.focus({ preventScroll: true });
    }

    closeActionMenu(): boolean {
        if (!this.menuEl) return false;
        this.menuEl.removeEventListener("click", this.onMenuClick);
        this.menuEl.removeEventListener("change", this.onMenuChange);
        this.menuEl.remove();
        this.menuEl = null;
        this.menuNation = null;
        this.menuCancels.clear();
        this.menuCraft = null;
        return true;
    }

    private readonly onMenuClick = (event: Event): void => {
        const target = event.target as HTMLElement;
        if (target === this.menuEl || target.closest("[data-menu-close]")) {
            this.closeActionMenu();
            return;
        }
        if (target.closest("[data-menu-confirm]")) this.confirmActionMenu();
    };

    private readonly onMenuChange = (event: Event): void => {
        const input = event.target as HTMLInputElement;
        const role = input.dataset.role;
        if (role === "cancel") {
            const id = Number(input.dataset.id);
            if (input.checked) this.menuCancels.add(id);
            else this.menuCancels.delete(id);
        } else if (role === "craft") {
            const kind = input.dataset.kind as DiplomaticActionKind;
            const stateId = kind === "annex" ? null : Number(input.dataset.state);
            if (input.checked) this.menuCraft = { kind, stateId };
            else if (this.menuCraft?.kind === kind && this.menuCraft.stateId === stateId) this.menuCraft = null;
        } else return;
        const key = role === "cancel" ? `[data-role="cancel"][data-id="${input.dataset.id}"]`
            : `[data-role="craft"][data-kind="${input.dataset.kind}"]${input.dataset.state ? `[data-state="${input.dataset.state}"]` : ""}`;
        this.fillActionMenu();
        this.menuEl?.querySelector<HTMLInputElement>(key)?.focus({ preventScroll: true });
    };

    private fillActionMenu(): void {
        if (!this.menuEl || this.menuNation === null) return;
        const state = this.engine.state;
        const text = diplomacyTexts();
        const nationId = this.menuNation;
        const nation = state.nations[nationId];
        const card = this.menuEl.querySelector<HTMLElement>(".diplo-menu");
        if (!card) return;
        const atWar = isAtWar(state, 0, nationId);
        const projects = state.diplomaticActions.filter((action) => action.nation === 0 && action.target === nationId);
        for (const id of [...this.menuCancels]) if (!projects.some((action) => action.id === id)) this.menuCancels.delete(id);

        const projectRows = projects.map((action) => {
            const preparing = state.day < action.readyDay;
            const expired = state.day >= action.expiresDay;
            const refund = cancelRefund(state, action);
            const spent = action.upkeepSpent ?? 0;
            const time = expired ? text.projectExpired
                : preparing ? text.timePreparingRemaining(action.readyDay - state.day)
                    : text.timeReadyRemaining(action.expiresDay - state.day);
            const refundNote = expired ? text.refundClear
                : preparing ? text.refundCancel(refund, spent) : text.refundAbandon;
            const checked = this.menuCancels.has(action.id);
            const label = actionLabel(state, action, text);
            const rowParts = trustedParts({
                checked: checked ? "checked" : "",
                disabled: state.winner !== null ? " disabled" : "",
            });
            return html`<label class="diplo-menu-row">
                <input type="checkbox" data-role="cancel" data-id="${action.id}" ${rowParts.checked} ${rowParts.disabled} />
                <span class="diplo-menu-main"><b>${label}</b><span>${time}，${refundNote}</span></span>
            </label>`;
        }).join("");

        const claims = state.claims.filter((claim) => claim.nation === 0 &&
            state.states[claim.stateId]?.provinces.some((site) => state.provinces[site].legalOwner === nationId));
        const craftRows = claims.map((claim) => {
            const region = state.states[claim.stateId];
            const allowed = !atWar && craftAllowed(state, this.menuCancels, "conquest", nationId, region.id);
            const picked = this.menuCraft?.kind === "conquest" && this.menuCraft.stateId === region.id;
            const profile = DIPLOMATIC_PROFILES.conquest;
            const label = text.craftConquest(region.name);
            const cost = text.craftCost(profile.cost, warPrepDays(state, 0, "conquest"), profile.upkeep);
            const rowParts = trustedParts({
                checked: picked ? "checked" : "",
                disabled: allowed ? "" : " disabled",
            });
            return html`<label class="diplo-menu-row">
                <input type="checkbox" data-role="craft" data-kind="conquest" data-state="${region.id}" ${rowParts.checked} ${rowParts.disabled} />
                <span class="diplo-menu-main"><b>${label}</b><span>${cost}</span></span>
            </label>`;
        }).join("");
        const annexAllowed = !atWar && craftAllowed(state, this.menuCancels, "annex", nationId, null);
        const annexPicked = this.menuCraft?.kind === "annex";
        const annexProfile = DIPLOMATIC_PROFILES.annex;
        const annexLabel = text.craftAnnex(nation?.name ?? "?");
        const annexCost = text.craftCostAnnex(annexProfile.cost, warPrepDays(state, 0, "annex"), annexProfile.upkeep);
        const annexParts = trustedParts({
            checked: annexPicked ? "checked" : "",
            disabled: annexAllowed ? "" : " disabled",
        });
        const annexRow = html`<label class="diplo-menu-row">
            <input type="checkbox" data-role="craft" data-kind="annex" ${annexParts.checked} ${annexParts.disabled} />
            <span class="diplo-menu-main"><b>${annexLabel}</b><span>${annexCost}</span></span>
        </label>`;

        const craftBlockReason = atWar ? text.craftBlockWar
            : state.winner !== null ? text.craftBlockEnded
                : projects.some((action) => state.day < action.readyDay && !this.menuCancels.has(action.id))
                    ? text.craftBlockBusy : "";
        const delta = (this.menuCraft ? -DIPLOMATIC_PROFILES[this.menuCraft.kind].cost : 0)
            + [...this.menuCancels].reduce((sum, id) => {
                const action = projects.find((item) => item.id === id);
                return sum + (action ? cancelRefund(state, action) : 0);
            }, 0);
        const changed = this.menuCancels.size > 0 || this.menuCraft !== null;
        const dialogLabel = text.actionsDialogLabel(nation?.name ?? "?");
        const closeLabel = text.menuClose;
        const deltaText = text.menuDelta(delta > 0 ? "+" : "", delta);
        const confirmEnabled = changed && state.winner === null ? "" : " disabled";
        const emptyCurrent = html`<p class="diplo-menu-empty">${text.menuEmptyCurrent}</p>`;
        const emptyClaims = html`<p class="diplo-menu-empty">${text.menuEmptyClaims}</p>`;
        const blockReason = craftBlockReason ? html`<p class="diplo-menu-empty">${craftBlockReason}</p>` : "";
        const parts = trustedParts({
            current: projectRows || emptyCurrent,
            blockReason,
            craftRows: craftRows || emptyClaims,
            annexRow,
            confirmEnabled,
        });
        setGameHtml(card, html`
            <div class="diplo-menu-head"><span>${dialogLabel}</span><button class="diplo-menu-x" data-menu-close aria-label="${closeLabel}">×</button></div>
            <p class="diplo-menu-note">${text.menuNote}</p>
            <div class="diplo-menu-section">${text.menuSectionCurrent}</div>
            ${parts.current}
            <div class="diplo-menu-section">${text.menuSectionNew}</div>
            ${parts.blockReason}
            ${parts.craftRows}
            ${parts.annexRow}
            <div class="diplo-menu-foot">
                <span class="diplo-menu-delta ${delta > 0 ? "pos" : delta < 0 ? "neg" : ""}">${deltaText}</span>
                <button class="btn btn-primary" data-menu-confirm ${parts.confirmEnabled}>${text.menuConfirm}</button>
                <button class="btn" data-menu-close>${text.menuCancel}</button>
            </div>`);
    }

    private confirmActionMenu(): void {
        if (this.menuNation === null) return;
        const text = diplomacyTexts();
        const nationId = this.menuNation;
        let cancelled = 0;
        let crafted = 0;
        for (const id of [...this.menuCancels]) if (this.engine.cancelDiplomaticAction(id)) cancelled++;
        if (this.menuCraft && this.engine.prepareDiplomaticAction(this.menuCraft.kind, nationId, this.menuCraft.stateId)) crafted++;
        this.hooks.sound.play(crafted ? "recruit" : "select");
        const parts: string[] = [];
        if (cancelled) parts.push(text.toastCancelled(cancelled));
        if (crafted) parts.push(text.toastCrafted);
        this.hooks.toast(parts.length ? parts.join(text.toastSeparator) : text.toastNone);
        this.closeActionMenu();
    }

    private syncActionMenu(): void {
        if (!this.menuEl || this.menuNation === null) return;
        const state = this.engine.state;
        const nation = state.nations[this.menuNation];
        if (state.winner !== null || !nation?.alive || isAtWar(state, 0, this.menuNation)) {
            this.closeActionMenu();
            return;
        }
        this.fillActionMenu();
    }

    /* ---- declare-war popover ---- */

    openDeclare(nationId: number): void {
        const text = diplomacyTexts();
        if (this.declarePop && this.declareNation === nationId) {
            this.closeDeclare();
            return;
        }
        this.closeDeclare();
        const ready = readyActions(this.engine.state, nationId);
        if (!ready.length) return;
        this.declareNation = nationId;
        // Preselect the first ready casus belli so a single confirm click can declare.
        this.declarePick = ready[0].id;
        const pop = document.createElement("div");
        pop.className = "declare-pop";
        pop.setAttribute("role", "dialog");
        const name = this.engine.state.nations[nationId]?.name ?? text.declareTargetFallback;
        pop.setAttribute("aria-label", text.declareAriaLabel(name));
        this.hud.appendChild(pop);
        this.declarePop = pop;
        pop.addEventListener("click", this.onPopClick);
        document.addEventListener("pointerdown", this.onDocPointerDown, true);
        window.addEventListener("resize", this.onWindowResize);
        this.fillDeclare();
        this.attachScroll();
        this.positionDeclare();
    }

    closeDeclare(): boolean {
        if (!this.declarePop) return false;
        this.declarePop.removeEventListener("click", this.onPopClick);
        document.removeEventListener("pointerdown", this.onDocPointerDown, true);
        window.removeEventListener("resize", this.onWindowResize);
        this.scrollBody?.removeEventListener("scroll", this.onBodyScroll);
        this.scrollBody = null;
        this.declarePop.remove();
        this.declarePop = null;
        this.declareNation = null;
        this.declarePick = null;
        return true;
    }

    private readonly onPopClick = (event: Event): void => {
        const target = event.target as HTMLElement;
        if (target.closest("[data-close]")) {
            this.closeDeclare();
            return;
        }
        const option = target.closest<HTMLElement>("[data-pick]");
        if (option && this.declarePop) {
            this.declarePick = Number(option.dataset.pick);
            this.fillDeclare();
            this.positionDeclare();
            this.declarePop.querySelector<HTMLElement>("[data-action='declare']")?.focus({ preventScroll: true });
        }
    };

    private readonly onDocPointerDown = (event: PointerEvent): void => {
        const target = event.target as HTMLElement;
        if (this.declarePop && !this.declarePop.contains(target) && !target.closest("[data-action='declare-open']")) {
            this.closeDeclare();
        }
    };

    private readonly onWindowResize = (): void => this.positionDeclare();
    private readonly onBodyScroll = (): void => this.positionDeclare();

    private attachScroll(): void {
        const body = this.el.querySelector<HTMLElement>(".diplo-body");
        if (body === this.scrollBody) return;
        this.scrollBody?.removeEventListener("scroll", this.onBodyScroll);
        this.scrollBody = body;
        body?.addEventListener("scroll", this.onBodyScroll);
    }

    private fillDeclare(): void {
        if (!this.declarePop || this.declareNation === null) return;
        const state = this.engine.state;
        const text = diplomacyTexts();
        const nation = state.nations[this.declareNation];
        const actions = readyActions(state, this.declareNation);
        if (this.declarePick !== null && !actions.some((action) => action.id === this.declarePick)) this.declarePick = null;
        const options = actions.map((action) => {
            const picked = this.declarePick === action.id;
            const scope = action.kind === "annex" ? text.goalAnnex : text.goalConquest(stateName(state, action.stateId, text));
            const valid = text.declareValid(action.expiresDay - state.day);
            return html`<button class="declare-option${picked ? " picked" : ""}" data-pick="${action.id}" aria-pressed="${picked}">
                <b>${scope}</b><span>${valid}</span>
            </button>`;
        }).join("");
        const title = text.declareTitle(nation?.name ?? "?");
        const closeLabel = text.declareClose;
        const confirmAttrs = this.declarePick === null ? " disabled" : `data-diplomatic-id="${this.declarePick}"`;
        const parts = trustedParts({ options, confirmAttrs });
        setGameHtml(this.declarePop, html`
            <div class="declare-head"><span>${title}</span><button class="declare-x" data-close aria-label="${closeLabel}">×</button></div>
            <p class="declare-hint">${text.declareHint}</p>
            <div class="declare-options">${parts.options}</div>
            <button class="btn btn-primary declare-confirm" data-action="declare" data-nation="${this.declareNation}" ${parts.confirmAttrs}>${text.declareConfirm}</button>`);
    }

    private positionDeclare(): void {
        if (!this.declarePop || this.declareNation === null) return;
        const anchor = this.el.querySelector<HTMLElement>(`[data-action="declare-open"][data-nation="${this.declareNation}"]`);
        if (!anchor) return;
        const rect = anchor.getBoundingClientRect();
        const width = this.declarePop.offsetWidth;
        const height = this.declarePop.offsetHeight;
        let left = rect.right + 8;
        if (left + width > window.innerWidth - 8) left = rect.left - width - 8;
        if (left < 8) left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
        const top = Math.min(Math.max(8, rect.top), Math.max(8, window.innerHeight - height - 8));
        this.declarePop.style.left = `${Math.round(left)}px`;
        this.declarePop.style.top = `${Math.round(top)}px`;
    }

    private syncDeclare(): void {
        if (!this.declarePop || this.declareNation === null) return;
        const state = this.engine.state;
        if (state.winner !== null || isAtWar(state, 0, this.declareNation) || !readyActions(state, this.declareNation).length) {
            this.closeDeclare();
            return;
        }
        this.fillDeclare();
        this.attachScroll();
        this.positionDeclare();
    }
}
