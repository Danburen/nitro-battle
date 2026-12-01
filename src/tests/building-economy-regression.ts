import assert from "node:assert/strict";
import test from "node:test";
import { GameEngine } from "../game/engine.ts";
import {
    buildingCount, canBuild, canBuildProvince, constructionPlan, factoryTotals,
    infrastructureLevel, infrastructureOutputMultiplier, infrastructureBuildMultiplier,
    infrastructureMoveMultiplier, infrastructureSupplyBonus, occupationGrowth,
    provinceBuildingCapacity, provinceSlotUsage, resourceRates,
    stateBuildingCapacity, stateBuildingSlots,
} from "../game/economy.ts";
import { enqueueBuild, enqueueProvinceBuild, processConstruction, setFactoryProduction } from "../game/production.ts";
import { transferState } from "../game/conquest.ts";
import { computeSupply, supplyLevel, supplyLevelForState } from "../game/supply.ts";
import { entryCost } from "../game/rules.ts";
import { stabilityProduction } from "../game/stability.ts";
import {
    GARRISON_RECOVERY_PER_FORT, GARRISON_RECOVERY_RATE, garrisonArmiesOf, garrisonCapacity,
    garrisonRecoveryRate, refreshGarrisonCapacity, reinforcementChance,
} from "../game/battle.ts";
import { REINFORCE_CHANCE_PER_SUPPLY } from "../game/types/battle.ts";
import { generateWorld } from "../game/generator/index.ts";
import { BUILDING_PROFILES, INFRASTRUCTURE_MAX, PROVINCE_BUILDING_KINDS, STATE_BUILDING_KINDS } from "../game/types/building.ts";
import { CONSCRIPTION_POLICIES, DEFAULT_POLICIES } from "../game/types/policy.ts";
import { UnitKind } from "../game/types/unit.ts";
import type { BuildingKind } from "../game/types/building.ts";
import type { Army } from "../game/types/organization.ts";
import type { GameState } from "../game/types/state.ts";
import { lineState } from "./fixture.ts";

function near(actual: number, expected: number, epsilon = 1e-6): void {
    assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
}

/** Small deterministic line map; real engine commands, no renderer or DOM. */
function fixture(sizes = [16, 16], owners = [0, 1]): GameState {
    return lineState({ sizes, owners });
}

function engine(state = fixture()): GameEngine {
    const result = new GameEngine(state);
    result.controllers.length = 0;
    return result;
}

test("scoped building kinds and exact costs", () => {
    assert.deepEqual(STATE_BUILDING_KINDS, ["fort", "infrastructure", "admin"]);
    assert.deepEqual(PROVINCE_BUILDING_KINDS, ["farm", "factory"]);
    assert.equal(BUILDING_PROFILES.fort.glyph.length > 0, true);
    const costs: Record<BuildingKind, readonly [number, number, number]> = {
        fort: [120, 15, 8], infrastructure: [80, 15, 5], admin: [100, 15, 6],
        farm: [80, 15, 4], factory: [180, 30, 8],
    };
    for (const kind of [...STATE_BUILDING_KINDS, ...PROVINCE_BUILDING_KINDS]) {
        const profile = BUILDING_PROFILES[kind];
        assert.deepEqual([profile.costFunds, profile.costIndustry, profile.constructionPoints], costs[kind]);
        assert.equal(profile.scope, kind === "farm" || kind === "factory" ? "province" : "state");
        assert.match(profile.icon, /^building-[a-z-]+$/u);
        assert.ok(!/\p{Extended_Pictographic}/u.test(profile.glyph));
        assert.ok(!("turns" in profile));
    }
});

test("L0/L8 coefficients, center ownership, target movement cost", () => {
    near(infrastructureOutputMultiplier(0), 0.8);
    near(infrastructureBuildMultiplier(0), 0.8);
    near(infrastructureMoveMultiplier(0), 1);
    near(infrastructureSupplyBonus(0), 0);
    near(infrastructureOutputMultiplier(INFRASTRUCTURE_MAX), 1.2);
    near(infrastructureBuildMultiplier(INFRASTRUCTURE_MAX), 1.2);
    near(infrastructureMoveMultiplier(INFRASTRUCTURE_MAX), 0.6);
    near(infrastructureSupplyBonus(INFRASTRUCTURE_MAX), 0.2);
    near(infrastructureOutputMultiplier(NaN), 0.8);
    near(infrastructureMoveMultiplier(99), 0.6);
    const state = fixture();
    state.states[0].infrastructure = INFRASTRUCTURE_MAX;
    near(entryCost(state, 1), 0.6);
    state.provinces[1].owner = 1;
    assert.equal(infrastructureLevel(state, 1), 0);
    near(entryCost(state, 1), 1);
    state.terrain.terrainCost[1] = 2;
    near(entryCost(state, 1), 2);
});

