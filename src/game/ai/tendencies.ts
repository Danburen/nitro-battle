/** Stable facade: tendency profiles live in `tendencies/` as one module each. */
export {
    AI_TENDENCIES,
    AI_TENDENCY_IDS,
    DEFAULT_AI_TENDENCY,
    aiTendencyDeck,
    tendencyProfileOf,
} from "./tendencies/index.ts";
export { tendencyTuning, tendencyTuningOf } from "./tendencies/tuning.ts";
export { tendencyHelpBody, tendencyTraits } from "./tendencies/traits.ts";
export {
    TENDENCY_EFFECTS, activeTendencyEffectLines, effectsOf, tendencyEffectLines,
} from "./tendencies/effects.ts";
export { combatPolicyOf } from "./tendencies/combatPolicy.ts";
export type { AITrait, AITraitTone } from "./tendencies/traits.ts";
export type { TendencyEffectLine, TendencyEffectTone, TendencyEffects } from "./tendencies/effects.ts";
export type { AICombatPolicy } from "./tendencies/combatPolicy.ts";
export type { AIAction, AIController, AITendencyId, AITendencyProfile, AITuning } from "./types.ts";
