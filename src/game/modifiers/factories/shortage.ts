/** Shortage and surplus consequences, fed by the chain's phase-1 flags. */

import {
    FOOD_SHORTAGE_POPULATION_GROWTH_FACTOR, FOOD_SURPLUS_GROWTH_BONUS,
    RAW_SHORTAGE_INDUSTRY_FACTOR,
} from "../../types/economy.ts";
import { registerModifierFactory } from "../registry.ts";

registerModifierFactory({
    id: "shortage",
    targets: ["industry", "populationGrowth"],
    build(ctx) {
        return [
            {
                id: "shortage.industry", target: "industry", op: "multiply",
                value: ctx.rawShortage ? RAW_SHORTAGE_INDUSTRY_FACTOR : 1, source: "shortage",
            },
            {
                id: "shortage.population", target: "populationGrowth", op: "multiply",
                value: ctx.foodShortage ? FOOD_SHORTAGE_POPULATION_GROWTH_FACTOR : 1, source: "shortage",
            },
            {
                id: "surplus.growth", target: "populationGrowth", op: "multiply",
                value: ctx.foodSurplus ? 1 + FOOD_SURPLUS_GROWTH_BONUS : 1, source: "surplus",
            },
            {
                id: "food.margin", target: "populationGrowth", op: "multiply",
                value: ctx.foodFactor ?? 1, source: "surplus", localeKey: "modifier.food.margin",
            },
        ];
    },
});
