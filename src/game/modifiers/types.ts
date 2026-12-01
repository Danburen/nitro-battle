/**
 * Shared modifier vocabulary for every gameplay domain.
 *
 * A modifier is one signed contribution to one stat. Factories describe the
 * contribution; `applyModifiers` folds them into a final value and returns the
 * ordered trace that the UI uses to render bonus/penalty lines. Keeping the
 * trace next to the calculation is what stops display text and game rules from
 * drifting apart.
 */

import type { StabilityInputs } from "../stability.ts";
import type { GameState } from "../types/state.ts";

export type ModifierTarget =
    | "funds"
    | "industry"
    | "raw"
    | "food"
    | "manpowerCap"
    | "manpower"
    | "politicalPower"
    | "populationGrowth"
    | "occupiedIncome"
    | "factoryOutput"
    | "resourceYield"
    | "claimCost"
    | "warPrepDays"
    | "stabilityTarget"
    | "movementCost"
    | "constructionSpeed"
    | "supply"
    | "combatAttack"
    | "combatDefense";

export type ModifierOp = "add" | "multiply";

export type ModifierSource =
    | "policy"
    | "tendency"
    | "stability"
    | "infrastructure"
    | "occupation"
    | "shortage"
    | "surplus"
    | "weather"
    | "terrain"
    | "supply"
    | "organization"
    | "fort"
    | "building";

/** Semantic direction, independent of the raw sign (a cost cut is a bonus). */
export type ModifierTone = "pos" | "neg" | "neutral";

export interface ModifierContext {
    readonly state: GameState;
    readonly nationId: number;
    readonly provinceSite?: number;
    readonly stateId?: number;
    /** Precomputed stability inputs; lets target-component lines reuse the trace. */
    readonly stabilityInputs?: StabilityInputs;
    readonly rawShortage?: boolean;
    readonly foodShortage?: boolean;
    readonly foodSurplus?: boolean;
    /** Population-growth food margin, already clamped by the caller. */
    readonly foodFactor?: number;
}

export interface Modifier {
    /** Stable id; also the key for the locale line `modifier.<id>`. */
    readonly id: string;
    readonly target: ModifierTarget;
    readonly op: ModifierOp;
    readonly value: number;
    readonly source: ModifierSource;
    /** Override the automatic sign-based tone (e.g. cheaper claims are good). */
    readonly tone?: ModifierTone;
    /** Reuse an existing locale line instead of `modifier.<id>`. */
    readonly localeKey?: string;
    /** Extra values interpolated into the locale line. */
    readonly params?: Readonly<Record<string, number | string>>;
}

export interface ModifierFactory {
    readonly id: string;
    readonly targets: readonly ModifierTarget[];
    readonly build: (ctx: ModifierContext) => readonly Modifier[];
}

export interface ModifierResult {
    readonly base: number;
    readonly modifiers: readonly Modifier[];
    /** Base plus all additive contributions, then all multiplicative ones. */
    readonly value: number;
}

/** One trace per stat a calculation exposed; the UI renders from the same data. */
export type ModifierTraces = Partial<Record<ModifierTarget, ModifierResult>>;

/** Neutral contributions are kept in the trace but hidden by the UI. */
export function isNeutral(modifier: Modifier): boolean {
    return modifier.op === "add"
        ? Math.abs(modifier.value) < 1e-9
        : Math.abs(modifier.value - 1) < 1e-9;
}

/** Default tone from the modifier's direction; callers may override it. */
export function toneOf(modifier: Modifier): ModifierTone {
    if (modifier.tone) return modifier.tone;
    const delta = modifier.op === "add" ? modifier.value : modifier.value - 1;
    return delta > 0 ? "pos" : delta < 0 ? "neg" : "neutral";
}
