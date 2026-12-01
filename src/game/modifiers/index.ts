// Registration is a load-time side effect: any module that asks for a trace
// through this barrel gets the full factory set without a separate init step.
import "./bootstrap.ts";

export {
    allModifiers, applyModifiers, modifierFactories, modifiersFor, modifiersFromSource, registerModifierFactory,
} from "./registry.ts";
export { isNeutral, toneOf } from "./types.ts";
export type {
    Modifier,
    ModifierContext,
    ModifierFactory,
    ModifierOp,
    ModifierResult,
    ModifierSource,
    ModifierTarget,
    ModifierTone,
    ModifierTraces,
} from "./types.ts";