test("state farms/admin and shared slots feed center-based resource yields", () => {
    const state = fixture();
    const region = state.states[0];
    const economyFactor = stabilityProduction(state.nations[0]);
    const fundsPolicy = CONSCRIPTION_POLICIES[DEFAULT_POLICIES.conscription].fundsMult * economyFactor;
    const base = resourceRates(state, 0);
    region.prodFactories = 1;
    let rates = resourceRates(state, 0);
    near(rates.fundsGross - base.fundsGross, 1.6 * fundsPolicy);
    near(rates.industry - base.industry, 1.6 * economyFactor);
    region.infrastructure = INFRASTRUCTURE_MAX;
    rates = resourceRates(state, 0);
    near(rates.industry - base.industry, 2.4 * economyFactor);
    near(rates.fundsGross - base.fundsGross, 2.4 * fundsPolicy);
    state.provinces[0].buildings.push("farm");
    state.provinces[1].buildings.push("farm");
    region.buildings.push("admin");
    const built = resourceRates(state, 0);
    near(built.manpower - rates.manpower, 0);
    near(built.fundsGross - rates.fundsGross, 4 * fundsPolicy);
    assert.equal(built.politicalPower, 2.55);
    assert.equal(buildingCount(region, "admin"), 1);
    assert.equal(state.provinces.filter((province) => province.buildings.includes("farm")).length, 2);
    assert.deepEqual(provinceSlotUsage(state, state.provinces[0]), { used: 2, limit: 20 });
    state.provinces[0].coreNation = 1;
    state.provinces[0].occupation = 49;
    assert.equal(resourceRates(state, 0).politicalPower, 1.7);
    assert.equal(occupationGrowth(state, state.provinces[0], 0), 4);
    state.provinces[0].occupation = 50;
    assert.equal(resourceRates(state, 0).politicalPower, 2.55);
    state.provinces[0].coreNation = 0;
    state.provinces[0].occupation = 0;
    assert.equal(resourceRates(state, 0).politicalPower, 2.55);
});

test("national production clamp prefers high infrastructure, never edits enemies", () => {
    const core = engine(fixture([8, 8, 8, 8], [0, 0, 0, 1]));
    const state = core.state;
    for (const region of state.states) region.factories = 3;
    state.states[1].infrastructure = state.states[2].infrastructure = INFRASTRUCTURE_MAX;
    assert.ok(core.setFactoryProduction(4.4));
    assert.deepEqual(state.states.map((s) => s.prodFactories), [0, 3, 1, 0]);
    assert.ok(core.setFactoryProduction(2.6));
    assert.deepEqual(state.states.map((s) => s.prodFactories), [0, 3, 0, 0]);
    for (const value of [NaN, Infinity, -Infinity]) assert.equal(core.setFactoryProduction(value), false);
    assert.equal(setFactoryProduction(core, 99, 1), false);
    assert.ok(core.setFactoryProduction(999));
    assert.deepEqual(state.states.map((s) => s.prodFactories), [3, 3, 3, 0]);
    assert.ok(core.setFactoryProduction(-5));
    assert.equal(factoryTotals(state, 0).prod, 0);
    assert.ok(setFactoryProduction(core, 1, 2));
    assert.deepEqual(state.states.map((s) => s.prodFactories), [0, 0, 0, 2]);
    state.winner = 0;
    assert.equal(core.setFactoryProduction(5), false);
});

