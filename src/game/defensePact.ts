import { t } from "../i18n/index.ts";
import { tendencyProfileOf } from "./ai/tendencies.ts";
import { hasDefensePact } from "./access.ts";
import type { GameCore } from "./core.ts";
import { isAtWar, nationPower, setWar } from "./diplomacy.ts";
import { minus, plus } from "./decision.ts";
import { createDiplomaticRequest, queuePlayerProposal, requestCooldownDays } from "./requests.ts";
import type { DecisionFactor, DiplomaticDecision } from "./types/decision.ts";
import type { DefensePact } from "./types/diplomacy.ts";
import type { GameState } from "./types/state.ts";

/**
 * A bilateral, purely defensive commitment: it never joins an offensive war.
 * The proposer pays a one-off political-power investment when it is signed.
 */
export const DEFENSE_PACT_COST = 20;
export const DEFENSE_PACT_COOLDOWN = 5;
export const DEFENSE_PACT_MIN_DAY = 5;

function living(state: GameState, nation: number): boolean {
    return Number.isInteger(nation) && nation >= 0 && state.nations[nation]?.alive === true;
}

function commonEnemy(state: GameState, a: number, b: number): number | null {
    if (a === b) return null;
    for (const nation of state.nations) {
        if (!nation.alive || nation.id === a || nation.id === b) continue;
        if (isAtWar(state, a, nation.id) && isAtWar(state, b, nation.id)) return nation.id;
    }
    return null;
}

export function defensePactCooldownDays(state: GameState, a: number, b: number): number {
    return Math.max(0, (state.defensePactCooldown[a]?.[b] ?? -1) - state.day);
}

function setPairCooldown(state: GameState, a: number, b: number, day: number): void {
    if (state.defensePactCooldown[a]?.[b] !== undefined) state.defensePactCooldown[a][b] = day;
    if (state.defensePactCooldown[b]?.[a] !== undefined) state.defensePactCooldown[b][a] = day;
}

/** Pact partners may not fight each other; the pact itself does not grant passage. */
export function canProposeDefensePact(state: GameState, from: number, to: number): boolean {
    if (state.winner !== null || state.day < DEFENSE_PACT_MIN_DAY) return false;
    if (!living(state, from) || !living(state, to) || from === to) return false;
    if (isAtWar(state, from, to) || hasDefensePact(state, from, to)) return false;
    if (defensePactCooldownDays(state, from, to) > 0) return false;
    if (state.nations[from].politicalPower < DEFENSE_PACT_COST) return false;
    const profile = tendencyProfileOf(state.nations[from].tendency);
    return profile.alliance >= 2;
}

/** Target willingness; eligibility lives in `canProposeDefensePact`. */
export function decideDefensePact(state: GameState, from: number, to: number): DiplomaticDecision {
    const enemy = commonEnemy(state, from, to);
    if (enemy !== null) {
        return {
            accepts: true,
            factors: [plus(t("game.defensePact.decision.commonEnemy", { nation: state.nations[enemy].name }))],
            verdict: "sure",
        };
    }
    const profile = tendencyProfileOf(state.nations[to].tendency);
    const willing = profile.alliance >= 3;
    const powerOk = profile.alliance >= 4 && nationPower(state, from) >= nationPower(state, to) * 0.7;
    const factors: DecisionFactor[] = [minus(t("game.defensePact.decision.noCommonEnemy"))];
    factors.push(willing
        ? plus(t("game.defensePact.decision.willing"))
        : minus(t("game.defensePact.decision.unwilling")));
    if (profile.alliance >= 4) {
        factors.push(powerOk
            ? plus(t("game.defensePact.decision.powerMet"))
            : minus(t("game.defensePact.decision.powerUnmet")));
    }
    const accepts = willing || powerOk;
    return { accepts, factors, verdict: accepts ? "likely" : "refuse" };
}

function signDefensePact(core: GameCore, from: number, to: number): DefensePact {
    const state = core.state;
    state.nations[from].politicalPower = Math.max(0, state.nations[from].politicalPower - DEFENSE_PACT_COST);
    const pact: DefensePact = {
        id: state.nextDefensePactId++, a: from, b: to, signedDay: state.day,
    };
    state.defensePacts.push(pact);
    core.log(t("game.defensePact.signed", {
        a: core.nationChip(from), b: core.nationChip(to),
    }), "diplo", from, true, { kind: "global", nation: from });
    core.emit({ type: "state" });
    return pact;
}

/**
 * One diplomatic action for the whole pact. AI-to-AI offers resolve now; the
 * player receives a request when involved. No membership, no military access,
 * and no offensive war obligations are created.
 */
