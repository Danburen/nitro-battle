import assert from "node:assert/strict";
import test from "node:test";
import {
    AI_TENDENCIES, AI_TENDENCY_IDS, aiTendencyDeck, combatPolicyOf, effectsOf, tendencyEffectLines,
    tendencyHelpBody, tendencyProfileOf, tendencyTraits, tendencyTuningOf,
} from "../game/ai/tendencies.ts";
import { claimCostOf, warPrepDays } from "../game/diplomacy.ts";
import { resourceRates } from "../game/economy.ts";
import { generateWorld } from "../game/generator/index.ts";
import type { AITendencyId } from "../game/ai/types.ts";
import type { GameState } from "../game/types/state.ts";
import { lineState } from "./fixture.ts";

function withPlayerTendency(state: GameState, tendency: AITendencyId): GameState {
    return {
        ...state,
        nations: state.nations.map((nation) => nation.id === 0 ? { ...nation, tendency } : nation),
    };
}

test("every generated nation gets a stable, valid temperament", () => {
    const first = generateWorld({ seed: 42, mapSize: "small", nationCount: 4 });
    const second = generateWorld({ seed: 42, mapSize: "small", nationCount: 4 });
    assert.deepEqual(first.nations.map((nation) => nation.tendency),
        second.nations.map((nation) => nation.tendency));
    for (const nation of first.nations) {
        assert.ok(nation.tendency, `${nation.name} has no tendency`);
        assert.ok(AI_TENDENCY_IDS.includes(nation.tendency));
    }
    // The shuffled deck spreads temperaments instead of repeating one blindly.
    assert.equal(new Set(first.nations.map((nation) => nation.tendency)).size, 4);
});

test("the tendency deck is seeded, complete and stable", () => {
    const deck = aiTendencyDeck(2026);
    assert.deepEqual(deck, aiTendencyDeck(2026));
    assert.equal(deck.length, AI_TENDENCY_IDS.length);
    assert.equal(new Set(deck).size, AI_TENDENCY_IDS.length);
    assert.notDeepEqual(deck, aiTendencyDeck(2027));
});

test("temperament axes move the decision thresholds in the documented direction", () => {
    const steward = tendencyTuningOf("steward");
    const expansionist = tendencyTuningOf("expansionist");
    const cooperative = tendencyTuningOf("cooperative");
    const balanced = tendencyTuningOf("balanced");
    assert.ok(steward.attackRatio > expansionist.attackRatio);
    assert.ok(cooperative.warPowerRatio > expansionist.warPowerRatio);
    assert.ok(expansionist.fatigueDays > steward.fatigueDays);
    assert.ok(steward.fortAppetite > expansionist.fortAppetite);
    assert.ok(steward.warMinDay > expansionist.warMinDay);
    assert.equal(tendencyProfileOf(undefined).id, "balanced");
    assert.ok(balanced.attackRatio > 0.8 && balanced.attackRatio < 1.4);
    assert.equal(AI_TENDENCIES.balanced.warTolerance, 3);
});

test("the combat policy makes fortress tempers hold and expansionists push", () => {
    const steward = combatPolicyOf(tendencyProfileOf("steward"));
    const expansionist = combatPolicyOf(tendencyProfileOf("expansionist"));
    assert.ok(steward.attackRatio > expansionist.attackRatio);
    assert.ok(steward.attackMinOrg > expansionist.attackMinOrg);
    assert.equal(steward.holdBorder, true);
    assert.equal(expansionist.holdBorder, false);
});

