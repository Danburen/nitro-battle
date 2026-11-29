import assert from "node:assert/strict";
import test from "node:test";
import { GameEngine } from "../game/engine.ts";
import {
    advancePolicySwitches,
    cancelPolicySwitch,
    categoryModifiers,
    policyModifiers,
    policySwitchUpkeep,
    policyTransitionProgress,
    startPolicySwitch,
    tickPolicyUpkeep,
} from "../game/policy.ts";
import {
    CONSCRIPTION_POLICIES, DEFAULT_POLICIES, POLICY_SWITCH_COST, POLICY_SWITCH_DAYS, POLICY_SWITCH_UPKEEP,
} from "../game/types/policy.ts";
import type { GameState } from "../game/types/state.ts";
import { lineState } from "./fixture.ts";

function near(actual: number, expected: number, epsilon = 1e-6): void {
    assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
}

/** Two-nation line map; the policy module only needs state, log and emit. */
function fixture(politicalPower = 20): GameState {
    return lineState({
        sizes: [2, 2], owners: [0, 1], seed: 7, garrison: 10,
        funds: 1000, industry: 100, manpower: 1000, politicalPower,
    });
}

function engine(politicalPower = 20): GameEngine {
    const result = new GameEngine(fixture(politicalPower));
    result.controllers.length = 0;
    return result;
}

test("starting a switch pays the upfront cost and records the transition", () => {
    const core = engine();
    const nation = core.state.nations[0];

    assert.equal(startPolicySwitch(core, "economy", "balanced"), false);
    assert.equal(startPolicySwitch(core, "economy", "bogus"), false);
    assert.equal(nation.politicalPower, 20);

    assert.equal(startPolicySwitch(core, "economy", "market"), true);
    assert.equal(nation.politicalPower, 20 - POLICY_SWITCH_COST);
    assert.equal(nation.policies.economy, "balanced");
    const transition = nation.policyTransitions?.economy;
    assert.ok(transition);
    assert.deepEqual(
        [transition.category, transition.from, transition.to, transition.startedDay, transition.readyDay, transition.upkeepSpent],
        ["economy", "balanced", "market", 1, 1 + POLICY_SWITCH_DAYS, 0],
    );
    assert.equal(core.state.log.at(-1)?.tone, "system");

    assert.equal(startPolicySwitch(core, "economy", "planned"), false);
    assert.equal(nation.politicalPower, 20 - POLICY_SWITCH_COST);

    const poor = engine(POLICY_SWITCH_COST - 1);
    assert.equal(startPolicySwitch(poor, "economy", "market"), false);
    assert.equal(poor.state.nations[0].politicalPower, POLICY_SWITCH_COST - 1);
    assert.equal(poor.state.nations[0].policyTransitions?.economy, undefined);
});

test("live modifiers ramp each turn and the policy commits when the ramp ends", () => {
    const core = engine();
    const state = core.state;
    const nation = state.nations[0];
    assert.equal(startPolicySwitch(core, "economy", "market"), true);

    const fundsAt = (day: number): number => {
        state.day = day;
        return categoryModifiers(nation, "economy", day).fundsMult;
    };
    const transition = nation.policyTransitions?.economy;
    assert.ok(transition);
    near(policyTransitionProgress(transition, 1), 0);
    near(fundsAt(1), 1);
    near(fundsAt(2), 1 + (1.2 - 1) / POLICY_SWITCH_DAYS);
    near(fundsAt(3), 1 + 2 * (1.2 - 1) / POLICY_SWITCH_DAYS);
    const conscriptionFunds = CONSCRIPTION_POLICIES[DEFAULT_POLICIES.conscription].fundsMult;
    near(policyModifiers(nation, 2).fundsMult, conscriptionFunds * (1 + (1.2 - 1) / POLICY_SWITCH_DAYS));

    state.day = 3;
    advancePolicySwitches(core);
    assert.equal(nation.policies.economy, "balanced");
    assert.ok(nation.policyTransitions?.economy);

    near(fundsAt(1 + POLICY_SWITCH_DAYS), 1.2);
    state.day = 1 + POLICY_SWITCH_DAYS;
    advancePolicySwitches(core);
    assert.equal(nation.policies.economy, "market");
    assert.equal(nation.policyTransitions?.economy, undefined);
    near(categoryModifiers(nation, "economy", state.day).fundsMult, 1.2);
    assert.match(state.log.at(-1)?.text ?? "", /经济政策生效/);
});

test("cancelling reverts to the committed policy without refunding spent points", () => {
    const core = engine();
    const state = core.state;
    const nation = state.nations[0];
    assert.equal(startPolicySwitch(core, "occupation", "harsh"), true);
    state.day = 2;
    assert.equal(tickPolicyUpkeep(core), undefined);
    const spent = nation.politicalPower;

    assert.equal(cancelPolicySwitch(core, "occupation"), true);
    assert.equal(nation.politicalPower, spent);
    assert.equal(nation.policies.occupation, "balanced");
    assert.equal(nation.policyTransitions?.occupation, undefined);
    assert.equal(cancelPolicySwitch(core, "occupation"), false);

    state.day = 10;
    advancePolicySwitches(core);
    assert.equal(nation.policies.occupation, "balanced");
});

test("daily upkeep charges only while ramping and never below zero", () => {
    const core = engine();
    const state = core.state;
    const nation = state.nations[0];
    assert.equal(startPolicySwitch(core, "conscription", "total"), true);
    assert.equal(startPolicySwitch(core, "economy", "market"), true);
    assert.equal(nation.politicalPower, 20 - 2 * POLICY_SWITCH_COST);
    assert.equal(policySwitchUpkeep(nation), 2 * POLICY_SWITCH_UPKEEP);

    state.day = 2;
    tickPolicyUpkeep(core);
    assert.equal(nation.politicalPower, 0);
    assert.equal(nation.policyTransitions?.conscription?.upkeepSpent, POLICY_SWITCH_UPKEEP);
    assert.equal(nation.policyTransitions?.economy?.upkeepSpent, 1);

    state.day = 1 + POLICY_SWITCH_DAYS;
    const done = nation.politicalPower;
    tickPolicyUpkeep(core);
    assert.equal(nation.politicalPower, done);

    const poor = engine(POLICY_SWITCH_COST + 1);
    assert.equal(startPolicySwitch(poor, "economy", "market"), true);
    poor.state.day = 2;
    tickPolicyUpkeep(poor);
    assert.equal(poor.state.nations[0].politicalPower, 0);
    tickPolicyUpkeep(poor);
    assert.equal(poor.state.nations[0].politicalPower, 0);
    assert.equal(poor.state.nations[0].policyTransitions?.economy?.upkeepSpent, 1);
});