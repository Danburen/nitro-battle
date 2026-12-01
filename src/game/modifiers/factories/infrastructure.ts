/** Infrastructure curves, registered once for economy, rules, supply and build UI. */

import {
    infrastructureBuildMultiplier, infrastructureLevel, infrastructureMoveMultiplier,
    infrastructureOutputMultiplier, infrastructureSupplyBonus, resourceYieldMultiplier,
} from "../../common/infrastructure.ts";
import { registerModifierFactory } from "../registry.ts";

registerModifierFactory({
    id: "infrastructure",
    targets: ["factoryOutput", "resourceYield", "constructionSpeed", "movementCost", "supply"],
    build(ctx) {
        const site = ctx.provinceSite;
        if (site === undefined) return [];
        const level = infrastructureLevel(ctx.state, site);
        return [
            {
                id: "infrastructure.output", target: "factoryOutput", op: "multiply",
                value: infrastructureOutputMultiplier(level), source: "infrastructure",
            },
            {
                id: "infrastructure.yield", target: "resourceYield", op: "multiply",
                value: resourceYieldMultiplier(level), source: "infrastructure",
            },
            {
                id: "infrastructure.construction", target: "constructionSpeed", op: "multiply",
                value: infrastructureBuildMultiplier(level), source: "infrastructure",
            },
            {
                id: "infrastructure.move", target: "movementCost", op: "multiply",
                value: infrastructureMoveMultiplier(level), source: "infrastructure", localeKey: "modifier.infrastructure.movement",
            },
            {
                id: "infrastructure.supply", target: "supply", op: "add",
                value: infrastructureSupplyBonus(level), source: "infrastructure",
            },
        ];
    },
});
