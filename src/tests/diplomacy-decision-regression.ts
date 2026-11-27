import assert from "node:assert/strict";
import test from "node:test";
import { GameEngine } from "../game/engine.ts";
import { verdictAccepts } from "../game/decision.ts";
import type { AITendencyId } from "../game/ai/types.ts";
import type { DiplomaticDecision } from "../game/types/decision.ts";
import type { GameState } from "../game/types/state.ts";
import {
    canCreateAlliance, canInviteToAlliance, createAlliance, decideAllianceInvite,
    decideJoinRequest, inviteToAlliance, requestJoinAlliance,
} from "../game/alliance.ts";
import { decidePeace, proposePeace, setWar } from "../game/diplomacy.ts";

const TENDENCIES: readonly AITendencyId[] = [
    "pacifist", "defensive", "bully", "opportunist", "hegemon", "trader", "ideologue", "isolated", "militarist",
];

function check(decision: DiplomaticDecision, context: string): void {
    assert.equal(verdictAccepts(decision.verdict), decision.accepts, `${context}: verdict must match the outcome`);
    assert.ok(decision.factors.length > 0, `${context}: every verdict needs at least one visible reason`);
}

function allianceLeader(state: GameState): number | null {
    for (const id of [1, 2, 3, 4]) if (canCreateAlliance(state, id)) return id;
    return null;
}

test("alliance and peace decisions keep verdict, factors and outcome consistent", () => {
    for (const seed of [7, 42, 2026]) {
        const state = GameEngine.create(seed, "small", 5).state;
        for (const tendency of TENDENCIES) {
            Object.assign(state.nations[2]!, { tendency });
            Object.assign(state.nations[3]!, { tendency });
            const tag = `${seed}/${tendency}`;
            check(decideAllianceInvite(state, 2, 1), `invite/${tag}`);
            check(decideJoinRequest(state, 2, 1), `join/${tag}`);
            check(decidePeace(state, 2, 1), `peace/${tag}`);
        }
    }
});

test("alliance invite and join decisions are the booleans their paths consume", () => {
    const engine = GameEngine.create(42, "small", 5);
    const state = engine.state;
    state.day = 10;
    state.nations[0]!.politicalPower = 100;
    for (const nation of state.nations) Object.assign(nation, { tendency: "pacifist" });
    assert.ok(createAlliance(engine, 0));

    const target = [1, 2, 3, 4].find((id) => canInviteToAlliance(state, 0, id));
    assert.notEqual(target, undefined);
    if (target !== undefined) {
        assert.equal(inviteToAlliance(engine, 0, target), decideAllianceInvite(state, 0, target).accepts);
    }

    const joinEngine = GameEngine.create(42, "small", 5);
    const joinState = joinEngine.state;
    joinState.day = 10;
    for (const nation of joinState.nations) Object.assign(nation, { tendency: "pacifist" });
    for (const id of [1, 2, 3, 4]) joinState.nations[id]!.politicalPower = 100;
    const leader = allianceLeader(joinState);
    assert.notEqual(leader, null);
    if (leader !== null) {
        joinState.nations[leader]!.politicalPower = 100;
        assert.ok(createAlliance(joinEngine, leader));
        assert.equal(requestJoinAlliance(joinEngine, 0, leader), decideJoinRequest(joinState, leader, 0).accepts);
    }
});

test("early peace is refused by both the tooltip decision and the acceptance path", () => {
    const engine = GameEngine.create(42, "small", 5);
    setWar(engine.state, 1, 0, true);
    const decision = decidePeace(engine.state, 1, 0);
    assert.equal(decision.accepts, false);
    assert.equal(proposePeace(engine, 1), false);
});
