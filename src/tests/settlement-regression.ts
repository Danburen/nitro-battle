import assert from "node:assert/strict";
import test from "node:test";
import { GameEngine } from "../game/engine.ts";
import { transferControl, transferState } from "../game/conquest.ts";
import { setWar, isAtWar, canClaimState, claimableStateIds } from "../game/diplomacy.ts";
import { enforceWarGoal, resolveWarOutcomes, settlePeace, warGoalProgress } from "../game/settlement.ts";
import { spawnArmy } from "../game/armies.ts";
import { stateOwner } from "../game/rules.ts";
import { NEUTRAL } from "../game/types/world.ts";
import { REGIMENT_CAP, UnitKind } from "../game/types/unit.ts";
import type { War } from "../game/types/diplomacy.ts";
import { lineState } from "./fixture.ts";

function fixture(owners = [0, 1, 1, NEUTRAL]): GameEngine {
    const core = new GameEngine(lineState({
        sizes: owners.map(() => 3), owners, garrison: 0,
        funds: 1000, industry: 100, manpower: 0, politicalPower: 100, cities: true,
    }));
    core.controllers.length = 0;
    return core;
}

function war(engine: GameEngine, goal: "conquest" | "annex" = "conquest", stateId = 1): War {
    const state = engine.state;
    setWar(state, 0, 1, true);
    const value: War = { aggressor: 0, defender: 1, goal, stateId: goal === "annex" ? null : stateId,
        startedDay: state.day };
    state.wars.push(value);
    return value;
}

/** Change a single province's controller without flipping the rest of its state. */
function occupy(engine: GameEngine, sites: number[], nation = 0): void {
    for (const site of sites) transferControl(engine, site, nation);
}

test("capturing a state flips all its provinces but never legal ownership or survival", () => {
    const engine = fixture();
    war(engine);
    assert.ok(transferState(engine, 1, 0, 1));
    assert.deepEqual(engine.state.provinces.slice(3, 6).map((p) => [p.owner, p.legalOwner]), [[0, 1], [0, 1], [0, 1]]);
    assert.equal(engine.state.nations[1].alive, true);
    assert.equal(engine.state.winner, null);
    assert.equal(engine.state.stats.captures, 1);
});

test("conquest enforces the declared state, restores surrounding occupations and relocates the ceded capital", () => {
    const engine = fixture();
    const objective = war(engine);
    assert.ok(transferState(engine, 1, 0, 1));
    // Extra occupations outside the declared state are given back on the treaty.
    occupy(engine, [6]);
    occupy(engine, [1], 1);
    assert.deepEqual(warGoalProgress(engine.state, objective), { held: 1, total: 1, canEnforce: true });
    assert.equal(engine.enforceWarGoal(1), true);
    for (const site of [3, 4, 5]) {
        const p = engine.state.provinces[site];
        assert.equal(p.owner, 0);
        assert.equal(p.legalOwner, 0);
        assert.equal(p.coreNation, 1);
        assert.equal(p.occupation, 0);
    }
    assert.equal(engine.state.provinces[6].owner, 1);
    assert.equal(engine.state.provinces[1].owner, 0);
    assert.equal(engine.state.nations[1].capital, 6);
    assert.equal(engine.state.provinces[3].isCapital, false);
    assert.equal(engine.state.provinces[6].isCapital, true);
    assert.equal(engine.state.nations[1].alive, true);
    assert.equal(isAtWar(engine.state, 0, 1), false);
    assert.equal(engine.state.wars.length, 0);
    assert.ok(engine.state.truce[0][1] > engine.state.day);
    assert.equal(engine.enforceWarGoal(1), false);
});

test("an incomplete claim war cannot demand territory when the state center is still held", () => {
    const engine = fixture();
    const objective = war(engine);
    occupy(engine, [4, 5, 6, 7, 8]);
    assert.deepEqual(warGoalProgress(engine.state, objective), { held: 0, total: 1, canEnforce: false });
    assert.equal(enforceWarGoal(engine, 0, 1), false);
    assert.equal(enforceWarGoal(engine, 1, 0), false);
    assert.ok(engine.state.provinces.slice(3, 9).every((province) => province.legalOwner === 1));
});

test("white peace restores legal borders and withdraws legions into their own states", () => {
    const engine = fixture();
    const state = engine.state;
    war(engine);
    occupy(engine, [3, 4]);
    occupy(engine, [1], 1);
    const player = spawnArmy(state, 0, [UnitKind.INFANTRY], 80, 1);
    const enemy = spawnArmy(state, 1, [UnitKind.INFANTRY], 80, 0);
    state.peaceOffers.push(1);
    settlePeace(engine, 0, 1);
    assert.ok(state.provinces.every((province) => province.owner === province.legalOwner));
    assert.equal(state.peaceOffers.length, 0);
    assert.ok(state.armies.has(player.id) && state.armies.has(enemy.id));
    assert.equal(stateOwner(state, player.stateId), 0);
    assert.equal(stateOwner(state, enemy.stateId), 1);
});

test("white peace preserves a third nation's occupation and war", () => {
    const engine = fixture([0, 1, 1, NEUTRAL, 2]);
    // A defender's province under third-party control is not a 0/1 pair, so the treaty leaves it alone.
    engine.state.provinces[12].legalOwner = 1;
    war(engine);
    setWar(engine.state, 1, 2, true);
    occupy(engine, [3]);
    occupy(engine, [12], 2);
    settlePeace(engine, 0, 1);
    assert.equal(engine.state.provinces[3].owner, 1);
    assert.equal(engine.state.provinces[12].owner, 2);
    assert.equal(engine.state.provinces[12].legalOwner, 1);
    assert.equal(isAtWar(engine.state, 1, 2), true);
});

