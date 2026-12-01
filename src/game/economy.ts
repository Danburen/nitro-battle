import { BUILDING_PROFILES, INFRASTRUCTURE_MAX, STATE_BUILDING_KINDS, PROVINCE_BUILDING_KINDS } from "./types/building.ts";
import {
    DEPOSIT_YIELD_PER_LEVEL, ELIGIBLE_PER_POP, FACTORY_PROD_FUNDS, FACTORY_PROD_INDUSTRY, FOOD_DEPOSIT_YIELD_PER_LEVEL,
    FOOD_PER_FARM, FOOD_PER_POPULATION,
    FOOD_SHORTAGE_POPULATION_GROWTH_FACTOR, FOOD_SURPLUS_GROWTH_BONUS, FOOD_SURPLUS_RATIO, INDUSTRY_BASE_CAP,
    INDUSTRY_CAP_PER_CITY, MANPOWER_INTAKE_RATE, OCCUPATION_BASE_GROWTH,
    POPULATION_GROWTH_BASE, POPULATION_GROWTH_FOOD_RATIO, POPULATION_MAX, PP_CAP,
    RAW_PER_PROD_FACTORY, RAW_SHORTAGE_INDUSTRY_FACTOR, RESOURCE_CAPS, STABILITY_BASE,
    SUPPLY_RANGE_CAPITAL, SUPPLY_RANGE_CITY,
} from "./types/economy.ts";
import { NEUTRAL } from "./types/world.ts";
import { effectsOf } from "./ai/tendencies.ts";
import { UNIT_PROFILES, UnitKind } from "./types/unit.ts";
import type { ConstructionOrder, ProvinceBuildingKind, StateBuildingKind } from "./types/building.ts";
import type { GameState } from "./types/state.ts";
import type { Nation, Province, StateRegion } from "./types/entities.ts";
import type { PolicyModifiers } from "./types/policy.ts";
import { conscriptionProfile, policyModifiers } from "./policy.ts";
import { populationIdentity, stabilityOf, stabilityPolitics, stabilityProduction, warCount } from "./stability.ts";
import type { StabilityInputs, StabilitySnapshot } from "./stability.ts";
import {
    clampInfrastructure, infrastructureBuildMultiplier, infrastructureLevel, infrastructureMoveMultiplier,
    infrastructureOutputMultiplier, infrastructureSupplyBonus, resourceYieldMultiplier,
} from "./common/infrastructure.ts";
import { occupationFactor } from "./common/occupation.ts";
import { applyModifiers } from "./modifiers/index.ts";
import type { ModifierContext, ModifierTraces } from "./modifiers/index.ts";

export {
    clampInfrastructure, infrastructureBuildMultiplier, infrastructureLevel, infrastructureMoveMultiplier,
    infrastructureOutputMultiplier, infrastructureSupplyBonus, occupationFactor, resourceYieldMultiplier,
};

/** One province's daily resource contribution, before any global policy multiplier. */
export interface ProvinceResourceOutput {
    /** Mine output from this province's raw deposit. */
    raw: number;
    /** Crop output from this province's food deposit. */
    food: number;
    /** Food from a farm built in this province. */
    farmFood: number;
    /** Effective state infrastructure used by the mines. */
    infrastructure: number;
    /** Occupation multiplier used for every source above. */
    occupation: number;
}

/**
 * Pure per-province view of the resource chain. Defaults to the current owner so
 * map/tooltip previews also work for neutral land; pass an explicit nation id to
 * mirror another nation's actual settlement output.
 */
export function provinceResourceOutput(state: GameState, province: Province, nationId = province.owner): ProvinceResourceOutput {
    const infrastructure = infrastructureLevel(state, province.site);
    const occupation = occupationFactor(province, nationId);
    const yieldMult = resourceYieldMultiplier(infrastructure);
    const raw = province.deposits.raw * DEPOSIT_YIELD_PER_LEVEL * yieldMult * occupation;
    const food = province.deposits.food * FOOD_DEPOSIT_YIELD_PER_LEVEL * yieldMult * occupation;
    let farmFood = 0;
    if (province.owner !== NEUTRAL && province.buildings.includes("farm")) {
        const nation = state.nations[nationId];
        const occupiedMult = province.coreNation === nationId || !nation
            ? 1 : policyModifiers(nation, state.day).occupiedIncomeMult;
        farmFood = FOOD_PER_FARM * yieldMult * occupation * occupiedMult;
    }
    return { raw, food, farmFood, infrastructure, occupation };
}

