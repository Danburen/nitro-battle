/**
 * Pending diplomatic requests addressed to the player.
 *
 * Requests live under the top bar as small flag + treaty icons; opening one
 * reuses the shared confirmation dialog. Ignoring an icon leaves the request
 * untouched, so it expires on its own like any other unanswered offer.
 */

import { REQUEST_LABEL } from "../game/requests.ts";
import { TRADE_AGREEMENT_DAYS } from "../game/trade.ts";
import type { DiplomaticRequest } from "../game/types/diplomacy.ts";
import type { GameState } from "../game/types/state.ts";
import { t } from "../i18n/index.ts";
import { escapeGameText, iconMaskStyle } from "./text.ts";
import { html, rawHtml } from "./safeHtml.ts";
import { tooltipAttrs } from "./tooltip.ts";
import { nationFlagHtmlFor } from "./flags.ts";
import { TRADE_KIND_LABEL, cadenceToken, transferList } from "./trade.ts";

/** Only pending offers aimed at the player get an icon; dead ones expire in the turn tick. */
export function pendingPlayerRequests(state: GameState): DiplomaticRequest[] {
    return state.diplomaticRequests.filter((request) =>
        request.to === 0 && request.expiresDay > state.day && state.nations[request.from]?.alive === true);
}

export function findPlayerRequest(state: GameState, requestId: number): DiplomaticRequest | null {
    return pendingPlayerRequests(state).find((request) => request.id === requestId) ?? null;
}

function requestName(state: GameState, request: DiplomaticRequest): string {
    return state.nations[request.from]?.name ?? t("panels.diplomacy.nation.fallback");
}

/** Short hover/dialog headline shared by the icon and the confirmation card. */
export function requestHoverText(state: GameState, request: DiplomaticRequest): string {
    return t("ui.topbar.requests.hover", { nation: requestName(state, request), request: REQUEST_LABEL[request.kind] });
}

function requestDetailSource(state: GameState, request: DiplomaticRequest): string {
    if (request.kind === "alliance") {
        const alliance = state.alliances.find((entry) => entry.id === request.allianceId);
        const leader = alliance
            ? state.nations[alliance.leader]?.name ?? t("panels.diplomacy.alliance.leaderFallback")
            : requestName(state, request);
        return t("panels.diplomacy.request.detail.alliance", { leader, count: alliance?.members.length ?? 0 });
    }
    const kind = TRADE_KIND_LABEL[request.tradeKind ?? "exchange"];
    const lines: string[] = [t("panels.diplomacy.request.detail.trade", { kind })];
    const give = request.tradeGive ?? [];
    const receive = request.tradeReceive ?? [];
    if (request.tradeKind === "aid") {
        lines.push(html`<div class="trade-request-line"><span class="trade-side-label">${t("panels.diplomacy.trade.request.give")}</span>${rawHtml(transferList(receive, "out"))}</div>`);
    } else {
        if (give.length) {
            lines.push(html`<div class="trade-request-line"><span class="trade-side-label">${t("panels.diplomacy.trade.provides")}</span>${rawHtml(transferList(give, "in"))}</div>`);
        }
        if (receive.length) {
            lines.push(html`<div class="trade-request-line"><span class="trade-side-label">${t("panels.diplomacy.trade.weProvide")}</span>${rawHtml(transferList(receive, "out"))}</div>`);
        }
    }
    lines.push(html`<p class="trade-request-note">${t("panels.diplomacy.trade.request.note", {
        cadence: cadenceToken("monthly"), days: request.tradeDays ?? TRADE_AGREEMENT_DAYS,
    })}</p>`);
    return lines.join("");
}

/** Trusted markup whose game tokens are resolved by the shared confirm card. */
export function requestDialogBody(state: GameState, request: DiplomaticRequest): string {
    return requestDetailSource(state, request);
}

/** Compact icon strip rendered immediately below the top bar. */
export function pendingRequestsHtml(state: GameState): string {
    const requests = pendingPlayerRequests(state);
    if (!requests.length) return "";
    const label = t("ui.topbar.requests.label");
    const icons = requests.map((request) => {
        const title = requestHoverText(state, request);
        const body = t("ui.topbar.requests.body");
        return html`<button class="top-request" data-action="request-open" data-request="${request.id}"
            aria-label="${escapeGameText(title)}" ${rawHtml(tooltipAttrs(escapeGameText(title), escapeGameText(body)))}>
            ${rawHtml(nationFlagHtmlFor(state, request.from, 20))}
            <span class="icon-glyph top-request-icon" aria-hidden="true" ${rawHtml(iconMaskStyle("treaty"))}></span>
        </button>`;
    }).join("");
    return html`<div class="top-requests" role="group" aria-label="${label}">${rawHtml(icons)}</div>`;
}
