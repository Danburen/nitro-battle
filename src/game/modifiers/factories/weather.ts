/** Weather movement and combat penalties, registered from the snow table. */

import { getWeatherDebuff } from "../../terrain/biome.ts";
import { registerModifierFactory } from "../registry.ts";

registerModifierFactory({
    id: "weather",
    targets: ["movementCost", "combatAttack", "combatDefense"],
    build(ctx) {
        const site = ctx.provinceSite;
        if (site === undefined) return [];
        const debuff = getWeatherDebuff(ctx.state.terrain.snowCover[site]);
        return [
            {
                id: "weather.movement", target: "movementCost", op: "multiply",
                value: 1 / debuff.moveSpeed, source: "weather",
            },
            {
                id: "weather.combat", target: "combatAttack", op: "multiply",
                value: debuff.combatPenalty, source: "weather",
            },
            {
                id: "weather.combat", target: "combatDefense", op: "multiply",
                value: debuff.combatPenalty, source: "weather",
            },
        ];
    },
});
