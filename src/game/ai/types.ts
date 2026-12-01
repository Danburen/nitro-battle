import type { SerializedRandomState } from "../../common/random/types.ts";
import type { GameState } from "../types/state.ts";
import type { ProvinceBuildingKind, StateBuildingKind } from "../types/building.ts";
import type { UnitKind } from "../types/unit.ts";

/**
 * Extension point for computer opponents. The engine runs every non-player
 * nation through its controller at end of turn and applies the returned
 * actions through the same validation path as player commands.
 */
export interface AIController {
    readonly nationId: number;
    takeTurn(state: GameState): AIAction[];
    snapshotRandom(): SerializedRandomState;
    restoreRandom(state: SerializedRandomState): void;
}

export type AIAction =
    | { kind: "train"; unitKind: UnitKind }
    | { kind: "attack"; stateId: number }
    | { kind: "build"; stateId: number; buildingKind: StateBuildingKind }
    | { kind: "provinceBuild"; site: number; buildingKind: ProvinceBuildingKind }
    | { kind: "factoryProduction"; prod: number };

/** One of the fixed AI temperaments; generated once and kept with the nation. */
export type AITendencyId =
    | "steward"
    | "balanced"
    | "expansionist"
    | "trader"
    | "cooperative";

/**
 * Five 1–5 axes. They never change the rules; they only shift decision
 * thresholds and the dice the controller rolls.
 */
export interface AITendencyProfile {
    readonly id: AITendencyId;
    readonly name: string;
    /** One-line summary shown in the UI tooltip. */
    readonly blurb: string;
    /** 主动发动战争、先发制人的倾向。 */
    readonly aggression: number;
    /** 修建工事、维持守备军、反击入侵的倾向。 */
    readonly defense: number;
    /** 夺取领土、建立势力范围的欲望。 */
    readonly expansion: number;
    /** 寻求互防协定、外交妥协的意愿。 */
    readonly alliance: number;
    /** 对长期战争、军备竞赛与冲突升级的接受程度。 */
    readonly warTolerance: number;
}

/**
 * Numeric knobs derived from the axes. Keeping the conversion in one place
 * makes the behaviour auditable and comparable in tests.
 */
export interface AITuning {
    /** Minimum attack/defense power ratio before a corps assaults. */
    readonly attackRatio: number;
    /** Corps below this organisation refits instead of attacking. */
    readonly attackMinOrg: number;
    /** Required power advantage before the nation declares war. */
    readonly warPowerRatio: number;
    /** Earliest turn the nation considers starting a war. */
    readonly warMinDay: number;
    /** War length after which the nation actively seeks peace. */
    readonly fatigueDays: number;
    /** Power ratio below the opponent at which peace is accepted. */
    readonly peacePowerRatio: number;
    /** Earliest war length before offering the player peace. */
    readonly offerMinDays: number;
    /** Power ratio below the player at which the AI offers peace. */
    readonly offerPowerRatio: number;
    /** 0–1 preference for forts and frontier works. */
    readonly fortAppetite: number;
}