for (const idle of [0, 1, 5, 6, 11]) {
    test(`allocation and waiting ETA with ${idle} idle factories`, () => {
        const core = engine();
        core.state.states[0].factories = idle;
        for (let site = 0; site < 3; site++) assert.ok(core.queueProvinceBuild(site, "farm"));
        const expected = [Math.min(5, idle), Math.max(0, Math.min(5, idle - 5)), Math.max(0, idle - 10)];
        const plan = constructionPlan(core.state, 0);
        assert.deepEqual(plan.map((p) => p.factories), expected);
        plan.forEach((entry, i) => near(entry.pointsPerTurn, expected[i] * 0.32));
        const etas = new Map<number, (number | null)[]>([[0, [null, null, null]], [1, [13, 26, 39]],
            [5, [3, 6, 9]], [6, [3, 5, 8]], [11, [3, 3, 5]]]);
        assert.deepEqual(plan.map((p) => p.eta), etas.get(idle));
        const finished = new Map<number, number>();
        let turn = 0;
        core.subscribe((event) => {
            if (event.type === "build") {
                const activeIds = new Set(core.state.construction.map((o) => o.id));
                for (const item of plan) if (!activeIds.has(item.orderId) && !finished.has(item.orderId)) finished.set(item.orderId, turn);
            }
        });
        if (idle === 0) {
            for (turn = 1; turn <= 5; turn++) processConstruction(core);
            assert.ok(core.state.construction.every((o) => o.remainingPoints === 4));
        } else {
            for (turn = 1; core.state.construction.length && turn <= 50; turn++) processConstruction(core);
            assert.deepEqual(plan.map((p) => finished.get(p.orderId)), plan.map((p) => p.eta));
        }
    });
}

test("source-weighted allocation and virtual hover plan do not mutate state", () => {
    const core = engine(fixture([10, 10, 10], [0, 0, 1]));
    core.state.states[0].factories = core.state.states[1].factories = 4;
    core.state.states[1].infrastructure = INFRASTRUCTURE_MAX;
    assert.ok(core.queueProvinceBuild(0, "farm"));
    assert.ok(core.queueProvinceBuild(10, "farm"));
    const before = JSON.stringify(core.state);
    const plan = constructionPlan(core.state, 0);
    near(plan[0].pointsPerTurn, (4 * 0.4 + 0.6) * 0.8);
    near(plan[1].pointsPerTurn, 3 * 0.6 * 1.2);
    assert.deepEqual(plan.map((p) => p.factories), [5, 3]);
    const virtual = { ...core.state, construction: [...core.state.construction.map((o) => ({ ...o })),
        { ...core.state.construction[0], id: 999, remainingPoints: 30 }] };
    assert.ok(constructionPlan(virtual, 0).at(-1)!.eta! > 0);
    assert.equal(JSON.stringify(core.state), before);
});

test("reorder changes only player slots and preserves enemy indices", () => {
    const core = engine();
    core.state.states[0].factories = 5;
    assert.ok(core.queueBuild(0, "fort"));
    assert.ok(enqueueBuild(core, 1, 1, "fort"));
    assert.ok(core.queueBuild(0, "fort"));
    assert.ok(enqueueBuild(core, 1, 1, "fort"));
    assert.ok(core.queueBuild(0, "fort"));
    const enemy = constructionPlan(core.state, 1);
    assert.ok(core.reorderConstruction(5, 1));
    assert.deepEqual(core.state.construction.map((o) => o.id), [5, 2, 1, 4, 3]);
    assert.equal(constructionPlan(core.state, 0)[0].orderId, 5);
    assert.equal(constructionPlan(core.state, 0)[0].factories, 5);
    assert.deepEqual(constructionPlan(core.state, 1), enemy);
    assert.equal(core.reorderConstruction(2, 1), false);
    assert.equal(core.reorderConstruction(1, 2), false);
    assert.equal(core.reorderConstruction(99, null), false);
    assert.equal(core.reorderConstruction(5, 5), false);
    assert.ok(core.reorderConstruction(5, null));
    assert.deepEqual(core.state.construction.map((o) => o.id), [1, 2, 3, 4, 5]);
    core.state.winner = 1;
    assert.equal(core.reorderConstruction(5, 1), false);
});

