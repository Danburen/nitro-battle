/** National tendency: one registered source for rules and briefing copy alike. */

import { effectsOf } from "../../ai/tendencies.ts";
import { registerModifierFactory } from "../registry.ts";
import type { ModifierTone } from "../types.ts";

const cheaperIsBetter = (value: number): ModifierTone => value > 0 ? "neg" : value < 0 ? "pos" : "neutral";

registerModifierFactory({
    id: "tendency",
    targets: ["funds", "manpowerCap", "politicalPower", "warPrepDays", "claimCost"],
    build(ctx) {
        const effects = effectsOf(ctx.state.nations[ctx.nationId]?.tendency);
        return [
            {
                id: "tendency.pp", target: "politicalPower", op: "add", value: effects.ppDelta,
                source: "tendency", localeKey: "game.effect.pp",
            },
            {
                id: "tendency.funds", target: "funds", op: "multiply", value: effects.fundsMult,
                source: "tendency", localeKey: "game.effect.funds",
            },
            {
                id: "tendency.recruit", target: "manpowerCap", op: "multiply", value: effects.recruitShareMult,
                source: "tendency", localeKey: "game.effect.recruit",
            },
            {
                id: "tendency.prep", target: "warPrepDays", op: "add", value: effects.prepDaysDelta,
                source: "tendency", localeKey: "game.effect.prep", tone: cheaperIsBetter(effects.prepDaysDelta),
            },
            {
                id: "tendency.claim", target: "claimCost", op: "add", value: effects.claimCostDelta,
                source: "tendency", localeKey: "game.effect.claim", tone: cheaperIsBetter(effects.claimCostDelta),
            },
        ];
    },
});
