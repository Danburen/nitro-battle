/** Stability: production/politics/manpower multipliers plus target components. */

import {
    stabilityManpower, stabilityPolitics, stabilityProduction,
} from "../../stability.ts";
import {
    STABILITY_ADMIN_BONUS, STABILITY_ADMIN_CAP, STABILITY_FOOD_SHORTAGE, STABILITY_FOOD_SURPLUS,
    STABILITY_OCCUPIED_CAP, STABILITY_OCCUPIED_PENALTY, STABILITY_WAR_PENALTY,
} from "../../types/economy.ts";
import { registerModifierFactory } from "../registry.ts";
import type { Modifier } from "../types.ts";

registerModifierFactory({
    id: "stability",
    targets: [
        "funds", "industry", "raw", "food", "politicalPower", "manpower", "stabilityTarget",
    ],
    build(ctx) {
        const nation = ctx.state.nations[ctx.nationId];
        const production = stabilityProduction(nation);
        const modifiers: Modifier[] = [
            { id: "stability.production", target: "funds", op: "multiply", value: production, source: "stability" },
            { id: "stability.production", target: "industry", op: "multiply", value: production, source: "stability" },
            { id: "stability.production", target: "raw", op: "multiply", value: production, source: "stability" },
            { id: "stability.production", target: "food", op: "multiply", value: production, source: "stability" },
            {
                id: "stability.politics", target: "politicalPower", op: "multiply",
                value: stabilityPolitics(nation), source: "stability",
            },
            {
                id: "stability.manpower", target: "manpower", op: "multiply",
                value: stabilityManpower(nation), source: "stability",
            },
        ];
        const inputs = ctx.stabilityInputs;
        if (!inputs) return modifiers;
        const admin = Math.min(STABILITY_ADMIN_CAP, STABILITY_ADMIN_BONUS * inputs.admin);
        const occupied = Math.min(STABILITY_OCCUPIED_CAP, STABILITY_OCCUPIED_PENALTY * inputs.occupiedProvinces);
        const food = inputs.food < 0 ? -STABILITY_FOOD_SHORTAGE : inputs.food > 0 ? STABILITY_FOOD_SURPLUS : 0;
        modifiers.push(
            { id: "stability.admin", target: "stabilityTarget", op: "add", value: admin, source: "stability" },
            {
                id: "stability.war", target: "stabilityTarget", op: "add",
                value: -STABILITY_WAR_PENALTY * inputs.wars, source: "stability",
            },
            {
                id: "stability.occupied", target: "stabilityTarget", op: "add",
                value: -occupied, source: "stability",
            },
            { id: "stability.food", target: "stabilityTarget", op: "add", value: food, source: "stability" },
        );
        return modifiers;
    },
});