test("the [i] description stays player-facing: blurb, blank line, signed traits", () => {
    const trader = tendencyHelpBody(tendencyProfileOf("trader"));
    assert.ok(trader.startsWith("专注商路与港口"));
    // A blank line separates the blurb from the modifier-like trait list.
    assert.match(trader, /。\n\n\[\[pos:|。\n\n\[\[neg:|。\n\n\[\[note:/);
    assert.match(trader, /\[\[pos:愿意签订防御条约/);
    // Peaceful / non-expansionist traits are neutral facts, not penalties.
    assert.match(trader, /\[\[note:不愿主动开战，更倾向维持现状/);
    assert.match(trader, /\[\[note:对扩张领土兴趣不大/);
    // No raw axis scores, thresholds or unimplemented-mechanism notes.
    assert.ok(!/\d\/5/.test(trader));
    assert.ok(!/阈值|权重|尚未实现/.test(trader));
    assert.equal(trader.split("\n").filter(Boolean).length, 4);
    const expansionist = tendencyHelpBody(tendencyProfileOf("expansionist"));
    assert.match(expansionist, /\[\[pos:倾向于主动进攻他国/);
    assert.match(expansionist, /长期战争/);
    const steward = tendencyHelpBody(tendencyProfileOf("steward"));
    assert.match(steward, /\[\[pos:重视边防与工事/);
    assert.match(steward, /\[\[note:/);
});

test("traits follow the strongest axes, carry a tone and stay short", () => {
    const tones = new Set(["pos", "neg", "note"]);
    for (const id of AI_TENDENCY_IDS) {
        const traits = tendencyTraits(tendencyProfileOf(id));
        assert.ok(traits.length >= 1 && traits.length <= 3, `${id} has ${traits.length} traits`);
        assert.equal(new Set(traits.map((trait) => trait.text)).size, traits.length);
        for (const trait of traits) {
            assert.ok(trait.text.length <= 24);
            assert.ok(tones.has(trait.tone));
        }
    }
    const used = new Set(AI_TENDENCY_IDS.flatMap((id) => tendencyTraits(tendencyProfileOf(id)).map((t) => t.tone)));
    assert.deepEqual([...used].sort(), ["neg", "note", "pos"]);
    const steward = tendencyTraits(tendencyProfileOf("steward"));
    assert.deepEqual(steward[0], { text: "重视边防与工事，遭到入侵时坚决反击", tone: "pos" });
    assert.equal(tendencyTraits(tendencyProfileOf("expansionist"))[0].tone, "pos");
    assert.equal(
        tendencyTraits(tendencyProfileOf("balanced")).find((trait) => trait.tone === "neg")?.text,
        "防务投入较少，更依赖机动兵力",
    );
});

test("the five numeric effects are signed and Balanced stays neutral", () => {
    assert.deepEqual(tendencyEffectLines("balanced").map((line) => line.tone),
        ["note", "note", "note", "note", "note"]);
    const trader = tendencyEffectLines("trader");
    assert.deepEqual(trader.map((line) => line.tone), ["pos", "pos", "neg", "neg", "pos"]);
    assert.ok(trader.every((line) => line.text.length > 0 && line.tip.length > 0));
    assert.equal(effectsOf(undefined).fundsMult, 1);
    assert.equal(effectsOf("expansionist").prepDaysDelta, -2);
});

test("tendency effects reach income, recruitment, war goals and claims", () => {
    const baseState = lineState({ sizes: [2, 2], owners: [0, 1] });
    const base = resourceRates(baseState, 0);
    const traderState = withPlayerTendency(baseState, "trader");
    const trader = resourceRates(traderState, 0);
    assert.ok(trader.fundsGross > base.fundsGross);
    assert.ok(trader.politicalPower > base.politicalPower);
    assert.ok(trader.manpowerCap < base.manpowerCap);
    assert.equal(claimCostOf(traderState, 0), 6);
    assert.equal(warPrepDays(traderState, 0, "conquest"), 5);
    assert.equal(warPrepDays(traderState, 0, "annex"), 9);
    const expansionistState = withPlayerTendency(baseState, "expansionist");
    assert.equal(claimCostOf(expansionistState, 0), 10);
    assert.equal(warPrepDays(expansionistState, 0, "conquest"), 2);
});
