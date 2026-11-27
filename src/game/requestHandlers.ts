/** Shared accept/decline/expire handling for pending diplomatic requests. */

import { t } from "../i18n/index.ts";
import { ALLIANCE_INVITE_COOLDOWN, joinAlliance } from "./alliance.ts";
import type { GameCore } from "./core.ts";
import { acceptTradeRequest } from "./trade.ts";
import type { DiplomaticRequest, DiplomaticRequestKind } from "./types/diplomacy.ts";
import type { GameState } from "./types/state.ts";

interface RequestHandler {
    /** Consume an accepted request; false means the deal is no longer possible. */
    readonly accept: (core: GameCore, request: DiplomaticRequest) => boolean;
    readonly decline: (core: GameCore, request: DiplomaticRequest) => void;
    /** Cooldown applied when the offer expires unanswered. */
    readonly expire?: (state: GameState, request: DiplomaticRequest) => void;
}

function living(state: GameState, nation: number): boolean {
    return Number.isInteger(nation) && nation >= 0 && state.nations[nation]?.alive === true;
}

function setPairCooldown(matrix: number[][], a: number, b: number, day: number): void {
    if (matrix[a]?.[b] !== undefined) matrix[a][b] = day;
    if (matrix[b]?.[a] !== undefined) matrix[b][a] = day;
}

/** Shared refusal: pair cooldown, one log line, one state refresh. */
function refuse(
    core: GameCore, request: DiplomaticRequest, matrix: number[][], days: number, offer: string,
): void {
    const state = core.state;
    setPairCooldown(matrix, request.from, request.to, state.day + days);
    core.log(t("game.requests.refused", { to: core.nationChip(request.to), from: core.nationChip(request.from), offer }), "diplo", request.to);
    core.emit({ type: "state" });
}

/** One row per request kind; adding a kind is one entry, not another branch. */
const REQUEST_HANDLERS: Record<DiplomaticRequestKind, RequestHandler> = {
    alliance: {
        accept: (core, request) => {
            const alliance = core.state.alliances.find((entry) => entry.id === request.allianceId);
            return alliance !== undefined && joinAlliance(core, alliance, request.to);
        },
        decline: (core, request) => refuse(
            core, request, core.state.allianceCooldown, ALLIANCE_INVITE_COOLDOWN, t("game.requests.alliance"),
        ),
        expire: (state, request) => setPairCooldown(
            state.allianceCooldown, request.from, request.to, state.day + ALLIANCE_INVITE_COOLDOWN,
        ),
    },
    trade: {
        accept: (core, request) => acceptTradeRequest(core, request),
        decline: (core, request) => {
            core.log(t("game.requests.refused", {
                to: core.nationChip(request.to), from: core.nationChip(request.from), offer: t("game.requests.trade"),
            }), "diplo", request.to);
            core.emit({ type: "state" });
        },
    },
};

/** Apply the accept half of a request; shared by player replies and queued proposals. */
export function acceptDiplomaticRequest(core: GameCore, request: DiplomaticRequest): boolean {
    return REQUEST_HANDLERS[request.kind]?.accept(core, request) ?? false;
}

/** Clear or answer offers; called once per day and after player responses. */
export function expireDiplomaticRequests(core: GameCore): void {
    const state = core.state;
    for (let i = state.diplomaticRequests.length - 1; i >= 0; i--) {
        const request = state.diplomaticRequests[i];
        const stale = state.day >= request.expiresDay || !living(state, request.from) ||
            !living(state, request.to);
        if (!stale) continue;
        state.diplomaticRequests.splice(i, 1);
        REQUEST_HANDLERS[request.kind]?.expire?.(state, request);
    }
}

/**
 * Resolve a pending request addressed to the player. Returns false when the id
 * is unknown/already resolved, or when an acceptance can no longer be applied.
 */
export function respondDiplomaticRequest(core: GameCore, requestId: number, accept: boolean): boolean {
    const state = core.state;
    const index = state.diplomaticRequests.findIndex((request) => request.id === requestId && request.to === 0);
    if (index < 0) return false;
    const [request] = state.diplomaticRequests.splice(index, 1);
    const handler = REQUEST_HANDLERS[request.kind];
    if (!handler) return true;
    if (!accept) {
        handler.decline(core, request);
        return true;
    }
    if (handler.accept(core, request)) return true;
    handler.decline(core, request);
    return false;
}