for (const kind of ["factory", "infrastructure"] as const) {
    test(`${kind} completion cannot boost work in its completion turn`, () => {
        const core = engine();
        core.state.states[0].factories = 6;
        if (kind === "factory") assert.ok(core.queueProvinceBuild(0, "factory"));
        else assert.ok(core.queueBuild(0, kind));
        assert.ok(core.queueProvinceBuild(1, "farm"));
        core.state.construction[0].remainingPoints = 0.01;
        const second = core.state.construction[1];
        processConstruction(core);
        near(second.remainingPoints, 4 - 0.32);
        assert.equal(core.state.construction.length, 1);
        assert.equal(core.state.states[0].prodFactories, 0);
        const next = constructionPlan(core.state, 0)[0];
        near(next.pointsPerTurn, kind === "factory" ? 1.6 : 5 * 0.5 * 0.85 * 0.85);
    });
}

test("ETA freezes future factories/upgrades and workers never spill over the same turn", () => {
    for (const kind of ["factory", "infrastructure"] as const) {
        const core = engine();
        if (kind === "factory") assert.ok(core.queueProvinceBuild(0, "factory"));
        else assert.ok(core.queueBuild(0, kind));
        assert.ok(core.queueProvinceBuild(1, "farm"));
        core.state.construction[0].remainingPoints = 0.01;
        core.state.construction[1].remainingPoints = 0.66;
        assert.deepEqual(constructionPlan(core.state, 0).map((p) => p.eta), [1, 4]);
        processConstruction(core);
        assert.equal(core.state.construction.length, 1);
        near(core.state.construction[0].remainingPoints, 0.66);
        processConstruction(core);
        near(core.state.construction[0].remainingPoints, kind === "factory" ? 0.02 : 0.66 - 5 * 0.5 * 0.85 * 0.85 / 5);
        processConstruction(core);
        assert.equal(core.state.construction.length, 0);
    }
});

test("all nations snapshot assignments before completion and batch events", () => {
    const core = engine();
    core.state.states.forEach((region) => { region.factories = 6; });
    for (const nation of [0, 1]) {
        const stateId = nation;
        const center = core.state.states[stateId].center;
        assert.ok(enqueueBuild(core, nation, stateId, "infrastructure"));
        assert.ok(enqueueProvinceBuild(core, nation, center, "farm"));
        core.state.construction.at(-2)!.remainingPoints = 0.01;
    }
    let events = 0;
    core.subscribe((event) => {
        if (event.type !== "build") return;
        events++;
        assert.ok(core.state.states.every((region) => region.infrastructure === 1));
    });
    processConstruction(core);
    assert.equal(events, 2);
    core.state.construction.forEach((order) => near(order.remainingPoints, 3.68));
    assert.ok(core.state.supplyDirty);
});

test("separate caps include all pending orders, cancellation refunds exact halves", () => {
    const core = engine(fixture([2, 2]));
    const state = core.state;
    const fortLimit = stateBuildingCapacity(state, state.states[0], "fort").limit;
    for (let i = 0; i < fortLimit; i++) assert.ok(core.queueBuild(0, "fort"));
    assert.equal(core.queueBuild(0, "fort"), false);
    assert.ok(core.queueBuild(0, "admin"));
    assert.equal(core.queueBuild(0, "admin"), false);
    for (let i = 0; i < INFRASTRUCTURE_MAX; i++) assert.ok(core.queueBuild(0, "infrastructure"));
    assert.equal(core.queueBuild(0, "infrastructure"), false);
    assert.ok(core.queueProvinceBuild(0, "farm"));
    assert.ok(core.queueProvinceBuild(1, "factory"));
    assert.equal(core.queueProvinceBuild(0, "farm"), false);
    assert.equal(core.queueProvinceBuild(0, "factory"), false);
    assert.equal(core.queueProvinceBuild(1, "farm"), false);
    assert.equal(core.queueBuild(1, "fort"), false);
    assert.ok(enqueueBuild(core, 1, 1, "fort"));
    assert.equal(core.queueBuild(0, "farm" as never), false);
    assert.equal(core.queueProvinceBuild(0, "fort" as never), false);
    assert.equal(core.queueBuild(99, "fort"), false);
    assert.equal(core.queueProvinceBuild(99, "farm"), false);
    const order = state.construction.find((o) => o.kind === "farm")!;
    const { funds, industry } = state.nations[0];
    assert.ok(core.cancelBuild(order.id));
    near(state.nations[0].funds, funds + 40);
    near(state.nations[0].industry, industry + 7.5);
    assert.ok(core.queueProvinceBuild(0, "factory"));
    assert.equal(core.cancelBuild(order.id), false);
    const enemyOrder = state.construction.find((o) => o.nation === 1)!;
    assert.ok(enemyOrder);
    assert.equal(core.cancelBuild(enemyOrder.id), false);
    state.winner = 0;
    assert.equal(core.cancelBuild(state.construction[0].id), false);
    assert.equal(canBuild(state, 0, 0, "fort"), false);
    assert.equal(canBuildProvince(state, 0, 0, "farm"), false);
});

