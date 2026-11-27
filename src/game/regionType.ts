import type { Province } from "./types/entities.ts";

/**
 * Presentation-only settlement form. All five are treated as city terrain by
 * combat, income and garrison rules; only the map sprite and UI label differ.
 * `null` means the province has no visible settlement and stays plain terrain.
 */
export type RegionType =
    | "remoteRural"
    | "developedRural"
    | "remoteCity"
    | "developedCity"
    | "metropolis";

export const REGION_TYPES: readonly RegionType[] = [
    "remoteRural", "developedRural", "remoteCity", "developedCity", "metropolis",
];

/**
 * Settlement form from the province's population and city status. Population is
 * assigned at world generation (1–6), so the form stays stable without storing
 * another mutable field on Province.
 */
export function regionTypeOf(province: Pick<Province, "hasSettlement" | "isCity" | "isCapital" | "population">): RegionType | null {
    if (!province.hasSettlement && !province.isCity && !province.isCapital) return null;
    if (province.isCapital || (province.isCity && province.population >= 6)) return "metropolis";
    if (!province.isCity) return province.population >= 3 ? "developedRural" : "remoteRural";
    return province.population >= 4 ? "developedCity" : "remoteCity";
}
