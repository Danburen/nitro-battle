/** War goals, diplomatic actions, defense pacts, requests and AI willingness decisions. */

import type { TradeKind, TradeTransfer } from "./trade.ts";

export type WarGoalKind = "conquest" | "annex";
export type DiplomaticActionKind = WarGoalKind;

export interface StateClaim {
    nation: number;
    stateId: number;
}

export interface DiplomaticAction {
    id: number;
    nation: number;
    target: number;
    kind: DiplomaticActionKind;
    stateId: number | null;
    startedDay: number;
    readyDay: number;
    expiresDay: number;
    upkeepSpent?: number;
}

export interface War {
    aggressor: number;
    defender: number;
    goal: WarGoalKind;
    /** Conquest goal: the whole state changes owner. Annex has no single state. */
    stateId: number | null;
    startedDay: number;
}

/** Bilateral defensive pact: if one side is attacked, the other joins the defender. */
export interface DefensePact {
    readonly id: number;
    readonly a: number;
    readonly b: number;
    readonly signedDay: number;
}

export type DiplomaticRequestKind = "defense-pact" | "trade";

/** A pending offer addressed to the player; AI-to-AI offers resolve immediately. */
export interface DiplomaticRequest {
    readonly id: number;
    readonly kind: DiplomaticRequestKind;
    readonly from: number;
    readonly to: number;
    readonly pactId?: number;
    /** Trade proposal attached to a `trade` request, oriented from proposer (`from`) to receiver (`to`). */
    readonly tradeKind?: TradeKind;
    readonly tradeGive?: readonly TradeTransfer[];
    readonly tradeReceive?: readonly TradeTransfer[];
    readonly tradeDays?: number;
    /** Set on player proposals: the target answers on this day, never on confirm. */
    readonly resolveDay?: number;
    readonly createdDay: number;
    readonly expiresDay: number;
}
