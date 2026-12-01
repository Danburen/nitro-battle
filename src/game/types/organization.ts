/** State-level units and regiments. */
import type { UnitKind } from "./unit.ts";

export const ORG_MAX = 100;
/** Org of a freshly deployed army / newly merged regiments. */
export const DEPLOY_ORG = 50;
export const START_ORG = 80;
/** Org recovered per day; supply no longer affects regeneration. */
export const ORG_REGEN = 9;
export const UNPAID_UPKEEP_ORG_PENALTY = 5;
/** Org lost by a unit whenever it is relocated inside friendly territory. */
export const TRANSFER_ORG_PENALTY = 10;

/** One small unit inside an army. Has no independent position. */
export interface Regiment {
    readonly id: number;
    readonly kind: UnitKind;
    hp: number;
}

/** Reserve units are not stationed in any state. */
export const RESERVE_STATE = -1;

/** A deployable military unit, stationed in a state or in the national reserve. */
export interface Army {
    readonly id: number;
    /** Garrison units change owner on capture, so this is not read-only. */
    nation: number;
    name: string;
    /** Owning state id, or RESERVE_STATE for the national reserve pool. */
    stateId: number;
    regiments: Regiment[];
    org: number;
    /** Set for state-bound garrison units, which cannot be assigned or trained. */
    readonly boundState?: number;
}

