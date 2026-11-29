/** Log entries, their structured event payloads and battle reports. */

export type LogTone = "info" | "combat" | "capture" | "econ" | "diplo" | "system";

export type BattleOutcome = "ongoing" | "repelled" | "captured";

/** One resolved province battle, attached to the capture log entry. */
export interface BattleReport {
    readonly attacker: number;
    readonly defender: number;
    /** HP lost by each side, garrison included on the defense. */
    readonly attackLoss: number;
    readonly defenseLoss: number;
    /** Destroyed regiments, tracked separately so HP loss is not double-counted. */
    readonly attackRegimentsLost: number;
    readonly defenseRegimentsLost: number;
    /** Organization remaining after the clash. */
    readonly attackerOrg: number;
    readonly defenderOrg: number;
    readonly breach: boolean;
    readonly outcome: BattleOutcome;
}

export type LogEventKind = "capture" | "season" | "war" | "peace" | "annex" | "global" | "claim";

/** Structured payload behind a log line; the feed aggregates these instead of raw text. */
export interface LogEvent {
    readonly kind: LogEventKind;
    readonly nation?: number;
    /** Controller before the capture; lets the report tell whose state was lost. */
    readonly previousOwner?: number;
    readonly site?: number;
    readonly province?: string;
    readonly stateName?: string;
    readonly stateFlipped?: boolean;
    readonly battle?: BattleReport;
    /** True only for a formal declaration, not for a pact partner joining an existing war. */
    readonly declaration?: boolean;
    readonly season?: string;
}

export interface LogEntry {
    readonly day: number;
    readonly text: string;
    readonly tone: LogTone;
    readonly nationId: number;
    /** State-changing events worth surfacing in the live battle feed. */
    readonly major?: boolean;
    readonly event?: LogEvent;
}

export interface GameStats {
    battles: number;
    captures: number;
    recruited: number;
    losses: number;
}
