/** Score victory: a fixed deadline decides the campaign by a single shared score. */
import { t } from "../i18n/index.ts";
import type { GameCore } from "./core.ts";
import type { GameState } from "./types/state.ts";
import { INFRASTRUCTURE_MAX } from "./types/building.ts";

/** The last day of the campaign; on this day the highest score wins. */
export const VICTORY_DAY_LIMIT = 800;

export interface VictoryScore {
    readonly nationId: number;
    readonly score: number;
    readonly provinces: number;
    readonly factories: number;
    readonly regiments: number;
    /** Average infrastructure over controlled states, 0–100. */
    readonly coverage: number;
}

/**
 * Score mirrors the four statistics columns: one point per province, three per
 * factory, two per regiment and one per 5% of infrastructure coverage.
 */
export function scoreOf(state: GameState, nationId: number): VictoryScore {
    let provinces = 0;
    for (const province of state.provinces) {
        if (province.owner === nationId) provinces++;
    }

    let factories = 0;
    let infrastructure = 0;
    let controlledStates = 0;
    for (const region of state.states) {
        if (state.provinces[region.center]?.owner !== nationId) continue;
        controlledStates++;
        factories += region.factories;
        infrastructure += region.infrastructure;
    }

    let regiments = 0;
    for (const army of state.armies.values()) {
        if (army.nation === nationId && army.boundState === undefined) regiments += army.regiments.length;
    }

    const coverage = controlledStates > 0
        ? Math.round(infrastructure / controlledStates / INFRASTRUCTURE_MAX * 100)
        : 0;
    const score = provinces + factories * 3 + regiments * 2 + Math.round(coverage / 5);
    return { nationId, score, provinces, factories, regiments, coverage };
}

export interface VictoryStanding {
    readonly nationId: number;
    readonly score: VictoryScore;
}

/** Living nations ordered by score; equal scores favour the player, then lower ids. */
export function victoryStandings(state: GameState): VictoryStanding[] {
    return state.nations
        .filter((nation) => nation.alive)
        .map((nation) => ({ nationId: nation.id, score: scoreOf(state, nation.id) }))
        .sort((a, b) => b.score.score - a.score.score || a.nationId - b.nationId);
}

/** Turns left before the deadline; zero once the deadline is reached. */
export function daysUntilVictory(state: GameState): number {
    return Math.max(0, VICTORY_DAY_LIMIT - state.day);
}

function settleScoreVictory(core: GameCore, leader: VictoryStanding): void {
    const state = core.state;
    const params = {
        day: state.day,
        nation: core.nationChip(leader.nationId),
        score: leader.score.score,
    };
    if (leader.nationId === 0) {
        state.winner = 0;
        core.log(t("game.conquest.scoreVictory", params), "system", 0, true, { kind: "global", nation: 0 });
    } else {
        state.winner = -1;
        core.log(t("game.conquest.scoreDefeat", params), "system", 0, true, { kind: "global", nation: leader.nationId });
    }
    core.emit({ type: "gameover", winner: state.winner });
}

/** Settle the campaign at the deadline by score. Assumes no earlier victory fired. */
export function resolveScoreVictory(core: GameCore): void {
    const leader = victoryStandings(core.state)[0];
    if (leader) settleScoreVictory(core, leader);
}
