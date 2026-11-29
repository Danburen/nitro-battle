import type { LogEntry } from "../../game/types/log.ts";
import type { GameState } from "../../game/types/state.ts";

/**
 * Pure report digest. The floating summary only keeps headline events
 * (war / peace / season + state flips involving the player); the expanded
 * view keeps the per-day capture and state-change detail.
 */

const VISIBLE_DAYS = 3;
const GLOBAL_LIMIT = 3;
const HIGHLIGHT_LIMIT = 4;

export interface DayBlock {
    readonly day: number;
    readonly stars: LogEntry[];
    readonly captures: LogEntry[];
    readonly other: LogEntry[];
}

export interface ReportDigest {
    /** Floating summary: headline events only, newest first. */
    readonly highlights: LogEntry[];
    /** Expanded report: last three days of detail. */
    readonly days: DayBlock[];
    /** Pinned global events for the expanded header. */
    readonly globals: LogEntry[];
}

/** Pure digest: headline highlights plus the last three days of structured log events. */
export function buildReportDigest(state: Pick<GameState, "day" | "log">): ReportDigest {
    const earliest = Math.max(1, state.day - VISIBLE_DAYS + 1);
    const days = new Map<number, DayBlock>();

    const dayBlock = (day: number): DayBlock => {
        let block = days.get(day);
        if (!block) {
            block = { day, stars: [], captures: [], other: [] };
            days.set(day, block);
        }
        return block;
    };

    for (const entry of state.log) {
        if (entry.day < earliest || entry.day > state.day) continue;
        if (entry.event) {
            if (entry.event.kind === "capture") {
                if (entry.event.stateFlipped) dayBlock(entry.day).stars.push(entry);
                else dayBlock(entry.day).captures.push(entry);
            }
            continue;
        }
        if (entry.major) dayBlock(entry.day).other.push(entry);
    }

    return {
        highlights: highlightEntries(state),
        days: [...days.values()]
            .filter((block) => block.stars.length || block.captures.length || block.other.length)
            .sort((a, b) => b.day - a.day),
        globals: globalEntries(state),
    };
}

/** Headline stream: declarations, peace, seasons, and state flips touching the player. */
export function highlightEntries(state: Pick<GameState, "day" | "log">): LogEntry[] {
    const earliest = Math.max(1, state.day - VISIBLE_DAYS + 1);
    const seen = new Set<string>();
    const entries: LogEntry[] = [];
    for (let i = state.log.length - 1; i >= 0 && entries.length < HIGHLIGHT_LIMIT; i--) {
        const entry = state.log[i];
        if (entry.day < earliest) continue;
        const event = entry.event;
        const kind = event?.kind;
        const headline = kind === "war" ? event?.declaration === true
            : kind === "claim" ? entry.nationId === 0
                : kind === "peace" || kind === "season"
                    || (kind === "capture" && Boolean(event?.stateFlipped) && (event?.nation === 0 || event?.previousOwner === 0));
        if (!headline || seen.has(entry.text)) continue;
        seen.add(entry.text);
        entries.push(entry);
    }
    return entries;
}

export function globalEntries(state: Pick<GameState, "day" | "log">): LogEntry[] {
    const earliest = Math.max(1, state.day - VISIBLE_DAYS + 1);
    const seen = new Set<string>();
    const entries: LogEntry[] = [];
    for (let i = state.log.length - 1; i >= 0 && entries.length < GLOBAL_LIMIT; i--) {
        const entry = state.log[i];
        if (entry.day < earliest) continue;
        const kind = entry.event?.kind;
        if (kind === "war" && entry.event?.declaration !== true) continue;
        if (kind !== "war" && kind !== "peace" && kind !== "annex" && kind !== "global" && kind !== "season") continue;
        if (seen.has(entry.text)) continue;
        seen.add(entry.text);
        entries.push(entry);
    }
    return entries;
}