/** Rural land pays a fifth of an equivalent city province's taxes. */
const RURAL_INCOME_FACTOR = 0.2;

/** Daily funds a province contributes, before occupation and policy multipliers. */
export function provinceFundsIncome(province: Province): number {
    return province.income * (province.isCity ? 1 : RURAL_INCOME_FACTOR);
}

export function buildingCount(region: StateRegion, kind: StateBuildingKind): number {
    if (kind === "infrastructure") return region.infrastructure;
    return region.buildings.filter((entry) => entry === kind).length;
}

/** Farms and factories share one slot pool: province count plus the state infrastructure level. */
export function stateBuildingSlots(region: StateRegion): number {
    return region.provinces.length + region.infrastructure;
}

export function provinceSlotUsage(state: GameState, province: Province) {
    const region = state.states[province.stateId];
    if (!region) return { used: 0, limit: 0 };
    let used = 0;
    for (const site of region.provinces) {
        if (state.provinces[site].buildings.some((kind) => kind === "farm" || kind === "factory")) used++;
    }
    used += state.construction.filter((order) =>
        region.provinces.includes(order.site) && (order.kind === "farm" || order.kind === "factory")).length;
    return { used, limit: stateBuildingSlots(region) };
}

export function stateBuildingCapacity(state: GameState, region: StateRegion, kind: StateBuildingKind) {
    const built = buildingCount(region, kind);
    const pending = state.construction.filter((order) => order.site === region.center && order.kind === kind).length;
    const limit = kind === "infrastructure" ? INFRASTRUCTURE_MAX : kind === "admin" ? 1 : region.provinces.length;
    return { built, pending, used: built + pending, limit };
}

export function provinceBuildingCapacity(state: GameState, province: Province, kind: ProvinceBuildingKind) {
    const built = province.buildings.includes(kind) ? 1 : 0;
    const pending = state.construction.filter((order) => order.site === province.site && order.kind === kind).length;
    return { built, pending, used: built + pending, limit: 1 };
}

export interface FactoryTotals {
    total: number;
    prod: number;
    idle: number;
}

export function factoryTotals(state: GameState, nationId: number): FactoryTotals {
    let total = 0;
    let prod = 0;
    for (const region of state.states) {
        if (state.provinces[region.center].owner !== nationId) continue;
        total += region.factories;
        prod += region.prodFactories;
    }
    return { total, prod, idle: total - prod };
}

export interface ConstructionAssignment {
    orderId: number;
    factories: number;
    pointsPerTurn: number;
}

export interface ConstructionPlanEntry extends ConstructionAssignment {
    eta: number | null;
}

export const CONSTRUCTION_FACTORIES_PER_ORDER = 5;
export const CONSTRUCTION_POINTS_PER_FACTORY = 0.5;
const POINT_EPSILON = 1e-9;

function constructionSnapshot(state: GameState, nationId: number) {
    // Prefix sums preserve source-state order and efficiency without per-worker objects.
    const output = [0];
    if (state.nations[nationId]?.alive) {
        const regions = state.states.filter((region) => state.provinces[region.center].owner === nationId)
            .sort((a, b) => a.id - b.id);
        for (const region of regions) {
            const points = CONSTRUCTION_POINTS_PER_FACTORY * infrastructureOutputMultiplier(infrastructureLevel(state, region.center));
            for (let i = region.prodFactories; i < region.factories; i++) {
                output.push(output[output.length - 1] + points);
            }
        }
    }
    const orders = state.construction.filter((order) => order.nation === nationId);
    const targets = orders.map((order) =>
        state.provinces[order.site]?.owner === nationId && state.terrain.passable[order.site]
            ? infrastructureBuildMultiplier(infrastructureLevel(state, order.site)) : 0);
    return { output, orders, targets };
}

