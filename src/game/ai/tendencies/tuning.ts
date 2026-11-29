import type { AITendencyId, AITendencyProfile, AITuning } from "../types.ts";
import { tendencyProfileOf } from "./index.ts";

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/** Convert the five axes into concrete thresholds used by diplomacy and combat. */
export function tendencyTuning(profile: AITendencyProfile): AITuning {
    const aggression = profile.aggression - 3;
    const defense = profile.defense - 3;
    const expansion = profile.expansion - 3;
    const alliance = profile.alliance - 3;
    const tolerance = profile.warTolerance - 3;
    return {
        attackRatio: clamp(1.1 - aggression * 0.08 - expansion * 0.03 + defense * 0.02, 0.75, 1.6),
        attackMinOrg: clamp(30 - aggression * 3 + defense * 4, 18, 46),
        warPowerRatio: clamp(1.15 - aggression * 0.07 - expansion * 0.05 + alliance * 0.04, 0.9, 1.8),
        warMinDay: clamp(5 - aggression - Math.round(expansion / 2), 2, 10),
        fatigueDays: clamp(10 + tolerance * 2 + defense, 4, 22),
        peacePowerRatio: clamp(0.85 - tolerance * 0.05 - defense * 0.02, 0.55, 1.05),
        offerMinDays: clamp(5 + tolerance, 2, 10),
        offerPowerRatio: clamp(0.65 - tolerance * 0.05 - defense * 0.02, 0.4, 0.95),
        fortAppetite: clamp((profile.defense - 1) / 4, 0, 1),
    };
}

export function tendencyTuningOf(id: AITendencyId | undefined): AITuning {
    return tendencyTuning(tendencyProfileOf(id));
}