test("province slots are shared by farms/factories and reserve pending orders", () => {
    const core = engine(fixture([3, 3]));
    const state = core.state;
    const province = state.provinces[1];
    state.provinces[5].owner = -1;
    assert.deepEqual(provinceBuildingCapacity(state, province, "farm"), { built: 0, pending: 0, used: 0, limit: 1 });
    assert.deepEqual(provinceSlotUsage(state, province), { used: 0, limit: 3 });
    assert.ok(canBuildProvince(state, 0, province.site, "farm"));
    assert.ok(core.queueProvinceBuild(province.site, "farm"));
    assert.deepEqual(provinceBuildingCapacity(state, province, "farm"), { built: 0, pending: 1, used: 1, limit: 1 });
    assert.deepEqual(provinceSlotUsage(state, province), { used: 1, limit: 3 });
    assert.equal(core.queueProvinceBuild(province.site, "farm"), false);
    assert.equal(core.queueProvinceBuild(province.site, "factory"), false);
    assert.equal(canBuildProvince(state, 0, province.site, "factory"), false);
    assert.equal(core.queueProvinceBuild(3, "farm"), false);
    assert.equal(core.queueProvinceBuild(5, "farm"), false);
    state.provinces[3].owner = 0;
    state.terrain.passable[3] = 0;
    assert.equal(core.queueProvinceBuild(3, "farm"), false);
    assert.ok(core.queueProvinceBuild(0, "farm"));
    assert.ok(core.queueProvinceBuild(2, "factory"));
    assert.deepEqual(provinceSlotUsage(state, province), { used: 3, limit: 3 });
    assert.equal(core.queueProvinceBuild(province.site, "factory"), false);
    assert.ok(core.cancelBuild(state.construction[0].id));
    assert.deepEqual(provinceSlotUsage(state, province), { used: 2, limit: 3 });
    assert.ok(canBuildProvince(state, 0, province.site, "factory"));
    state.nations[0].funds = 0;
    assert.equal(core.queueProvinceBuild(province.site, "factory"), false);
    assert.equal(provinceBuildingCapacity(state, province, "factory").used, 0);
    state.nations[0].funds = 10000;
    province.buildings.push("factory");
    assert.deepEqual(provinceBuildingCapacity(state, province, "factory"), { built: 1, pending: 0, used: 1, limit: 1 });
    assert.equal(canBuildProvince(state, 0, province.site, "farm"), false);
    assert.deepEqual(provinceSlotUsage(state, province), { used: 3, limit: 3 });
});

test("completion respects state/province scope, shared slots, garrison and supply invalidation", () => {
    const core = engine(fixture([2, 2]));
    const state = core.state;
    const region = state.states[0];
    const beforeCapacity = garrisonCapacity(state, region);
    state.provinces[2].owner = state.provinces[3].owner = 0;
    assert.ok(core.queueProvinceBuild(0, "factory"));
    assert.ok(core.queueProvinceBuild(1, "farm"));
    assert.ok(core.queueBuild(0, "admin"));
    assert.ok(core.queueBuild(0, "fort"));
    for (let i = 0; i < INFRASTRUCTURE_MAX; i++) assert.ok(core.queueBuild(0, "infrastructure"));
    assert.ok(core.queueProvinceBuild(2, "farm"));
    assert.ok(core.queueProvinceBuild(3, "factory"));
    for (let i = 0; i < 250 && state.construction.length; i++) processConstruction(core);
    assert.equal(state.construction.length, 0);
    assert.deepEqual(state.provinces[0].buildings, ["factory"]);
    assert.deepEqual(state.provinces[1].buildings, ["farm"]);
    assert.deepEqual(state.provinces[2].buildings, ["farm"]);
    assert.deepEqual(state.provinces[3].buildings, ["factory"]);
    assert.deepEqual(region.buildings, ["admin", "fort"]);
    assert.equal(region.factories, 2);
    assert.equal(region.infrastructure, INFRASTRUCTURE_MAX);
    assert.equal(state.states[1].factories, 2);
    refreshGarrisonCapacity(state, region);
    assert.equal(region.garrisonMax, garrisonCapacity(state, region));
    assert.equal(region.garrisonMax, 10);
    assert.equal(region.garrisonMax, beforeCapacity);
    assert.ok(state.supplyDirty);
});

