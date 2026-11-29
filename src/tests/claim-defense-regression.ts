import assert from "node:assert/strict";
import test from "node:test";
import {
    PLAYER_PROTECTION_DAYS, aiWarTarget, borderingNations, canClaimState, claimState,
    isPlayerState, playerProtected,
} from "../game/diplomacy.ts";
import { GameEngine } from "../game/engine.ts";
import type { EngineEvent } from "../game/types/events.ts";
import { lineState } from "./fixture.ts";

test("a rival claiming player land raises a prominent warning; the player's own claims stay quiet", () => {
    const core = GameEngine.create(42, "small", 4);
    const state = core.state;
    for (const nation of state.nations) nation.politicalPower = 200;
    const events: EngineEvent[] = [];
    core.subscribe((event) => events.push(event));

    let scenario: { nation: number; regionId: number } | null = null;
    for (const nation of state.nations) {
        if (nation.id === 0 || !nation.alive) continue;
        for (const region of state.states) {
            if (!isPlayerState(state, region.id) || !canClaimState(state, nation.id, region.id)) continue;
            scenario = { nation: nation.id, regionId: region.id };
            break;
        }
        if (scenario) break;
    }
    assert.ok(scenario, "fixture needs a player state a rival can claim");

    const logBefore = state.log.length;
    assert.ok(claimState(core, scenario.nation, scenario.regionId));
    const warnings = events.filter((event): event is Extract<EngineEvent, { type: "claim-warning" }> =>
        event.type === "claim-warning");
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].nation, scenario.nation);
    assert.equal(warnings[0].stateId, scenario.regionId);
    assert.ok(state.log.slice(logBefore).some((entry) =>
        entry.major && entry.event?.kind === "claim" && entry.nationId === 0));

    // The player claiming foreign land is business as usual: no alarm.
    events.length = 0;
    const foreign = state.states.find((region) => canClaimState(state, 0, region.id) && !isPlayerState(state, region.id));
    assert.ok(foreign);
    assert.ok(claimState(core, 0, foreign.id));
    assert.equal(events.filter((event) => event.type === "claim-warning").length, 0);
});

test("the opening grace period shields the player from AI expansion, then lifts", () => {
    // A deliberately lopsided line map keeps the AI strong enough to want the
    // player's single province once the protection window ends.
    const state = lineState({ sizes: [1, 1, 1], owners: [0, 1, 1], garrison: 0 });

    state.day = 1;
    assert.equal(playerProtected(state), true);
    state.day = PLAYER_PROTECTION_DAYS - 1;
    assert.equal(playerProtected(state), true);
    state.day = PLAYER_PROTECTION_DAYS;
    assert.equal(playerProtected(state), false);

    assert.ok(borderingNations(state, 1).has(0));
    state.day = PLAYER_PROTECTION_DAYS + 1;
    assert.equal(aiWarTarget(state, 1), 0);
    state.day = PLAYER_PROTECTION_DAYS - 1;
    assert.notEqual(aiWarTarget(state, 1), 0, "protected window must skip the player as a target");
    state.day = PLAYER_PROTECTION_DAYS + 1;
    assert.equal(aiWarTarget(state, 1), 0, "after the window the player is a valid target again");
});