function allocateConstruction(
    orders: readonly ConstructionOrder[], targets: readonly number[], output: readonly number[], active: readonly boolean[],
): ConstructionAssignment[] {
    let used = 0;
    return orders.map((order, i) => {
        const factories = active[i] && targets[i] > 0
            ? Math.min(CONSTRUCTION_FACTORIES_PER_ORDER, output.length - 1 - used) : 0;
        const pointsPerTurn = (output[used + factories] - output[used]) * targets[i];
        used += factories;
        return { orderId: order.id, factories, pointsPerTurn };
    });
}

/** Current-turn assignments only, shared by prediction and turn resolution. */
export function constructionAssignments(state: GameState, nationId: number): ConstructionAssignment[] {
    const { orders, targets, output } = constructionSnapshot(state, nationId);
    return allocateConstruction(orders, targets, output, orders.map(() => true));
}

// Jump between completions at fixed capacity; reallocate released workers on the next turn.
export function constructionPlan(state: GameState, nationId: number): ConstructionPlanEntry[] {
    const { orders, targets, output } = constructionSnapshot(state, nationId);
    const active = orders.map(() => true);
    let allocation = allocateConstruction(orders, targets, output, active);
    const plan: ConstructionPlanEntry[] = allocation.map((entry) => ({ ...entry, eta: null }));
    const remaining = orders.map((order) => order.remainingPoints);
    let elapsed = 0;
    for (let event = 0; event < orders.length; event++) {
        let turns = Infinity;
        for (let i = 0; i < orders.length; i++) {
            const rate = allocation[i].pointsPerTurn;
            if (active[i] && rate > 0 && Number.isFinite(remaining[i])) {
                turns = Math.min(turns, Math.max(1, Math.ceil((remaining[i] - POINT_EPSILON) / rate)));
            }
        }
        if (!Number.isFinite(turns)) break;
        elapsed += turns;
        for (let i = 0; i < orders.length; i++) {
            if (!active[i] || allocation[i].pointsPerTurn <= 0) continue;
            remaining[i] -= allocation[i].pointsPerTurn * turns;
            if (remaining[i] <= POINT_EPSILON) {
                active[i] = false;
                plan[i].eta = elapsed;
            }
        }
        allocation = allocateConstruction(orders, targets, output, active);
    }
    return plan;
}

export interface ResourceRates {
    fundsGross: number;
    upkeep: number;
    fundsNet: number;
    manpower: number;
    industry: number;
    /** Daily industry gain after the raw-shortage modifier (phase-2 value). */
    industryNet: number;
    industryFactor: number;
    /** Daily net changes of the management-chain resources. */
    raw: number;
    food: number;
    politicalPower: number;
    manpowerCap: number;
    industryCap: number;
}

/** Per-source totals before policy multipliers, shared by rates and hover breakdowns. */
export interface EconomyTotals {
    mods: PolicyModifiers;
    provinceIncome: number;
    farmFunds: number;
    factoryFunds: number;
    infrastructureFunds: number;
    industryCities: number;
    industryFactory: number;
    industryInfrastructure: number;
    upkeep: number;
    adminActive: number;
    /** Identity-weighted population points: cores count fully, occupied land a tenth. */
    eligiblePopulation: number;
    /** Owned provinces that are not historical cores. */
    occupiedProvinces: number;
    effectiveCities: number;
    /** Step-2 resource chain: gross production, consumption and army upkeep. */
    rawGross: number;
    foodGross: number;
    foodProvinces: number;
    foodFarms: number;
    totalPopulation: number;
    rawFactoryUse: number;
    foodArmyUse: number;
    industryArmyUse: number;
}

