import { t } from "../../../i18n/index.ts";
import type { AITendencyProfile } from "../types.ts";

/** Pragmatic all-rounder that still looks for opportunities. */
export const balanced: AITendencyProfile = {
    id: "balanced",
    get name() { return t("game.tendency.balanced.name"); },
    get blurb() { return t("game.tendency.balanced.blurb"); },
    aggression: 3,
    defense: 2,
    expansion: 4,
    alliance: 2,
    warTolerance: 3,
};
