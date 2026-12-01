/** Persistent world entities: states (州), nations and provinces. */
import type { AITendencyId } from "../ai/types.ts";
import type { ProvinceBuildingKind } from "./building.ts";
import type { PolicyCategory, Policies, PolicyTransition } from "./policy.ts";

/** 州: a contiguous province group built around a city center. */
export interface StateRegion {
    readonly id: number;
    readonly name: string;
    /** State capital; its owner is the owner of the whole state. */
    readonly center: number;
    readonly provinces: number[];
    readonly culture: number;
    /** State cultivation: fort raises battlefield width, admin raises stability. */
    buildings: ("admin" | "fort")[];
    /** Cached count of province factories in this state; kept in sync by production. */
    factories: number;
    /** Cached count of factories assigned to production. */
    prodFactories: number;
    /** 0–8; applies to all provinces in the state. */
    infrastructure: number;
    /** Cached total HP/max HP of the state-bound garrison units. */
    garrison: number;
    garrisonMax: number;
}

export interface Nation {
    readonly id: number;
    readonly name: string;
    readonly color: string;
    readonly isPlayer: boolean;
    /** Fixed per-nation AI temperament; omitted by hand-built test fixtures, defaults at read time. */
    readonly tendency?: AITendencyId;
    capital: number;
    funds: number;
    manpower: number;
    industry: number;
    /** Management-chain stocks. */
    raw: number;
    food: number;
    politicalPower: number;
    /** 0–100 national stability; omitted by fixtures, which then skip stability effects. */
    stability?: number;
    policies: Policies;
    /** In-progress switches per category; the committed value lives in `policies`. */
    policyTransitions?: Partial<Record<PolicyCategory, PolicyTransition>>;
    alive: boolean;
}

/** 0 = no deposit; 1–3 = richness used by the production chain. Raw and food roll independently. */
export interface ProvinceDeposits {
    raw: number;
    food: number;
}

/** Provinces have no defence stat; their biome only feeds state battle terrain modifiers. */
export interface Province {
    readonly site: number;
    name: string;
    /** Follows the owning state; all provinces flip together on state capture. */
    owner: number;
    legalOwner: number;
    isCity: boolean;
    isCapital: boolean;
    /** Visible settlement on the map; cities and capitals always carry one. */
    hasSettlement: boolean;
    income: number;
    /** 1–6; feeds manpower income and caps. */
    population: number;
    /** Original owner at world gen; NEUTRAL for neutral land. */
    coreNation: number;
    /** 0–100 integration of non-core provinces; cores are always 100. */
    occupation: number;
    /** Local buildings remain with this province on capture. */
    buildings: ProvinceBuildingKind[];
    /** Terrain-weighted mineral deposits; both levels start at 0 on water. */
    deposits: ProvinceDeposits;
    /** Owning state (州), or -1 for water. */
    stateId: number;
}
