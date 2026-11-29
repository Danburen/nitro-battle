import type { AITendencyProfile } from "../types.ts";
import { tendencyTuning } from "./tuning.ts";

/** Combat-side knobs derived from a tendency, kept beside the other AI policies. */
export interface AICombatPolicy {
    readonly attackRatio: number;
    readonly attackMinOrg: number;
    /** Fortress-minded nations hold the border instead of chasing weak neighbours. */
    readonly holdBorder: boolean;
}

export function combatPolicyOf(profile: AITendencyProfile): AICombatPolicy {
    const tuning = tendencyTuning(profile);
    return {
        attackRatio: tuning.attackRatio,
        attackMinOrg: tuning.attackMinOrg,
        holdBorder: tuning.fortAppetite >= 0.75,
    };
}