function economyTotals(state: GameState, nationId: number): EconomyTotals {
    const nation = state.nations[nationId];
    const mods = policyModifiers(nation, state.day);
    let provinceIncome = 0;
    let farmFunds = 0;
    let factoryFunds = 0;
    let infrastructureFunds = 0;
    let industryCities = 0;
    let industryFactory = 0;
    let industryInfrastructure = 0;
    let effectiveCities = 0;
    let adminActive = 0;
    let eligiblePopulation = 0;
    let occupiedProvinces = 0;
    let rawGross = 0;
    let foodProvinces = 0;
    let foodFarms = 0;
    let totalPopulation = 0;
    let rawFactoryUse = 0;

    for (const province of state.provinces) {
        if (province.owner !== nationId) continue;
        const factor = occupationFactor(province, nationId);
        const occupiedMult = province.coreNation === nationId ? 1 : mods.occupiedIncomeMult;
        provinceIncome += provinceFundsIncome(province) * factor * occupiedMult;
        industryCities += ((province.isCity ? 3 : 0) + (province.isCapital ? 2 : 0)) * factor;
        effectiveCities += (province.isCity ? 1 : 0) * factor;
        totalPopulation += province.population;
        eligiblePopulation += province.population * populationIdentity(province, nationId);
        if (province.coreNation !== nationId) occupiedProvinces++;
        const resource = provinceResourceOutput(state, province, nationId);
        foodProvinces += resource.food;
        foodFarms += resource.farmFood;
        if (province.buildings.includes("farm")) farmFunds += 2 * factor * occupiedMult;
        rawGross += resource.raw;
    }

    for (const region of state.states) {
        const center = state.provinces[region.center];
        if (center.owner !== nationId || center.owner === NEUTRAL) continue;
        const factor = occupationFactor(center, nationId);
        const occupiedMult = center.coreNation === nationId ? 1 : mods.occupiedIncomeMult;
        const infra = infrastructureLevel(state, region.center);
        const output = infrastructureOutputMultiplier(infra);
        const production = region.prodFactories * output;
        const baseline = region.prodFactories;
        factoryFunds += baseline * FACTORY_PROD_FUNDS * factor * occupiedMult;
        infrastructureFunds += (production - baseline) * FACTORY_PROD_FUNDS * factor * occupiedMult;
        industryFactory += baseline * FACTORY_PROD_INDUSTRY * factor;
        industryInfrastructure += (production - baseline) * FACTORY_PROD_INDUSTRY * factor;
        rawFactoryUse += baseline * RAW_PER_PROD_FACTORY * factor;
        if (region.buildings.includes("admin") && (center.coreNation === nationId || center.occupation >= 50)) adminActive++;
    }

    let upkeep = 0;
    let foodArmyUse = 0;
    let industryArmyUse = 0;
    for (const army of state.armies.values()) {
        if (army.nation !== nationId || army.boundState !== undefined) continue;
        for (const regiment of army.regiments) {
            const profile = UNIT_PROFILES[regiment.kind];
            upkeep += profile.upkeep;
            foodArmyUse += profile.foodUpkeep;
            industryArmyUse += profile.industryUpkeep;
        }
    }

    return {
        mods, provinceIncome, farmFunds, factoryFunds, infrastructureFunds,
        industryCities, industryFactory, industryInfrastructure,
        upkeep, adminActive, eligiblePopulation, occupiedProvinces, effectiveCities,
        rawGross, foodGross: foodProvinces + foodFarms,
        foodProvinces, foodFarms, totalPopulation,
        rawFactoryUse, foodArmyUse, industryArmyUse,
    };
}

/** One resource's daily flow; `factor` is the production modifier applied when an input is short. */
export interface ResourceFlow {
    gross: number;
    consumption: number;
    net: number;
    cap: number;
    shortage: boolean;
    factor: number;
}

export interface FoodFlow extends ResourceFlow {
    surplus: boolean;
    surplusBonus: number;
}

/**
 * Phase-1 output of the daily two-phase settlement. Everything here is derived
 * from the state at the start of the day; callers apply the numbers in phase 2.
 */
export interface ResourceChain {
    totals: EconomyTotals;
    rates: ResourceRates;
    raw: ResourceFlow;
    food: FoodFlow;
    /** Stability snapshot the rates were derived from (drift happens in phase 2). */
    stability: StabilitySnapshot;
    /** Raw shortage multiplier applied to the daily industry gain. */
    industryFactor: number;
    /** Site -> daily population change for core provinces of this nation. */
    populationGrowth: Map<number, number>;
    /** The exact traces folded into every rate above; the UI renders these lines. */
    modifiers: ModifierTraces;
}

