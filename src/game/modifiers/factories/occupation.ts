/** Occupation efficiency on province output. */

import { occupationFactor } from "../../common/occupation.ts";
import { registerModifierFactory } from "../registry.ts";

registerModifierFactory({
    id: "occupation",
    targets: ["resourceYield"],
    build(ctx) {
        const site = ctx.provinceSite;
        if (site === undefined) return [];
        const province = ctx.state.provinces[site];
        if (!province) return [];
        return [{
            id: "occupation.yield", target: "resourceYield", op: "multiply",
            value: occupationFactor(province, ctx.nationId), source: "occupation",
        }];
    },
});