test("whole-state transfer flips control of every province but preserves legal ownership", () => {
    const engine = fixture([0, 1, 1, NEUTRAL, 2]);
    engine.state.provinces[5].owner = 2;
    engine.state.provinces[5].legalOwner = 2;
    war(engine);
    assert.ok(transferState(engine, 1, 0, 1));
    assert.deepEqual(engine.state.provinces.slice(3, 6).map((p) => p.owner), [0, 0, 0]);
    assert.deepEqual(engine.state.provinces.slice(3, 6).map((p) => p.legalOwner), [1, 1, 2]);
    assert.equal(engine.state.nations[2].alive, true);
    assert.equal(engine.state.truce[0][1] > engine.state.day, false);
});

test("a state center transferred to a third party cannot be taken using an old war objective", () => {
    const engine = fixture([0, 1, 1, NEUTRAL, 2]);
    war(engine);
    occupy(engine, [3, 4, 5]);
    engine.state.provinces[3].legalOwner = 2;
    assert.equal(engine.enforceWarGoal(1), false);
    assert.equal(engine.state.provinces[3].legalOwner, 2);
});

test("annexation needs more than a captured capital and yields all formal land without converting cores", () => {
    const engine = fixture();
    const objective = war(engine, "annex");
    occupy(engine, [3]);
    resolveWarOutcomes(engine);
    assert.equal(engine.state.nations[1].alive, true);
    assert.equal(warGoalProgress(engine.state, objective).canEnforce, false);
    occupy(engine, [4, 5, 6]);
    assert.equal(warGoalProgress(engine.state, objective).canEnforce, true);
    const enemy = spawnArmy(engine.state, 1, [UnitKind.INFANTRY], 80, 2);
    engine.state.diplomaticActions.push({ id: engine.state.nextDiplomaticActionId++, nation: 1,
        target: 0, kind: "conquest", stateId: 0, startedDay: 1, readyDay: 3, expiresDay: 15 });
    resolveWarOutcomes(engine);
    assert.equal(engine.state.diplomaticActions.length, 0);
    assert.ok(engine.state.log.some((entry) => entry.text.includes("借口失效")));
    assert.equal(engine.state.nations[1].alive, false);
    assert.equal(engine.state.armies.has(enemy.id), false);
    assert.ok(engine.state.provinces.slice(3, 9).every((p) => p.owner === 0 && p.legalOwner === 0 && p.coreNation === 1));
    assert.equal(engine.state.winner, 0);
});

test("third-country territory does not block annexation and is left untouched", () => {
    const engine = fixture([0, 1, 1, NEUTRAL, 2]);
    const objective = war(engine, "annex");
    occupy(engine, [3, 4, 5, 6]);
    occupy(engine, [12], 2);
    assert.deepEqual(warGoalProgress(engine.state, objective), { held: 4, total: 6, canEnforce: true });
    assert.equal(engine.enforceWarGoal(1), true);
    assert.ok(engine.state.provinces.slice(3, 9).every((p) => p.owner === 0 && p.legalOwner === 0));
    assert.equal(engine.state.provinces[12].owner, 2);
    assert.equal(engine.state.provinces[12].legalOwner, 2);
    assert.equal(engine.state.nations[2].alive, true);
    assert.equal(engine.state.nations[1].alive, false);
});

test("a defending victory restores borders without granting an unprepared annexation", () => {
    const engine = fixture();
    war(engine, "annex");
    occupy(engine, [0, 1], 1);
    resolveWarOutcomes(engine);
    assert.equal(isAtWar(engine.state, 0, 1), false);
    assert.ok(engine.state.provinces.slice(0, 3).every((p) => p.legalOwner === 0 && p.owner === 0));
    assert.equal(engine.state.nations[0].alive, true);
    assert.equal(engine.state.winner, null);
});

test("repatriation withdraws both sides' legions from occupied states", () => {
    const engine = fixture();
    war(engine);
    occupy(engine, [3, 4, 5]);
    occupy(engine, [0, 1, 2], 1);
    const ours = spawnArmy(engine.state, 0, [UnitKind.INFANTRY], 80, 1);
    const theirs = spawnArmy(engine.state, 1, [UnitKind.INFANTRY], 80, 0);
    settlePeace(engine, 0, 1);
    assert.ok(engine.state.armies.has(ours.id) && engine.state.armies.has(theirs.id));
    assert.equal(stateOwner(engine.state, ours.stateId), 0);
    assert.equal(stateOwner(engine.state, theirs.stateId), 1);
});

test("repatriation keeps legions within regiment capacity in their owner's states", () => {
    const engine = fixture();
    war(engine);
    occupy(engine, [3]);
    for (const stateId of [0, 0, 0]) {
        spawnArmy(engine.state, 0, Array(REGIMENT_CAP).fill(UnitKind.INFANTRY), 80, stateId);
    }
    const displaced = spawnArmy(engine.state, 0, [UnitKind.INFANTRY], 80, 1);
    settlePeace(engine, 0, 1);
    assert.ok(engine.state.armies.has(displaced.id));
    assert.equal(stateOwner(engine.state, displaced.stateId), 0);
    assert.ok([...engine.state.armies.values()].every((army) => army.regiments.length <= REGIMENT_CAP));
});

test("the neutral sentinel is never at war or claimable", () => {
    const engine = fixture([0, NEUTRAL, 1]);
    const state = engine.state;
    setWar(state, 0, NEUTRAL, true);
    assert.equal(isAtWar(state, 0, NEUTRAL), false);
    assert.equal(canClaimState(state, 0, 1), false);
    assert.equal(claimableStateIds(state, 0).includes(1), false);
    assert.equal(state.provinces[3].owner, NEUTRAL);
    assert.equal(state.provinces[3].legalOwner, NEUTRAL);
});