function shortage(available: number, demand: number): boolean {
    return demand > 0 && available + 1e-9 < demand;
}

export function resourceChain(state: GameState, nationId: number): ResourceChain {
    const totals = economyTotals(state, nationId);
    const nation = state.nations[nationId];

    const rawConsumption = totals.rawFactoryUse;
    const foodConsumption = FOOD_PER_POPULATION * totals.totalPopulation + totals.foodArmyUse;

    const rawAvailable = nation.raw + totals.rawGross;
    const rawShort = rawAvailable > 0 && shortage(rawAvailable, rawConsumption);
    const foodShort = shortage(nation.food + totals.foodGross, foodConsumption);

    const conscription = conscriptionProfile(nation, state.day);
    // Only the food stance needs a preview; the published numbers below all
    // come from the registered traces, so rules and hover lines cannot drift.
    const previewFactor = stabilityProduction(nation);
    const foodNetPreview = totals.foodGross * previewFactor - foodConsumption;
    const surplus = !foodShort && foodNetPreview > totals.foodGross * FOOD_SURPLUS_RATIO;

    const stabilityInputs: StabilityInputs = {
        admin: totals.adminActive,
        wars: warCount(state, nationId),
        conscription: conscription.stabilityTarget,
        occupiedProvinces: totals.occupiedProvinces,
        food: foodShort ? -1 : surplus ? 1 : 0,
    };
    const foodRatio = totals.foodGross > 0 ? Math.max(0, foodNetPreview) / totals.foodGross : 0;
    const ctx: ModifierContext = {
        state, nationId, stabilityInputs,
        rawShortage: rawShort, foodShortage: foodShort, foodSurplus: surplus,
        foodFactor: Math.max(0, Math.min(1, foodRatio / POPULATION_GROWTH_FOOD_RATIO)),
    };

    const modifiers: ModifierTraces = {
        raw: applyModifiers("raw", totals.rawGross, ctx),
        food: applyModifiers("food", totals.foodGross, ctx),
        funds: applyModifiers(
            "funds",
            totals.provinceIncome + totals.farmFunds + totals.factoryFunds + totals.infrastructureFunds,
            ctx,
        ),
        industry: applyModifiers(
            "industry",
            totals.industryCities + totals.industryFactory + totals.industryInfrastructure,
            ctx,
        ),
        manpowerCap: applyModifiers("manpowerCap", totals.eligiblePopulation * ELIGIBLE_PER_POP, ctx),
        politicalPower: applyModifiers("politicalPower", 2 + totals.adminActive, ctx),
        populationGrowth: applyModifiers("populationGrowth", POPULATION_GROWTH_BASE, ctx),
        stabilityTarget: applyModifiers("stabilityTarget", STABILITY_BASE, ctx),
    };
    modifiers.manpower = applyModifiers(
        "manpower", (modifiers.manpowerCap?.value ?? 0) * MANPOWER_INTAKE_RATE, ctx,
    );

    const rawGross = modifiers.raw?.value ?? 0;
    const foodGross = modifiers.food?.value ?? 0;
    const rawNet = rawGross - rawConsumption;
    const foodNet = foodGross - foodConsumption;
    const surplusBonus = surplus ? FOOD_SURPLUS_GROWTH_BONUS : 0;
    const stability: StabilitySnapshot = {
        ...stabilityInputs, value: stabilityOf(nation),
        target: Math.max(0, Math.min(100, modifiers.stabilityTarget?.value ?? STABILITY_BASE)),
    };

    const raw: ResourceFlow = {
        gross: rawGross, consumption: rawConsumption, net: rawNet,
        cap: RESOURCE_CAPS.raw, shortage: rawShort, factor: rawShort ? RAW_SHORTAGE_INDUSTRY_FACTOR : 1,
    };
    const food: FoodFlow = {
        gross: foodGross, consumption: foodConsumption, net: foodNet,
        cap: RESOURCE_CAPS.food, shortage: foodShort, factor: foodShort ? FOOD_SHORTAGE_POPULATION_GROWTH_FACTOR : 1,
        surplus, surplusBonus,
    };

    const industryFactor = raw.shortage ? raw.factor : 1;
    const populationGrowth = new Map<number, number>();
    const growth = modifiers.populationGrowth?.value ?? 0;
    for (const province of state.provinces) {
        if (province.owner !== nationId || province.coreNation !== nationId) continue;
        if (province.population < POPULATION_MAX && growth > 0) populationGrowth.set(province.site, growth);
    }

    const fundsGross = modifiers.funds?.value ?? 0;
    const manpowerCap = modifiers.manpowerCap?.value ?? 0;
    const manpower = nation.stability === undefined ? 0 : (modifiers.manpower?.value ?? 0);
    const industry = modifiers.industry?.value ?? 0;
    const rates: ResourceRates = {
        fundsGross, upkeep: totals.upkeep, fundsNet: fundsGross - totals.upkeep, manpower, industry,
        industryFactor, industryNet: industry * industryFactor - totals.industryArmyUse,
        raw: rawNet, food: foodNet,
        politicalPower: modifiers.politicalPower?.value ?? 0,
        manpowerCap,
        industryCap: INDUSTRY_BASE_CAP + INDUSTRY_CAP_PER_CITY * totals.effectiveCities,
    };

    return { totals, rates, raw, food, stability, industryFactor, populationGrowth, modifiers };
}