test("whole-state capture transfers roads/factories, keeps province buildings, refunds interrupted orders", () => {
    const core = engine(fixture([4, 4]));
    const state = core.state;
    state.states[0].infrastructure = INFRASTRUCTURE_MAX;
    state.states[0].prodFactories = 1;
    state.states[0].buildings.push("admin");
    state.provinces[1].buildings.push("factory");
    assert.ok(core.queueProvinceBuild(0, "farm"));
    const before = { ...state.nations[0] };
    assert.ok(transferState(core, 0, 1, 0));
    assert.equal(infrastructureLevel(state, 1), INFRASTRUCTURE_MAX);
    assert.equal(factoryTotals(state, 0).total, 0);
    assert.equal(factoryTotals(state, 1).total, 2);
    assert.deepEqual(state.provinces[1].buildings, ["factory"]);
    assert.deepEqual(state.states[0].buildings, ["admin"]);
    assert.equal(state.states[0].garrison, 0);
    assert.equal(state.states[0].garrisonMax, garrisonCapacity(state, state.states[0]));
    assert.equal(state.construction.length, 0);
    near(state.nations[0].funds - before.funds, 40);
    near(state.nations[0].industry - before.industry, 7.5);
    assert.ok(state.supplyDirty);
    assert.ok(resourceRates(state, 1).industry > 0);
    assert.ok(transferState(core, 0, 0, 1));
    assert.deepEqual(state.states[0].provinces.map((site) => state.provinces[site].owner), [0, 0, 0, 0]);
    assert.ok(state.states[0].provinces.every((site) => state.provinces[site].legalOwner === 0));
    assert.equal(factoryTotals(state, 0).total, 1);
    assert.equal(factoryTotals(state, 1).total, 1);
    near(state.nations[0].funds - before.funds, 40);
});

test("supply radiates from capital/city with terrain falloff and infrastructure bonus", () => {
    const state = fixture([20], [0]);
    let supply = computeSupply(state);
    assert.deepEqual(supply.sources, [0]);
    near(supply.level[0], 1);
    near(supply.level[4], 1 - 4 / 14);
    near(supply.level[8], 1 - 8 / 14);
    near(supply.distance[8], 8 / 14);
    near(supply.distance[9], 9 / 14);
    state.states[0].infrastructure = INFRASTRUCTURE_MAX;
    supply = computeSupply(state);
    near(supply.level[0], 1);
    near(supply.level[4], 1 - 4 / 14 + 0.2);
    near(supplyLevel(state, 0), 1);
    near(supplyLevelForState(state, 0), 1);
    state.terrain.terrainCost[1] = 3;
    state.supplyDirty = true;
    near(supplyLevel(state, 4), 1 - 6 / 14 + 0.2);
});

test("overlapping capital/city sources use the maximum coverage", () => {
    const state = fixture([20], [0]);
    const solo = computeSupply(state).level[4];
    state.provinces[8].isCity = true;
    const supply = computeSupply(state);
    assert.deepEqual(supply.sources, [0, 8]);
    near(supply.level[4], solo);
    state.provinces[4].isCity = true;
    near(computeSupply(state).level[4], 1);
    assert.deepEqual(computeSupply(state).sources, [0, 4, 8]);
});

