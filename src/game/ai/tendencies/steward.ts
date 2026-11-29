import { t } from "../../../i18n/index.ts";
import type { AITendencyProfile } from "../types.ts";

/** Fortress keeper: holds ground, avoids pacts and expansion. */
export const steward: AITendencyProfile = {
    id: "steward",
    get name() { return t("game.tendency.steward.name"); },
    get blurb() { return t("game.tendency.steward.blurb"); },
    aggression: 1,
    defense: 5,
    expansion: 1,
    alliance: 1,
    warTolerance: 2,
};
