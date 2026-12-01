import assert from "node:assert/strict";
import test from "node:test";
import { checkVictory } from "../game/conquest.ts";
import { GameCore } from "../game/core.ts";
import { generateWorld } from "../game/generator/index.ts";
import { applyPlayerTendency, setPlayerNation } from "../game/player.ts";
import { endTurn } from "../game/turn.ts";
import type { EngineEvent } from "../game/types/events.ts";
import type { GameState } from "../game/types/state.ts";
import { UnitKind } from "../game/types/unit.ts";
import { daysUntilVictory, scoreOf, victoryStandings, VICTORY_DAY_LIMIT } from "../game/victory.ts";
import { statsView } from "../ui/panels/stats.ts";
import { lineState } from "./fixture.ts";

function addArmy(state: GameState, id: number, nation: number, site: number, count: number): void {
    // Legions are state-level now: they are stationed in the state containing the site.
    state.armies.set(id, {
        id, nation, name: `A${id}`, stateId: state.provinces[site].stateId,
        regiments: Array.from({ length: count }, (_, i) => ({ id: id * 100 + i, kind: UnitKind.INFANTRY, hp: 10 })),
        org: 80,
    });
}

test("score counts provinces, factories, regiments and infrastructure coverage", () => {
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    assert.deepEqual(scoreOf(state, 0), {
        nationId: 0, score: 5, provinces: 2, factories: 1, regiments: 0, coverage: 0,
    });
    addArmy(state, 1, 0, 0, 3);
    state.states[0].infrastructure = 4;
    assert.deepEqual(scoreOf(state, 0), {
        nationId: 0, score: 21, provinces: 2, factories: 1, regiments: 3, coverage: 50,
    });
});

test("the campaign has one fixed 800-turn deadline", () => {
    assert.equal(VICTORY_DAY_LIMIT, 800);
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    state.day = 20;
    assert.equal(daysUntilVictory(state), 780);
    state.day = VICTORY_DAY_LIMIT;
    assert.equal(daysUntilVictory(state), 0);
});

test("generated nations share one score rule and keep only the setup tendency", () => {
    const state = generateWorld({
        seed: 4242, mapSize: "small", nationCount: 4, playerTendency: "trader",
    });
    assert.equal(state.nations[0].tendency, "trader");
    assert.ok(state.nations.every((nation) => !("goal" in nation)));
    checkVictory(new GameCore(state));
    assert.equal(state.winner, null);
});

test("briefing swap reapplies the player's tendency to the chosen start", () => {
    const state = generateWorld({
        seed: 99, mapSize: "small", nationCount: 4, playerTendency: "steward",
    });
    assert.ok(setPlayerNation(state, 2));
    applyPlayerTendency(state);
    assert.equal(state.nations[0].tendency, "steward");
});

test("standings rank living nations by score then id and skip the dead", () => {
    const state = lineState({ sizes: [2, 2, 2], owners: [0, 1, 2] });
    assert.deepEqual(victoryStandings(state).map((entry) => entry.nationId), [0, 1, 2]);
    addArmy(state, 1, 2, 4, 4);
    assert.equal(victoryStandings(state)[0].nationId, 2);
    state.nations[2].alive = false;
    assert.deepEqual(victoryStandings(state).map((entry) => entry.nationId), [0, 1]);
});

test("the deadline settles by score and the player wins a tie", () => {
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    const core = new GameCore(state);
    const events: EngineEvent[] = [];
    core.subscribe((event) => events.push(event));
    checkVictory(core);
    assert.equal(state.winner, null);
    state.day = VICTORY_DAY_LIMIT;
    addArmy(state, 1, 0, 0, 4);
    checkVictory(core);
    assert.equal(state.winner, 0);
    assert.ok(events.some((event) => event.type === "gameover" && event.winner === 0));
    assert.match(state.log.at(-1)!.text, /积分结算/);
    assert.match(state.log.at(-1)!.text, /分/);
});

test("an AI leading on score decides the campaign at the deadline", () => {
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    addArmy(state, 1, 1, 2, 4);
    const core = new GameCore(state);
    checkVictory(core);
    assert.equal(state.winner, null);
    state.day = VICTORY_DAY_LIMIT;
    checkVictory(core);
    assert.equal(state.winner, -1);
    assert.match(state.log.at(-1)!.text, /N1/);
    assert.match(state.log.at(-1)!.text, /积分结算/);
});

test("no settlement before the deadline, but early elimination still wins", () => {
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    state.day = VICTORY_DAY_LIMIT - 1;
    checkVictory(new GameCore(state));
    assert.equal(state.winner, null);
    state.nations[1].alive = false;
    checkVictory(new GameCore(state));
    assert.equal(state.winner, 0);
});

test("ending the turn on the deadline settles the campaign by score", () => {
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    state.day = VICTORY_DAY_LIMIT - 1;
    addArmy(state, 1, 0, 0, 4);
    endTurn(new GameCore(state));
    assert.equal(state.day, VICTORY_DAY_LIMIT);
    const leader = victoryStandings(state)[0];
    assert.equal(state.winner, leader.nationId === 0 ? 0 : -1);
});

test("statistics tab shows the score race and countdown", () => {
    const state = lineState({ sizes: [2, 2], owners: [0, 1] });
    state.day = 30;
    addArmy(state, 1, 0, 0, 4);
    const view = statsView(state, "industry");
    assert.match(view.body, /victory-banner/);
    assert.match(view.body, /胜利进程/);
    assert.match(view.body, /还剩/);
    assert.match(view.body, /当前领先/);
    assert.match(view.body, /你的积分/);
    assert.match(view.body, /13 分/);
    assert.match(view.body, /data-stats-metric="industry"/);
    assert.ok(!view.body.includes("data-ranking-metric"));
    assert.ok(!view.body.includes("/ 3"));
    state.day = VICTORY_DAY_LIMIT;
    state.winner = 0;
    assert.match(statsView(state, "industry").body, /战役已结束/);
});
