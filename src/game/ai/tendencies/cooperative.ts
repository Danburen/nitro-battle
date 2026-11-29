import { t } from "../../../i18n/index.ts";
import type { AITendencyProfile } from "../types.ts";

/** Pact-seeking nation that favours aid, compromise and defensive war only. */
export const cooperative: AITendencyProfile = {
    id: "cooperative",
    get name() { return t("game.tendency.cooperative.name"); },
    get blurb() { return t("game.tendency.cooperative.blurb"); },
    aggression: 2,
    defense: 3,
    expansion: 1,
    alliance: 5,
    warTolerance: 2,
};
