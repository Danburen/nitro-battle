import { RESOURCE_DEPOSIT_MAX_LEVEL } from "../game/types/economy.ts";
import type { Province } from "../game/types/entities.ts";

/** Legend colours shared by the resource map mode and its markers. */
export const RESOURCE_MAP_COLORS = {
    raw: "#c9a227",
    food: "#8fd46a",
    mixed: "#b7c94d",
} as const;

export interface ResourceTint {
    readonly color: string;
    readonly alpha: number;
}

/**
 * Province fill for the resource map mode. A province with neither deposit
 * keeps its terrain colours; one with both gets the mixed tone.
 */
export function resourceTint(province: Province): ResourceTint | null {
    const { raw, food } = province.deposits;
    if (raw <= 0 && food <= 0) return null;
    const color = raw > 0 && food > 0
        ? RESOURCE_MAP_COLORS.mixed
        : raw > 0 ? RESOURCE_MAP_COLORS.raw : RESOURCE_MAP_COLORS.food;
    const strength = Math.min(1, (raw + food) / (RESOURCE_DEPOSIT_MAX_LEVEL * 2));
    return { color, alpha: 0.32 + 0.3 * strength };
}
