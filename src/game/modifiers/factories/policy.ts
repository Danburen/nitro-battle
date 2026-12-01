/** Policy options are the first registered modifier factory. */

import { conscriptionProfile, policyModifiers } from "../../policy.ts";
import { registerModifierFactory } from "../registry.ts";

registerModifierFactory({
    id: "policy",
    targets: [
        "funds", "industry", "manpower", "manpowerCap", "populationGrowth",
        "politicalPower", "occupiedIncome", "stabilityTarget",
    ],
    build(ctx) {
        const nation = ctx.state.nations[ctx.nationId];
        if (!nation) return [];
        const mods = policyModifiers(nation, ctx.state.day);
        const conscription = conscriptionProfile(nation, ctx.state.day);
        return [
            { id: "policy.funds", target: "funds", op: "multiply", value: mods.fundsMult, source: "policy" },
            { id: "policy.industry", target: "industry", op: "multiply", value: mods.industryMult, source: "policy" },
            { id: "policy.manpower", target: "manpower", op: "multiply", value: mods.manpowerMult, source: "policy" },
            { id: "conscription.share", target: "manpowerCap", op: "multiply", value: conscription.share, source: "policy" },
            { id: "policy.growth", target: "populationGrowth", op: "multiply", value: mods.growthMult, source: "policy" },
            { id: "policy.pp", target: "politicalPower", op: "add", value: mods.ppModifier, source: "policy" },
            {
                id: "policy.occupiedIncome", target: "occupiedIncome", op: "multiply",
                value: mods.occupiedIncomeMult, source: "policy",
            },
            {
                id: "policy.stability", target: "stabilityTarget", op: "add",
                value: conscription.stabilityTarget, source: "policy", localeKey: "modifier.stability.conscription",
            },
        ];
    },
});