test("supply never crosses enemy/water and occupied sources have shorter range", () => {
    for (const barrier of ["enemy", "water"] as const) {
        const state = fixture([20], [0]);
        if (barrier === "enemy") state.provinces[1].owner = 1;
        else state.terrain.passable[1] = 0;
        near(computeSupply(state).level[2], 0);
        assert.equal(computeSupply(state).distance[2], 2);
    }
    const state = fixture([20], [0]);
    state.provinces[0].coreNation = 1;
    state.provinces[0].occupation = 49;
    const occupied = computeSupply(state);
    assert.deepEqual(occupied.sources, [0]);
    near(occupied.level[1], 1 - 1 / (14 * (0.25 + 0.75 * 0.49)));
    state.provinces[0].occupation = 50;
    const integrated = computeSupply(state);
    assert.deepEqual(integrated.sources, [0]);
    near(integrated.level[1], 1 - 1 / (14 * (0.25 + 0.75 * 0.5)));
    state.provinces[0].occupation = 0;
    state.provinces[0].coreNation = 0;
    near(computeSupply(state).level[0], 1);
});

test("daily settlement refreshes supply after occupation and weather change", () => {
    const core = engine(fixture([20], [0]));
    const state = core.state;
    state.provinces[0].coreNation = 1;
    state.provinces[0].occupation = 49;
    near(supplyLevel(state, 1), 1 - 1 / (14 * (0.25 + 0.75 * 0.49)));
    state.terrain.updateWeather = () => { state.terrain.terrainCost[1] = 2; };
    core.endTurn();
    assert.equal(state.provinces[0].occupation, 53);
    near(supplyLevel(state, 1), 1 - 2 / (14 * (0.25 + 0.75 * 0.53)));
    assert.equal(state.supplyDirty, false);
});

test("near short-range city cannot suppress farther capital traversal", () => {
    const state = fixture([20], [0]);
    state.provinces[0].isCapital = true;
    state.provinces[2].isCity = true;
    state.provinces[2].coreNation = 1;
    state.provinces[2].occupation = 0;
    const supply = computeSupply(state);
    near(supply.level[10], 1 - 10 / 14);
    near(supply.distance[10], 10 / 14);
    near(supply.level[2], 1);
    state.provinces[0].isCapital = false;
    state.provinces[0].isCity = true;
    near(computeSupply(state).level[5], 0.5);
});

test("fort raises garrison recovery but not capacity, and garrisons are state-bound units", () => {
    const core = engine();
    const state = core.state;
    const region = state.states[0];
    const before = garrisonCapacity(state, region);
    const garrison = garrisonArmiesOf(state, region.id);
    assert.ok(garrison.length > 0);
    assert.ok(garrison.every((unit) => unit.boundState === region.id));
    assert.ok(garrison.every((unit) => unit.regiments.every((regiment) => regiment.kind === UnitKind.GARRISON)));
    region.buildings.push("fort");
    refreshGarrisonCapacity(state, region);
    assert.equal(region.garrisonMax, before);
    assert.equal(garrisonRecoveryRate(region), GARRISON_RECOVERY_RATE + GARRISON_RECOVERY_PER_FORT);
    assert.equal(garrisonRecoveryRate(state.states[1]), GARRISON_RECOVERY_RATE);
    for (const target of [region, state.states[1]]) {
        for (const unit of garrisonArmiesOf(state, target.id)) {
            for (const regiment of unit.regiments) regiment.hp = 0;
        }
        refreshGarrisonCapacity(state, target);
    }
    core.endTurn();
    assert.equal(region.garrison, Math.ceil(region.garrisonMax * garrisonRecoveryRate(region)));
    assert.equal(state.states[1].garrison, Math.ceil(state.states[1].garrisonMax * garrisonRecoveryRate(state.states[1])));
    region.buildings.length = 0;
    refreshGarrisonCapacity(state, region);
    assert.equal(region.garrisonMax, before);
});

test("supply only raises reinforcement chance monotonically", () => {
    const army: Army = {
        id: 1, nation: 0, name: "Test", stateId: 0, org: 80,
        regiments: [{ id: 1, kind: UnitKind.INFANTRY, hp: 10 }],
    };
    const chances = [0, 0.25, 0.5, 1].map((supply) => reinforcementChance(army, supply));
    assert.ok(chances.every((chance, i) => i === 0 || chance >= chances[i - 1]));
    near(chances.at(-1)! - chances[0], REINFORCE_CHANCE_PER_SUPPLY);
    assert.equal(reinforcementChance(army, -1), chances[0]);
    assert.equal(reinforcementChance(army, 2), chances.at(-1));
    const state = fixture([20], [0]);
    const low = supplyLevel(state, 5);
    state.states[0].infrastructure = INFRASTRUCTURE_MAX;
    state.supplyDirty = true;
    const high = supplyLevel(state, 5);
    assert.ok(high > low);
    near(high - low, 0.2);
});

