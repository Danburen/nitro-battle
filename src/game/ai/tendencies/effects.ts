import { t } from "../../../i18n/index.ts";
import type { AITendencyId } from "../types.ts";

/**
 * Player-facing consequences of a national tendency. These five numbers are
 * the single source of truth for both the economy/diplomacy rules and the
 * briefing screen's green/red modifier list. Balanced is the baseline; every
 * other temperament trades one strength against at least one weakness.
 */
export interface TendencyEffects {
    /** Added to daily political power before the stability factor. */
    readonly ppDelta: number;
    /** Multiplier on gross daily funds. */
    readonly fundsMult: number;
    /** Multiplier on the conscription policy's recruitable population share. */
    readonly recruitShareMult: number;
    /** Extra days needed to prepare a conquest or annexation war goal. */
    readonly prepDaysDelta: number;
    /** Extra political points charged for adding or cancelling a state claim. */
    readonly claimCostDelta: number;
}

export const TENDENCY_EFFECTS: Readonly<Record<AITendencyId, TendencyEffects>> = {
    steward: { ppDelta: 1, fundsMult: 1.1, recruitShareMult: 0.8, prepDaysDelta: 2, claimCostDelta: 0 },
    balanced: { ppDelta: 0, fundsMult: 1, recruitShareMult: 1, prepDaysDelta: 0, claimCostDelta: 0 },
    expansionist: { ppDelta: -1, fundsMult: 0.9, recruitShareMult: 1.3, prepDaysDelta: -2, claimCostDelta: 2 },
    trader: { ppDelta: 1, fundsMult: 1.2, recruitShareMult: 0.9, prepDaysDelta: 1, claimCostDelta: -2 },
    cooperative: { ppDelta: 2, fundsMult: 0.9, recruitShareMult: 0.8, prepDaysDelta: 2, claimCostDelta: -2 },
};

/** Hand-built fixtures without a tendency use the neutral baseline. */
export function effectsOf(id: AITendencyId | undefined): TendencyEffects {
    return TENDENCY_EFFECTS[id ?? "balanced"] ?? TENDENCY_EFFECTS.balanced;
}

export type TendencyEffectTone = "pos" | "neg" | "note";

/** One signed, coloured line for the setup screen and its hover detail. */
export interface TendencyEffectLine {
    readonly tone: TendencyEffectTone;
    /** Game-text source with a resource icon token, rendered by `gameHtml`. */
    readonly text: string;
    readonly tip: string;
}

function toneOf(value: number): TendencyEffectTone {
    return value > 0 ? "pos" : value < 0 ? "neg" : "note";
}

function signed(value: number): string {
    return value > 0 ? `+${value}` : `${value}`;
}

function percent(mult: number): string {
    const delta = Math.round((mult - 1) * 100);
    return delta > 0 ? `+${delta}%` : `${delta}%`;
}

type EffectKey = "pp" | "funds" | "recruit" | "prep" | "claim";

/** Five ordered rows: income, finance, recruitment, declaration, claims. */
export function tendencyEffectLines(id: AITendencyId | undefined): TendencyEffectLine[] {
    const effects = effectsOf(id);
    const rows: ReadonlyArray<{ key: EffectKey; term: string; amount: string; tone: TendencyEffectTone }> = [
        { key: "pp", term: "politics", amount: signed(effects.ppDelta), tone: toneOf(effects.ppDelta) },
        { key: "funds", term: "funds", amount: percent(effects.fundsMult), tone: toneOf(effects.fundsMult - 1) },
        { key: "recruit", term: "manpower", amount: percent(effects.recruitShareMult), tone: toneOf(effects.recruitShareMult - 1) },
        // Shorter prep and cheaper claims are advantages, so the forced semantic
        // tone keeps the value green even when its number is negative.
        { key: "prep", term: "turn", amount: signed(effects.prepDaysDelta), tone: toneOf(-effects.prepDaysDelta) },
        { key: "claim", term: "politics", amount: signed(effects.claimCostDelta), tone: toneOf(-effects.claimCostDelta) },
    ];
    return rows.map(({ key, term, amount, tone }) => {
        const semantic = tone === "note" ? "" : `:${tone}`;
        const token = `[[${term}:${amount}${semantic}]]`;
        return {
            tone,
            text: t(`game.effect.${key}`, { token }),
            tip: t(`game.effect.${key}.tip`),
        };
    });
}

/** Only real bonuses and penalties; baseline rows are omitted from displays. */
export function activeTendencyEffectLines(id: AITendencyId | undefined): TendencyEffectLine[] {
    return tendencyEffectLines(id).filter((line) => line.tone !== "note");
}
