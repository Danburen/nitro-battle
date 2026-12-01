/**
 * Turns a modifier trace into one coloured line per real bonus/penalty.
 *
 * Neutral contributions (add 0, multiply ×1) are dropped here, so every source
 * can register its full trace without cluttering the player-facing text. Lines
 * are game-text sources: `GlobalTooltip` renders the tokens once, in one place.
 */

import { isNeutral, toneOf } from "../game/modifiers/index.ts";
import type { Modifier, ModifierTarget, ModifierTraces } from "../game/modifiers/index.ts";
import { t } from "../i18n/index.ts";
import type { MessageKey } from "../i18n/index.ts";
import type { TextKey } from "../common/text/text.ts";

const TARGET_TERM: Readonly<Record<ModifierTarget, TextKey>> = {
    funds: "funds",
    industry: "industry",
    raw: "raw",
    food: "food",
    manpowerCap: "manpower",
    manpower: "manpower",
    politicalPower: "politics",
    populationGrowth: "manpower",
    occupiedIncome: "occupation",
    factoryOutput: "infrastructure",
    resourceYield: "infrastructure",
    claimCost: "politics",
    warPrepDays: "turn",
    stabilityTarget: "stability",
    movementCost: "movement",
    constructionSpeed: "construction",
    supply: "supply",
    combatAttack: "attack",
    combatDefense: "defense",
};

function amountOf(modifier: Modifier): string {
    if (modifier.op === "multiply") {
        const delta = Math.round((modifier.value - 1) * 100);
        return `${delta > 0 ? "+" : ""}${delta}%`;
    }
    const rounded = Math.round(modifier.value * 10) / 10;
    return `${rounded > 0 ? "+" : ""}${rounded}`;
}

/** One localized, token-coloured line; empty when the contribution is neutral. */
export function modifierLine(modifier: Modifier): string {
    if (isNeutral(modifier)) return "";
    const tone = toneOf(modifier);
    const semantic = tone === "neutral" ? "" : `:${tone}`;
    const token = `[[${TARGET_TERM[modifier.target]}:${amountOf(modifier)}${semantic}]]`;
    return t((modifier.localeKey ?? `modifier.${modifier.id}`) as MessageKey, {
        token,
        ...modifier.params,
    });
}

/** Ordered, newline-joined lines for a whole trace. */
export function modifierLines(modifiers: readonly Modifier[]): string {
    return modifiers.map(modifierLine).filter((line) => line.length > 0).join("\n");
}

/** Lines from one or more calculation traces, in the order requested. */
export function traceLines(traces: ModifierTraces, ...targets: ModifierTarget[]): string {
    const all: Modifier[] = [];
    for (const target of targets) {
        for (const modifier of traces[target]?.modifiers ?? []) all.push(modifier);
    }
    return modifierLines(all);
}

/** A labeled block, or an empty string when every contribution is neutral. */
export function modifierBlock(lines: string): string {
    return lines.length > 0 ? t("ui.modifier.block", { lines }) : "";
}
