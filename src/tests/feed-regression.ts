import assert from "node:assert/strict";
import test from "node:test";
import { buildReportDigest } from "../ui/report/digest.ts";
import { feedDetailView, feedLiveView } from "../ui/report/feed.ts";
import { lineState } from "./fixture.ts";
import type { BattleReport, LogEntry, LogEvent } from "../game/types/log.ts";
import type { GameState } from "../game/types/state.ts";

function entry(day: number, text: string, event?: LogEvent, major = false): LogEntry {
    return { day, text, tone: "combat", nationId: 0, major, event };
}

function digest(day: number, log: LogEntry[]) {
    return buildReportDigest({ day, log });
}

function battle(overrides: Partial<BattleReport> = {}): BattleReport {
    return {
        attacker: 1,
        defender: 2,
        attackLoss: 9,
        defenseLoss: 30,
        attackRegimentsLost: 2,
        defenseRegimentsLost: 4,
        attackerOrg: 65,
        defenderOrg: 20,
        breach: true,
        outcome: "captured",
        ...overrides,
    };
}

function state(): GameState {
    return lineState({ sizes: [1, 1, 1, 1], owners: [0, 1, 2, 3] });
}

test("state flips are stars while ordinary captures group by nation and day", () => {
    const flip = entry(9, "A 国 攻占 都城，S 州易手", {
        kind: "capture", nation: 2, site: 10, province: "都城", stateName: "S",
        stateFlipped: true, battle: battle(),
    });
    const provinceA = entry(9, "B 国 占领 甲地", {
        kind: "capture", nation: 3, site: 11, province: "甲地", stateName: "T", stateFlipped: false,
    });
    const provinceB = entry(9, "B 国 占领 乙地", {
        kind: "capture", nation: 3, site: 12, province: "乙地", stateName: "T", stateFlipped: false,
    });
    const oldFlip = entry(1, "旧事件", { kind: "capture", nation: 2, stateFlipped: true });

    const { days } = digest(9, [oldFlip, flip, provinceA, provinceB]);
    assert.equal(days.length, 1, "only the last three days are digested");
    assert.equal(days[0].day, 9);
    assert.deepEqual(days[0].stars.map((item) => item.text), [flip.text]);
    assert.deepEqual(days[0].captures.map((item) => item.text), [provinceA.text, provinceB.text]);
});

test("expanded feed renders attacker and defender losses from a battle report", () => {
    const log = [
        entry(9, "A 国 攻占 都城", {
            kind: "capture", nation: 3, site: 11, province: "都城", stateName: "T",
            stateFlipped: false, battle: battle(),
        }),
    ];
    const { days, globals } = digest(9, log);
    const view = feedDetailView({
        state: state(), days, globals, day: 9, seasonIndex: 0,
        openKeys: new Set(["cap:9:3"]),
    });
    assert.match(view.html, /class="feed-battle-detail"/);
    assert.match(view.html, /攻损 9，守损 30/);
    assert.ok(!view.html.includes("团 -"));
    assert.ok(!view.html.includes("组织"));
});

test("global events are pinned, deduplicated and separated from the day stream", () => {
    const log = [
        entry(5, "旧战争", { kind: "war", nation: 1, declaration: true }, true),
        entry(8, "季节更替 夏季", { kind: "season", season: "夏季" }),
        entry(9, "宣战", { kind: "war", nation: 1, declaration: true }, true),
        entry(9, "吞并 S 州", { kind: "annex", nation: 2 }, true),
        entry(10, "季节更替 夏季", { kind: "season", season: "夏季" }),
        entry(10, "普通占领", { kind: "capture", nation: 3, province: "前线", stateFlipped: false }),
    ];

    const { globals, days } = digest(10, log);
    assert.deepEqual(globals.map((item) => item.text), ["季节更替 夏季", "吞并 S 州", "宣战"]);
    const day10 = days.find((block) => block.day === 10);
    assert.deepEqual(day10?.captures.map((item) => item.text), ["普通占领"]);
    assert.equal(day10?.other.length, 0, "globals are not repeated in the day stream");
});

test("live highlights keep only declarations and player-relevant headlines, newest first", () => {
    const log = [
        entry(9, "敌国攻占我方州", {
            kind: "capture", nation: 2, previousOwner: 0, stateFlipped: true, province: "都城", stateName: "S",
        }),
        entry(9, "他国互相易手", {
            kind: "capture", nation: 3, previousOwner: 2, stateFlipped: true, province: "边境", stateName: "T",
        }),
        entry(9, "普通占领", { kind: "capture", nation: 3, previousOwner: 2, stateFlipped: false, province: "村庄" }),
        entry(10, "我方攻占敌国州", {
            kind: "capture", nation: 0, previousOwner: 2, stateFlipped: true, province: "要塞", stateName: "U",
        }),
        entry(10, "双方停战", { kind: "peace", nation: 0 }),
        entry(11, "季节更替 秋季", { kind: "season", season: "秋季" }),
    ];

    const { highlights } = digest(11, log);
    assert.deepEqual(highlights.map((item) => item.text), ["季节更替 秋季", "双方停战", "我方攻占敌国州", "敌国攻占我方州"]);
    const view = feedLiveView(highlights, state());
    assert.match(view.html, /data-feed-dismiss="10:双方停战"/);
    assert.match(view.html, /class="feed-highlight-mark">◈/);
});
