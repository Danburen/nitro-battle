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
import { escapeGameText, html, iconMaskStyle } from "../common/text/text.ts";
import { tooltipAttrs } from "../common/dom/tooltip.ts";
import { nationFlagHtmlFor } from "./flags.ts";
import { TRADE_KIND_LABEL, cadenceToken, transferList } from "./trade.ts";
import { resolveTexts, trustedParts } from "../common/dom/view.ts";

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
    if (request.kind === "defense-pact") {
        return t("panels.diplomacy.request.detail.defense-pact", { nation: requestName(state, request) });
    }
    const kind = TRADE_KIND_LABEL[request.tradeKind ?? "exchange"];
    const days = request.tradeDays ?? TRADE_AGREEMENT_DAYS;
    const text = resolveTexts({
        trade: ["panels.diplomacy.request.detail.trade", { kind }],
        give: ["panels.diplomacy.trade.request.give"],
        provides: ["panels.diplomacy.trade.provides"],
        weProvide: ["panels.diplomacy.trade.weProvide"],
        note: ["panels.diplomacy.trade.request.note", { cadence: cadenceToken("monthly"), days }],
    });
    const lines: string[] = [text.trade];
    const give = request.tradeGive ?? [];
    const receive = request.tradeReceive ?? [];
    if (request.tradeKind === "aid") {
        const parts = trustedParts({ transfers: transferList(receive, "out") });
        lines.push(html`<div class="trade-request-line"><span class="trade-side-label">${text.give}</span>${parts.transfers}</div>`);
    } else {
        if (give.length) {
            const parts = trustedParts({ transfers: transferList(give, "in") });
            lines.push(html`<div class="trade-request-line"><span class="trade-side-label">${text.provides}</span>${parts.transfers}</div>`);
        }
        if (receive.length) {
            const parts = trustedParts({ transfers: transferList(receive, "out") });
            lines.push(html`<div class="trade-request-line"><span class="trade-side-label">${text.weProvide}</span>${parts.transfers}</div>`);
        }
    }
    lines.push(html`<p class="trade-request-note">${text.note}</p>`);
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
    const text = resolveTexts({
        label: ["ui.topbar.requests.label"],
        body: ["ui.topbar.requests.body"],
    });
    const icons = requests.map((request) => {
        const title = escapeGameText(requestHoverText(state, request));
        const parts = trustedParts({
            tip: tooltipAttrs(title, escapeGameText(text.body)),
            flag: nationFlagHtmlFor(state, request.from, 20),
            mask: iconMaskStyle("treaty"),
        });
        return html`<button class="top-request" data-action="request-open" data-request="${request.id}"
            aria-label="${title}" ${parts.tip}>
            ${parts.flag}
            <span class="icon-glyph top-request-icon" aria-hidden="true" ${parts.mask}></span>
        </button>`;
    }).join("");
    const parts = trustedParts({ icons });
    return html`<div class="top-requests" role="group" aria-label="${text.label}">${parts.icons}</div>`;
}
