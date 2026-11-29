import { t } from "../../../i18n/index.ts";
import type { AITendencyProfile } from "../types.ts";

/** Trait tone: an edge (green `+`), a shortcoming (red `-`) or a neutral trait (white `~`). */
export type AITraitTone = "pos" | "neg" | "note";

/** One player-facing trait line; the tone decides sign and colour. */
export interface AITrait {
    readonly text: string;
    readonly tone: AITraitTone;
}

type TraitPhrase = { readonly text: string; readonly tone: AITraitTone };

/** Strongest axes, in player-facing words: no numbers, thresholds or unimplemented mechanics. */
const TRAIT_PHRASES: ReadonlyArray<{
    readonly axis: "aggression" | "defense" | "expansion" | "alliance" | "warTolerance";
    readonly high: TraitPhrase;
    readonly low: TraitPhrase;
}> = [
    {
        axis: "aggression",
        high: { get text() { return t("game.trait.aggression.high"); }, tone: "pos" },
        low: { get text() { return t("game.trait.aggression.low"); }, tone: "note" },
    },
    {
        axis: "defense",
        high: { get text() { return t("game.trait.defense.high"); }, tone: "pos" },
        low: { get text() { return t("game.trait.defense.low"); }, tone: "neg" },
    },
    {
        axis: "expansion",
        high: { get text() { return t("game.trait.expansion.high"); }, tone: "pos" },
        low: { get text() { return t("game.trait.expansion.low"); }, tone: "note" },
    },
    {
        axis: "alliance",
        high: { get text() { return t("game.trait.alliance.high"); }, tone: "pos" },
        low: { get text() { return t("game.trait.alliance.low"); }, tone: "note" },
    },
    {
        axis: "warTolerance",
        high: { get text() { return t("game.trait.warTolerance.high"); }, tone: "pos" },
        low: { get text() { return t("game.trait.warTolerance.low"); }, tone: "neg" },
    },
];

/** Edges read first, then neutral characteristics, then shortcomings. */
const TONE_ORDER: Readonly<Record<AITraitTone, number>> = { pos: 2, note: 1, neg: 0 };

/** Up to three short traits describing what this nation leans toward. */
export function tendencyTraits(profile: AITendencyProfile): AITrait[] {
    return TRAIT_PHRASES
        .map((entry, order) => {
            const value = profile[entry.axis];
            return { order, weight: Math.abs(value - 3), ...(value >= 3 ? entry.high : entry.low) };
        })
        .filter((entry) => entry.weight > 0)
        .sort((a, b) => b.weight - a.weight || TONE_ORDER[b.tone] - TONE_ORDER[a.tone] || a.order - b.order)
        .slice(0, 3)
        .map(({ text, tone }) => ({ text, tone }));
}

const ESCAPED_TOKEN_CHAR = /\[/g;

/**
 * Player-facing tooltip: the temperament in one sentence, a blank line, then
 * the strongest traits as signed game-text lines (`[[pos:…]]` / `[[neg:…]]` /
 * `[[note:…]]`), which the UI renders green, red or white.
 */
export function tendencyHelpBody(profile: AITendencyProfile): string {
    const traits = tendencyTraits(profile)
        .map((trait) => `[[${trait.tone}:${trait.text.replace(ESCAPED_TOKEN_CHAR, "\\$&")}]]`);
    return traits.length ? `${profile.blurb}\n\n${traits.join("\n")}` : profile.blurb;
}
