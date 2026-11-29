import { t } from "../../../i18n/index.ts";
import type { AITendencyProfile } from "../types.ts";

/** Trade-first nation that protects routes and prefers favourable deals. */
export const trader: AITendencyProfile = {
    id: "trader",
    get name() { return t("game.tendency.trader.name"); },
    get blurb() { return t("game.tendency.trader.blurb"); },
    aggression: 2,
    defense: 3,
    expansion: 2,
    alliance: 4,
    warTolerance: 2,
};