export function proposeDefensePact(core: GameCore, from: number, to: number): boolean {
    const state = core.state;
    if (!canProposeDefensePact(state, from, to)) return false;
    if (from === 0 || to === 0) {
        if (from === 0 && requestCooldownDays(state, "defense-pact", to) > 0) return false;
        const request = from === 0
            ? queuePlayerProposal(state, "defense-pact", 0, to)
            : createDiplomaticRequest(state, "defense-pact", from, 0);
        if (!request) return false;
        core.log(from === 0
            ? t("game.defensePact.playerRequested", { target: core.nationChip(to) })
            : t("game.defensePact.requested", { from: core.nationChip(from), to: core.nationChip(0) }),
        "diplo", from === 0 ? 0 : from);
        core.emit({ type: "state" });
        return true;
    }
    if (decideDefensePact(state, from, to).accepts) {
        signDefensePact(core, from, to);
        return true;
    }
    setPairCooldown(state, from, to, state.day + DEFENSE_PACT_COOLDOWN);
    core.log(t("game.defensePact.rejected", {
        from: core.nationChip(from), to: core.nationChip(to),
    }), "diplo", to);
    core.emit({ type: "state" });
    return false;
}

/** Accepting a pending request creates the same bilateral pact directly. */
export function acceptDefensePactRequest(core: GameCore, from: number, to: number): boolean {
    const state = core.state;
    if (!living(state, from) || !living(state, to) || isAtWar(state, from, to) || hasDefensePact(state, from, to)) {
        return false;
    }
    if (state.nations[from].politicalPower < DEFENSE_PACT_COST) return false;
    signDefensePact(core, from, to);
    return true;
}

export function breakDefensePact(core: GameCore, a: number, b: number): boolean {
    const state = core.state;
    const index = state.defensePacts.findIndex((pact) =>
        (pact.a === a && pact.b === b) || (pact.a === b && pact.b === a));
    if (index < 0) return false;
    state.defensePacts.splice(index, 1);
    setPairCooldown(state, a, b, state.day + DEFENSE_PACT_COOLDOWN);
    core.log(t("game.defensePact.broken", {
        a: core.nationChip(a), b: core.nationChip(b),
    }), "diplo", a);
    core.emit({ type: "state" });
    return true;
}

/** Drop pacts with dead nations. */
export function tickDefensePacts(core: GameCore): void {
    const state = core.state;
    let removed = 0;
    for (let i = state.defensePacts.length - 1; i >= 0; i--) {
        const pact = state.defensePacts[i];
        if (!living(state, pact.a) || !living(state, pact.b)) {
            state.defensePacts.splice(i, 1);
            removed++;
        }
    }
    if (removed > 0) core.emit({ type: "state" });
}

/**
 * If a pact member is attacked, its partner joins the defender. An attack by a
 * pact member on a third party never pulls the other member into that war.
 */
export function applyDefensePactWar(core: GameCore, aggressor: number, defender: number, quiet = false): number[] {
    const state = core.state;
    const joined: number[] = [];
    for (const pact of [...state.defensePacts]) {
        const partner = pact.a === defender ? pact.b : pact.b === defender ? pact.a : null;
        if (partner === null || partner === aggressor || partner === defender) continue;
        if (!living(state, partner) || isAtWar(state, partner, aggressor)) continue;
        setWar(state, partner, aggressor, true);
        joined.push(partner);
        if (!quiet) {
            core.log(t("game.defensePact.joinedWar", {
                nation: core.nationChip(partner), enemy: core.nationChip(aggressor),
            }), "diplo", partner, true, { kind: "war", nation: partner });
            core.emit({ type: "war", aggressor: partner, defender: aggressor });
        }
    }
    return joined;
}

/** AI proposes at most one pact on its turn; shared enemies come first. */
export function runAIDefensePacts(core: GameCore, nationId: number): void {
    const state = core.state;
    if (state.winner !== null || !living(state, nationId)) return;
    if (state.day % 3 !== nationId % 3) return;
    if (state.defensePacts.some((pact) => pact.a === nationId || pact.b === nationId)) return;
    if (tendencyProfileOf(state.nations[nationId].tendency).alliance < 3) return;
    const candidates = state.nations
        .filter((nation) => nation.id !== nationId && canProposeDefensePact(state, nationId, nation.id))
        .sort((a, b) => {
            const ac = commonEnemy(state, nationId, a.id) !== null ? 0 : 1;
            const bc = commonEnemy(state, nationId, b.id) !== null ? 0 : 1;
            return ac - bc || nationPower(state, b.id) - nationPower(state, a.id) || a.id - b.id;
        });
    if (candidates.length === 0) return;
    const preferred = candidates.find((nation) => decideDefensePact(state, nationId, nation.id).accepts);
    proposeDefensePact(core, nationId, (preferred ?? candidates[0]).id);
}
