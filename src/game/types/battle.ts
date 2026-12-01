/** State-level battle model. Provinces never participate in combat resolution. */

/** One unit currently occupying a battlefield slot. */
export interface BattleSlot {
    readonly armyId: number;
    readonly side: "attacker" | "defender";
    /** State the unit came from; used for retreat and unarrived return. */
    readonly originState: number;
}

/** A unit moving toward the battlefield, rolled once per turn. */
export interface ReinforcementEntry {
    readonly armyId: number;
    readonly side: "attacker" | "defender";
    readonly originState: number;
    /** Turns left before the unit may be rolled; 0 means eligible this turn. */
    eta: number;
    /** Chance to enter once a width slot is free, 0..1. */
    chance: number;
}

export type BattleSide = "attacker" | "defender";
export type BattleResult = "ongoing" | "attacker" | "defender";
/** First game day only rolls deployments; combat starts on the following day. */
export type BattlePhase = "mobilizing" | "engaged";

/**
 * A battle is attached to one state, not to a province. The state's provinces
 * only contribute aggregated terrain multipliers to each side.
 */
export interface StateBattle {
    readonly id: number;
    /** Defended state; its center province is the map marker. */
    readonly stateId: number;
    /** Nation that opened the assault; it takes the state if the attack succeeds. */
    readonly attacker: number;
    /** Every nation attacking; several may join one state, each from its own states. */
    readonly attackers: number[];
    /** Own states committed to this attack; one state may assault only one target. */
    readonly originStates: number[];
    readonly defender: number;
    /** 1-based battle turn; the fight ends when one side has no field units. */
    turn: number;
    /** Width ceiling shared by both sides; grows when more states join the assault. */
    width: number;
    /** Tracks the deployment-only opening day before combat begins. */
    phase: BattlePhase;
    /** Multiplier applied to attacker power (below 1 in difficult terrain). */
    readonly terrainAttack: number;
    /** Multiplier applied to defender power (above 1 in difficult terrain). */
    readonly terrainDefense: number;
    engaged: BattleSlot[];
    reinforcements: ReinforcementEntry[];
    garrison: number;
    /** Opening-day snapshot used only to size garrison-loss effects. */
    readonly garrisonBefore: number;
    result: BattleResult;
    /** Game-text lines for the battlefield log, oldest first; capped by the resolver. */
    logs: string[];
}

/** Base width before the defended state's fort and military-building bonus. */
export const BATTLE_BASE_WIDTH = 2;
/** Extra travel cost for the sea leg of a landing; sea crossings stay slower than land. */
export const SEA_LANDING_ETA_BONUS = 3;
/** Width added per fort level in the defended state. */
export const BATTLE_WIDTH_PER_FORT = 2;
/** Width added by the state's admin/command building. */
export const BATTLE_WIDTH_PER_ADMIN = 1;
/** Hard cap so a fortified state cannot field every unit at once. */
export const BATTLE_WIDTH_CAP = 8;
/** Share of attacker power applied directly to garrison HP each combat turn. */
export const GARRISON_ATTRITION_FACTOR = 0.3;
/** Combat pressure split: morale takes most of the hit, equipment/manpower only a trickle. */
export const COMBAT_ORG_FACTOR = 0.8;
export const COMBAT_HP_FACTOR = 0.1;
/** A side whose average field morale falls to this level breaks and leaves the field. */
export const ORG_ROUT_THRESHOLD = 10;

/** Average terrain cost above plains is split into an attack penalty and defence bonus. */
export const TERRAIN_ATTACK_PENALTY_PER_COST = 0.14;
export const TERRAIN_ATTACK_PENALTY_CAP = 0.35;
export const TERRAIN_DEFENSE_BONUS_PER_COST = 0.07;
export const TERRAIN_DEFENSE_BONUS_CAP = 0.18;

/** Reinforcement roll bounds, before movement and attack bonuses. */
export const REINFORCE_CHANCE_BASE = 0.6;
export const REINFORCE_CHANCE_PER_MP = 0.08;
export const REINFORCE_CHANCE_PER_ATK = 0.02;
export const REINFORCE_CHANCE_MIN = 0.15;
export const REINFORCE_CHANCE_MAX = 0.95;