test("ETA event simulation handles billion-turn horizons without per-turn loops", () => {
    const state = fixture([1000], [0]);
    for (let id = 1; id <= 1000; id++) state.construction.push({
        id, nation: 0, site: 0, kind: "farm", remainingPoints: 320000,
        paidFunds: 80, paidIndustry: 15,
    });
    const start = performance.now();
    const plan = constructionPlan(state, 0);
    assert.equal(plan.at(-1)!.eta, 1_000_000_000);
    assert.ok(performance.now() - start < 5000, "ETA should jump completion events, not simulate turns");
});

test("seeded worlds start with capped provinces, capital admin, infra1 and national idle", () => {
    for (const seed of [42, 12345]) {
        const state = generateWorld({ seed, mapSize: "small", nationCount: 4 });
        for (const region of state.states) {
            assert.ok(region.factories <= region.provinces.length);
            assert.equal(region.infrastructure, 1);
            assert.ok(!("buildingSlots" in region) && !("factorySlots" in region));
            const usage = provinceSlotUsage(state, state.provinces[region.center]);
            assert.ok(usage.used <= usage.limit);
        }
        for (const province of state.provinces) {
            assert.ok(province.buildings.every((kind) => kind === "farm" || kind === "factory"));
            assert.ok(province.buildings.filter((kind) => kind === "farm").length <= 1);
            assert.ok(province.buildings.filter((kind) => kind === "factory").length <= 1);
            assert.ok(!("infrastructure" in province));
        }
        for (const nation of state.nations) {
            const totals = factoryTotals(state, nation.id);
            assert.ok(totals.total >= 1);
            assert.equal(totals.idle, Math.max(1, Math.ceil(totals.total / 3)));
            const capitalState = state.states[state.provinces[nation.capital].stateId];
            assert.equal(capitalState.center, nation.capital);
            assert.ok(capitalState.buildings.includes("admin"));
        }
    }
});

test("standard 1500-cell world completes construction across 24 real AI turns", () => {
    const core = GameEngine.create(2026, "standard", 4);
    let completed = 0;
    core.subscribe((event) => { if (event.type === "build") completed++; });
    for (let turn = 0; turn < 24 && core.state.winner === null; turn++) {
        core.endTurn();
        for (const region of core.state.states) {
            assert.ok(region.factories <= stateBuildingSlots(region));
            assert.ok(region.prodFactories >= 0 && region.prodFactories <= region.factories);
            assert.ok(region.infrastructure <= INFRASTRUCTURE_MAX);
        }
    }
    assert.equal(core.state.provinces.length, 1500);
    assert.equal(core.state.day, 25);
    assert.ok(completed > 0);
});

test("AI runs 40 turns, restores idle workers from all-production, completes its own queue", () => {
    const state = fixture([16, 16]);
    state.states[1].factories = 3;
    state.states[1].prodFactories = 3;
    const core = new GameEngine(state);
    assert.ok(enqueueProvinceBuild(core, 1, state.states[1].center, "factory"));
    let completions = 0;
    core.subscribe((event) => { if (event.type === "build" && event.nationId === 1) completions++; });
    for (let i = 0; i < 40; i++) {
        core.endTurn();
        const totals = factoryTotals(state, 1);
        if (state.construction.some((order) => order.nation === 1) && totals.total > 0) assert.ok(totals.idle >= 1);
        for (const region of state.states) {
            assert.ok(region.prodFactories >= 0 && region.prodFactories <= region.factories);
            assert.ok(region.factories <= stateBuildingSlots(region));
            assert.ok(region.infrastructure <= INFRASTRUCTURE_MAX);
        }
        state.nations.forEach((nation) => {
            assert.ok(Number.isFinite(nation.funds) && Number.isFinite(nation.industry));
        });
    }
    assert.equal(state.day, 41);
    assert.ok(completions >= 2, `AI completed only ${completions} orders`);
});
