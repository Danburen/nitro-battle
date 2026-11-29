import { provinceResourceOutput } from "../game/economy.ts";
import { RESOURCE_DEPOSIT_MAX_LEVEL } from "../game/types/economy.ts";
import type { GameState } from "../game/types/state.ts";
import type { Province } from "../game/types/entities.ts";

/** Legend colours shared by the resource map, markers and settings note. */
export const RESOURCE_MAP_COLORS = {
    raw: "#c9a227",
    food: "#8fd46a",
} as const;

export interface ResourceTint {
    readonly color: string;
    readonly alpha: number;
}

/** Province fill for the resource colour mode; minerals dominate, farms stay a soft green. */
export function resourceTint(state: GameState, province: Province): ResourceTint {
    const { food, farmFood } = provinceResourceOutput(state, province);
    const rawLevel = province.deposits.raw;
    if (rawLevel > 0) {
        const strength = Math.min(1, rawLevel / RESOURCE_DEPOSIT_MAX_LEVEL);
        return { color: RESOURCE_MAP_COLORS.raw, alpha: 0.42 + 0.26 * strength };
    }
    // Every province grows some food; only state centers with farms stand out.
    return { color: RESOURCE_MAP_COLORS.food, alpha: Math.min(0.34, 0.14 + (food + farmFood) * 0.035) };
}
