/** Unit kinds and their stat tables. No game state, no behaviour. */

import { t } from "../../i18n/index.ts";

export const UnitKind = {
    INFANTRY: 0,
    TANK: 1,
    ARTILLERY: 2,
    /** State-bound defensive unit; weaker than infantry and never trainable. */
    GARRISON: 3,
} as const;

export type UnitKind = (typeof UnitKind)[keyof typeof UnitKind];

export interface UnitProfile {
    readonly name: string;
    readonly glyph: string;
    readonly cost: number;
    readonly manpowerCost: number;
    readonly industryCost: number;
    readonly trainDays: number;
    /** Daily funds upkeep (existing). */
    readonly upkeep: number;
    /** Daily food upkeep of one regiment. */
    readonly foodUpkeep: number;
    /** Daily industrial upkeep of one regiment. */
    readonly industryUpkeep: number;
    readonly mp: number;
    readonly atk: number;
    readonly def: number;
    readonly desc: string;
}

export const UNIT_PROFILES: Readonly<Record<UnitKind, UnitProfile>> = {
    [UnitKind.INFANTRY]: {
        get name() { return t("game.types.unit.infantry.name"); },
        glyph: "✕",
        cost: 100,
        manpowerCost: 100,
        industryCost: 0,
        trainDays: 1,
        upkeep: 1,
        foodUpkeep: 0.2,
        industryUpkeep: 0,
        mp: 3,
        atk: 4,
        def: 3,
        get desc() { return t("game.types.unit.infantry.desc"); },
    },
    [UnitKind.TANK]: {
        get name() { return t("game.types.unit.tank.name"); },
        glyph: "▭",
        cost: 300,
        manpowerCost: 80,
        industryCost: 30,
        trainDays: 2,
        upkeep: 3,
        foodUpkeep: 0.3,
        industryUpkeep: 0.2,
        mp: 5,
        atk: 7,
        def: 5,
        get desc() { return t("game.types.unit.tank.desc"); },
    },
    [UnitKind.ARTILLERY]: {
        get name() { return t("game.types.unit.artillery.name"); },
        glyph: "●",
        cost: 250,
        manpowerCost: 60,
        industryCost: 20,
        trainDays: 2,
        upkeep: 2,
        foodUpkeep: 0.3,
        industryUpkeep: 0.1,
        mp: 2,
        atk: 9,
        def: 2,
        get desc() { return t("game.types.unit.artillery.desc"); },
    },
    [UnitKind.GARRISON]: {
        get name() { return t("game.types.unit.garrison.name"); },
        glyph: "▣",
        cost: 0,
        manpowerCost: 0,
        industryCost: 0,
        trainDays: 0,
        upkeep: 0,
        foodUpkeep: 0,
        industryUpkeep: 0,
        mp: 3,
        atk: 2,
        def: 2,
        get desc() { return t("game.types.unit.garrison.desc"); },
    },
};

export const UNIT_KINDS: readonly UnitKind[] = [
    UnitKind.INFANTRY,
    UnitKind.TANK,
    UnitKind.ARTILLERY,
];

export const MAX_HP = 10;
/** Regiments one army may hold. */
export const REGIMENT_CAP = 12;
export const BUILD_REFUND = 0.5;