export function resourceRates(state: GameState, nationId: number): ResourceRates {
    return resourceChain(state, nationId).rates;
}

/** Hover-detail breakdown: each source before policy multipliers, then the multiplier and net values. */
export interface ResourceBreakdown {
    funds: {
        provinces: number; farms: number; factories: number; infrastructure: number;
        policyMult: number; tendencyMult: number; upkeep: number; net: number;
    };
    manpower: {
        /** Recruitable share set by the conscription policy. */
        share: number;
        /** Identity-weighted population points behind the ceiling. */
        population: number;
        eligible: number;
        total: number;
        cap: number;
        stability: number;
    };
    industry: { cities: number; factories: number; infrastructure: number; policyMult: number; total: number; cap: number; net: number };
    political: { base: number; admin: number; policy: number; tendency: number; stability: number; total: number };
    stability: StabilitySnapshot;
    chain: {
        raw: ResourceFlow & { mines: number; factoryUse: number };
        food: FoodFlow & { provinces: number; farms: number; armyUse: number };
        industryFactor: number;
        industryArmyUse: number;
    };
    /** Same traces the rates were folded from; displayed instead of hand-written rows. */
    modifiers: ModifierTraces;
}

export function resourceBreakdown(state: GameState, nationId: number): ResourceBreakdown {
    const chain = resourceChain(state, nationId);
    const totals = chain.totals;
    return {
        funds: {
            provinces: totals.provinceIncome,
            farms: totals.farmFunds,
            factories: totals.factoryFunds,
            infrastructure: totals.infrastructureFunds,
            policyMult: totals.mods.fundsMult,
            tendencyMult: effectsOf(state.nations[nationId]?.tendency).fundsMult,
            upkeep: totals.upkeep,
            net: chain.rates.fundsNet,
        },
        manpower: {
            share: totals.eligiblePopulation > 0 ? chain.rates.manpowerCap / (totals.eligiblePopulation * ELIGIBLE_PER_POP) : 0,
            population: totals.eligiblePopulation,
            eligible: chain.rates.manpowerCap,
            total: chain.rates.manpower,
            cap: chain.rates.manpowerCap,
            stability: chain.stability.value,
        },
        industry: {
            cities: totals.industryCities,
            factories: totals.industryFactory,
            infrastructure: totals.industryInfrastructure,
            policyMult: totals.mods.industryMult,
            total: chain.rates.industry,
            cap: chain.rates.industryCap,
            net: chain.rates.industryNet,
        },
        political: {
            base: 2,
            admin: totals.adminActive,
            policy: totals.mods.ppModifier,
            tendency: effectsOf(state.nations[nationId]?.tendency).ppDelta,
            stability: stabilityPolitics(state.nations[nationId]),
            total: chain.rates.politicalPower,
        },
        stability: chain.stability,
        chain: {
            raw: { ...chain.raw, mines: chain.raw.gross, factoryUse: totals.rawFactoryUse },

            food: {
                ...chain.food, provinces: totals.foodProvinces,
                farms: totals.foodFarms, armyUse: totals.foodArmyUse,
            },
            industryFactor: chain.industryFactor,
            industryArmyUse: totals.industryArmyUse,
        },
        modifiers: chain.modifiers,
    };
}

