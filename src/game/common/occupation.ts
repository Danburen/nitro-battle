/** Occupation efficiency shared by economy, supply and map display. */

import { OCCUPATION_FACTOR_MIN } from "../types/economy.ts";
import type { Province } from "../types/entities.ts";

export function occupationFactor(province: Province, nationId: number): number {
    if (province.owner !== nationId) return 0;
    if (province.coreNation === nationId) return 1;
    return OCCUPATION_FACTOR_MIN + (1 - OCCUPATION_FACTOR_MIN) * (province.occupation / 100);
}
