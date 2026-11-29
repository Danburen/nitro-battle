import { t } from "../../../i18n/index.ts";
import type { AITendencyProfile } from "../types.ts";

/** Land-hungry aggressor that accepts long wars and attacks at lower odds. */
export const expansionist: AITendencyProfile = {
    id: "expansionist",
    get name() { return t("game.tendency.expansionist.name"); },
    get blurb() { return t("game.tendency.expansionist.blurb"); },
    aggression: 5,
    defense: 3,
    expansion: 5,
    alliance: 2,
    warTolerance: 5,
};