export function occupationGrowth(state: GameState, province: Province, nationId: number): number {
    if (province.coreNation === nationId) return 0;
    return OCCUPATION_BASE_GROWTH * policyModifiers(state.nations[nationId], state.day).growthMult;
}

export function clampResources(nation: Nation, rates: ResourceRates): void {
    // A fixture without stability has no recruit pool; do not clamp its hand-set manpower.
    if (nation.stability !== undefined) nation.manpower = Math.min(nation.manpower, rates.manpowerCap);
    nation.industry = Math.min(nation.industry, rates.industryCap);
    nation.politicalPower = Math.min(nation.politicalPower, PP_CAP);
    nation.raw = Math.max(0, Math.min(nation.raw, RESOURCE_CAPS.raw));
    nation.food = Math.max(0, Math.min(nation.food, RESOURCE_CAPS.food));
}

export function canBuild(state: GameState, nationId: number, stateId: number, kind: StateBuildingKind): boolean {
    const region = state.states[stateId];
    const nation = state.nations[nationId];
    if (state.winner !== null || !region || !nation?.alive || !STATE_BUILDING_KINDS.includes(kind)) return false;
    if (state.provinces[region.center].owner !== nationId || !state.terrain.passable[region.center]) return false;
    const { used, limit } = stateBuildingCapacity(state, region, kind);
    if (used >= limit) return false;
    const profile = BUILDING_PROFILES[kind];
    return nation.funds >= profile.costFunds && nation.industry >= profile.costIndustry;
}

export function canBuildProvince(state: GameState, nationId: number, site: number, kind: ProvinceBuildingKind): boolean {
    const province = state.provinces[site];
    const nation = state.nations[nationId];
    if (state.winner !== null || !province || !nation?.alive || !PROVINCE_BUILDING_KINDS.includes(kind)) return false;
    if (province.owner !== nationId || !state.terrain.passable[site]) return false;
    const { used, limit } = provinceBuildingCapacity(state, province, kind);
    if (used >= limit) return false;
    // One farm or factory per province, drawing from the state's shared slots.
    const occupied = province.buildings.some((entry) => entry === "farm" || entry === "factory");
    const pendingOther = state.construction.some((order) => order.site === site &&
        (order.kind === "farm" || order.kind === "factory") && order.kind !== kind);
    if (occupied || pendingOther) return false;
    const slots = provinceSlotUsage(state, province);
    if (slots.used >= slots.limit) return false;
    const profile = BUILDING_PROFILES[kind];
    return nation.funds >= profile.costFunds && nation.industry >= profile.costIndustry;
}

export function canTrain(state: GameState, nationId: number, kind: UnitKind): boolean {
    const nation = state.nations[nationId];
    if (!nation?.alive) return false;
    const profile = UNIT_PROFILES[kind];
    return nation.funds >= profile.cost && nation.industry >= profile.industryCost && nation.manpower >= profile.manpowerCost;
}

export const REINFORCE_COST: Readonly<Record<UnitKind, { funds: number; manpower: number; industry: number }>> = {
    [UnitKind.INFANTRY]: { funds: 10, manpower: 5, industry: 0 },
    [UnitKind.TANK]: { funds: 20, manpower: 5, industry: 5 },
    [UnitKind.ARTILLERY]: { funds: 15, manpower: 4, industry: 3 },
    [UnitKind.GARRISON]: { funds: 0, manpower: 0, industry: 0 },
};

/** Supply coverage radiates from capitals and cities only; supply centres no longer exist. */
export function supplySourceRange(_state: GameState, province: Province): number {
    if (province.owner === NEUTRAL) return 0;
    const factor = occupationFactor(province, province.owner);
    return Math.max(
        province.isCapital ? SUPPLY_RANGE_CAPITAL * factor : 0,
        province.isCity ? SUPPLY_RANGE_CITY * factor : 0,
    );
}
