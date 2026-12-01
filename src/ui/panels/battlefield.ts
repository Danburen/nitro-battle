/** State-battle overlay: width, engaged units, reinforcements and reports. */

import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import type { BattleSide, StateBattle } from "../../game/types/battle.ts";
import type { Army } from "../../game/types/organization.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { battleWidthBreakdown } from "../../game/stateBattle.ts";
import { regimentHp, stateBattleIsLanding } from "../../game/rules.ts";
import { ORG_MAX } from "../../game/types/organization.ts";
import { MAX_HP, type UnitKind, UNIT_PROFILES } from "../../game/types/unit.ts";
import { t } from "../../i18n/index.ts";
import { escapeGameText, html } from "../../common/text/text.ts";
import { tooltipAttrs } from "../../common/dom/tooltip.ts";
import { gameHtml, renderUiView, scopedTexts, trustedParts } from "../../common/dom/view.ts";
import { nationFlagHtmlFor } from "../flags.ts";

interface BattlefieldTexts {
    readonly title: string;
    readonly header: string;
    readonly attackerName: string;
    readonly defenderName: string;
    readonly landing: string;
    readonly turn: string;
    readonly result: string;
    readonly width: string;
    readonly widthBreakdown: string;
    readonly terrain: string;
    readonly engaged: string;
    readonly engagedSides: (attacker: number, defender: number, width: number) => string;
    readonly engagedWidth: string;
    readonly sideWidth: (used: number, width: number) => string;
    readonly attacker: string;
    readonly defender: string;
    readonly attackerReinforcements: string;
    readonly defenderReinforcements: string;
    readonly reinforcements: string;
    readonly empty: string;
    readonly none: string;
    readonly chance: (percent: number) => string;
    readonly chanceShort: (percent: number) => string;
    readonly eta: (eta: number) => string;
    readonly ready: string;
    readonly garrison: string;
    readonly logs: string;
    readonly noLogs: string;
    readonly close: string;
    readonly orgLabel: string;
    readonly hpLabel: string;
}

function battlefieldTexts(state: GameState, battle: StateBattle): BattlefieldTexts {
    const base = scopedTexts("panels.battle.", {
        title: ["title"],
        width: ["width"],
        engaged: ["engaged"],
        attacker: ["attacker"],
        defender: ["defender"],
        attackerReinforcements: ["attackerReinforcements"],
        defenderReinforcements: ["defenderReinforcements"],
        reinforcements: ["reinforcements"],
        empty: ["empty"],
        none: ["none"],
        ready: ["ready"],
        garrison: ["garrison"],
        logs: ["logs"],
        noLogs: ["noLogs"],
        close: ["close"],
        landing: ["landing"],
    });
    const deploy = scopedTexts("panels.deploy.", {
        orgLabel: ["orgLabel"],
        hpLabel: ["hpLabel"],
    });
    const nationName = (id: number): string => state.nations[id]?.name ?? t("actions.diplomacy.unknownNation");
    const widthParts = battleWidthBreakdown(state, battle);
    const result = battle.result === "attacker"
        ? t("panels.battle.result.attacker")
        : battle.result === "defender"
            ? t("panels.battle.result.defender")
            : battle.phase === "mobilizing" ? t("panels.battle.phase.mobilizing") : t("panels.battle.result.ongoing");
    return {
        ...base,
        ...deploy,
        header: t("panels.battle.header", { attacker: nationName(battle.attacker), defender: nationName(battle.defender) }),
        attackerName: nationName(battle.attacker),
        defenderName: nationName(battle.defender),
        turn: gameHtml(t("panels.battle.turn", { turn: battle.turn })),
        result,
        widthBreakdown: t("panels.battle.widthBreakdown", {
            attack: widthParts.attack, defense: widthParts.defense, total: widthParts.total,
        }),
        terrain: t("panels.battle.terrain", {
            attack: Math.round((1 - battle.terrainAttack) * 100),
            defense: Math.round((battle.terrainDefense - 1) * 100),
        }),
        engagedSides: (attacker, defender, width) => t("panels.battle.engagedSides", { attacker, defender, width }),
        engagedWidth: t("panels.battle.engagedWidth", { used: battle.engaged.length, width: battle.width }),
        sideWidth: (used, width) => t("panels.battle.engagedWidth", { used, width }),
        chance: (percent) => t("panels.battle.chance", { percent: Math.round(percent * 100) }),
        chanceShort: (percent) => t("panels.battle.chanceShort", { percent: Math.round(percent * 100) }),
        eta: (eta) => eta === 0
            ? `⚡ ${base.ready}`
            : `⏳ ${gameHtml(t("panels.battle.eta", { eta }))}`,
    };
}

/** Dominant regiment kind, used as the wrapped unit glyph on army cards. */
function dominantGlyph(army: Army): { glyph: string; name: string } {
    const counts = new Map<UnitKind, number>();
    for (const regiment of army.regiments) counts.set(regiment.kind, (counts.get(regiment.kind) ?? 0) + 1);
    let kind: UnitKind = army.regiments[0]?.kind ?? 0;
    let best = -1;
    for (const [candidate, count] of counts) {
        if (count > best) {
            best = count;
            kind = candidate;
        }
    }
    const profile = UNIT_PROFILES[kind];
    return { glyph: profile.glyph, name: profile.name };
}

/** Sample-style unit row: wrapped glyph on the left, stacked text and bars on the right. */
function armyCard(state: GameState, army: Army, texts: BattlefieldTexts): string {
    const hp = regimentHp(army);
    const hpMax = Math.max(0, army.regiments.length * MAX_HP);
    const org = Math.round(army.org);
    const hpPct = hpMax > 0 ? (hp / hpMax) * 100 : 0;
    const dominant = dominantGlyph(army);
    const color = nationDisplayColor(state, army.nation);
    const garrison = army.boundState !== undefined;
    const parts = trustedParts({
        tag: garrison ? html`<span class="battle-garrison-tag">${texts.garrison}</span>` : "",
        flag: nationFlagHtmlFor(state, army.nation, 16),
        orgBar: html`<i style="width:${org.toFixed(1)}%"></i>`,
        hpBar: html`<i style="width:${hpPct.toFixed(1)}%"></i>`,
    });
    return html`<div class="battle-army-card battle-unit-row${garrison ? " garrison" : ""}" style="--nc:${color}">
        <span class="battle-unit-glyph unit-glyph small" style="--pc:${color}" title="${dominant.name}">${dominant.glyph}</span>
        <span class="battle-unit-body">
            <span class="battle-unit-top">
                <span class="battle-unit-name"><strong>${army.name}</strong>${parts.tag}${parts.flag}</span>
                <span class="battle-unit-hp">${hp}/${hpMax}</span>
            </span>
            <span class="battle-unit-stats">
                <span class="battle-stat">${texts.orgLabel}<span class="battle-stat-bg"><span class="battle-stat-org">${parts.orgBar}</span></span>${org}/${ORG_MAX}</span>
                <span class="battle-stat">${texts.hpLabel}<span class="battle-stat-bg"><span class="battle-stat-hp">${parts.hpBar}</span></span></span>
            </span>
        </span>
    </div>`;
}

function engagedSide(state: GameState, battle: StateBattle, side: BattleSide, texts: BattlefieldTexts): string {
    const cards = battle.engaged
        .filter((slot) => slot.side === side)
        .map((slot) => state.armies.get(slot.armyId))
        .filter((army): army is Army => army !== undefined)
        .map((army) => armyCard(state, army, texts))
        .join("");
    return cards || html`<div class="battle-empty">${texts.empty}</div>`;
}

function reinforcementSide(state: GameState, battle: StateBattle, side: BattleSide, texts: BattlefieldTexts): string {
    const rows = battle.reinforcements
        .filter((entry) => entry.side === side)
        .map((entry) => {
            const army = state.armies.get(entry.armyId);
            const dominant = army ? dominantGlyph(army) : null;
            const color = army ? nationDisplayColor(state, army.nation) : "var(--site-muted)";
            const parts = trustedParts({
                flag: army ? nationFlagHtmlFor(state, army.nation, 14) : "",
                eta: texts.eta(entry.eta),
                tip: escapeGameText(`${army?.name ?? ""} ${texts.chance(entry.chance)}`),
            });
            return html`<div class="battle-reinforce" style="--nc:${color}" title="${parts.tip}">
                <span class="battle-reinforce-glyph unit-glyph small" style="--pc:${color}" title="${dominant?.name ?? ""}">${dominant?.glyph ?? ""}</span>
                <span class="battle-reinforce-name"><strong>${army?.name ?? ""}</strong>${parts.flag}</span>
                <span class="battle-reinforce-meta">
                    <span class="battle-reinforce-chance">${texts.chanceShort(entry.chance)}</span>
                    <span class="battle-reinforce-eta${entry.eta === 0 ? " ready" : ""}">${parts.eta}</span>
                </span>
            </div>`;
        }).join("");
    return rows || html`<div class="battle-empty">${texts.none}</div>`;
}

function battleLogs(battle: StateBattle): string {
    return [...battle.logs].reverse().slice(0, 8).map((line) => {
        const turn = /^(第\s*\d+\s*回合|Turn\s*\d+)\s*[:：]\s*/.exec(line);
        if (turn) {
            const parts = trustedParts({ label: turn[1], text: line.slice(turn[0].length) });
            return html`<div class="battle-log-line"><strong class="battle-log-turn">${parts.label}</strong><span>${parts.text}</span></div>`;
        }
        const parts = trustedParts({ text: line });
        return html`<div class="battle-log-line"><span>${parts.text}</span></div>`;
    }).join("");
}

/** One sample-style side: engaged units on top, reinforcement queue below. */
function battleSideColumn(
    side: BattleSide,
    title: string,
    count: number,
    cards: string,
    reinforcements: string,
    texts: BattlefieldTexts,
    width: number,
): string {
    const parts = trustedParts({ cards, reinforcements });
    return html`<div class="battle-column ${side}">
        <div class="battle-list-head"><span>${title} (${count})</span><span>${texts.sideWidth(count, width)}</span></div>
        <div class="battle-unit-list">${parts.cards}</div>
        <div class="battle-reserve">
            <div class="battle-reserve-head">${texts.reinforcements}</div>
            <div class="battle-reinforce-list">${parts.reinforcements}</div>
        </div>
    </div>`;
}

/** Pure view of one state battle; no engine mutation or DOM access. */
export function battlefieldHtml(state: GameState, battle: StateBattle): string {
    const texts = battlefieldTexts(state, battle);
    const attackerColor = nationDisplayColor(state, battle.attacker);
    const defenderColor = nationDisplayColor(state, battle.defender);
    const attackerCount = battle.engaged.filter((slot) => slot.side === "attacker").length;
    const defenderCount = battle.engaged.length - attackerCount;
    const engagedTotal = attackerCount + defenderCount;
    const attackerShare = engagedTotal > 0 ? (attackerCount / engagedTotal) * 100 : 50;
    const defenderShare = 100 - attackerShare;
    const shownWidth = Math.min(battle.width, 12);
    const widthBlocks = (["attacker", "defender"] as const).flatMap((side) => {
        const used = side === "attacker" ? attackerCount : defenderCount;
        const shownUsed = Math.round((used / Math.max(1, battle.width)) * shownWidth);
        return Array.from({ length: shownWidth }, (_, slot) =>
            html`<span class="battle-width-block${slot < shownUsed ? ` ${side}` : ""}"></span>`);
    }).join("");
    const logs = battleLogs(battle);
    const landing = stateBattleIsLanding(state, battle)
        ? html`<span class="battle-landing-tag">${texts.landing}</span>` : "";
    const coalitionFlags = battle.attackers
        .filter((id) => id !== battle.attacker)
        .map((id) => nationFlagHtmlFor(state, id, 18))
        .join("");
    const coalitionParts = coalitionFlags ? trustedParts({ coalitionFlags }) : null;
    const coalition = coalitionParts ? html`<span class="battle-coalition">${coalitionParts.coalitionFlags}</span>` : "";
    const attackerColumn = battleSideColumn("attacker", texts.attacker, attackerCount,
        engagedSide(state, battle, "attacker", texts),
        reinforcementSide(state, battle, "attacker", texts), texts, battle.width);
    const defenderColumn = battleSideColumn("defender", texts.defender, defenderCount,
        engagedSide(state, battle, "defender", texts),
        reinforcementSide(state, battle, "defender", texts), texts, battle.width);
    const parts = trustedParts({
        turn: texts.turn,
        landing,
        widthTip: tooltipAttrs(texts.width, texts.widthBreakdown),
        tugTip: tooltipAttrs(texts.engaged, texts.engagedSides(attackerCount, defenderCount, battle.width)),
        attackerFlag: nationFlagHtmlFor(state, battle.attacker, 28),
        defenderFlag: nationFlagHtmlFor(state, battle.defender, 28),
        coalition,
        widthBlocks,
        attackerColumn,
        defenderColumn,
        logs: logs || html`<div class="battle-log-line">${texts.noLogs}</div>`,
    });
    return html`<div class="dialog-card battle-dialog" role="dialog" aria-modal="true" aria-label="${texts.title}" style="--atk:${attackerColor};--def:${defenderColor}">
        <div class="dialog-head">
            <div class="battle-heading">
                <h2>${texts.title}</h2>
                <span class="battle-result">${texts.result}</span>
                ${parts.landing}
                <span class="battle-turn">${parts.turn}</span>
            </div>
            <button type="button" class="btn btn-icon" data-action="battlefield-close" aria-label="${texts.close}">×</button>
        </div>
        <div class="battle-theater">
            <span class="battle-faction attacker">${parts.attackerFlag}<span>${texts.attackerName}</span>${parts.coalition}</span>
            <div class="battle-tug" style="--atk-share:${attackerShare.toFixed(1)}%;--def-share:${defenderShare.toFixed(1)}%" ${parts.tugTip}>
                <span class="battle-tug-fill attacker"></span>
                <span class="battle-tug-fill defender"></span>
                <strong class="battle-tug-value">${engagedTotal}</strong>
            </div>
            <span class="battle-faction defender"><span>${texts.defenderName}</span>${parts.defenderFlag}</span>
        </div>
        <div class="battle-width-row" ${parts.widthTip}>
            <strong>${texts.width}</strong>
            <span class="battle-width-blocks">${parts.widthBlocks}</span>
            <span>${texts.engagedSides(attackerCount, defenderCount, battle.width)}</span>
            <span class="battle-width-terrain">${texts.terrain}</span>
        </div>
        <div class="battle-columns">
            ${parts.attackerColumn}
            ${parts.defenderColumn}
        </div>
        <div class="battle-logs"><h3>${texts.logs}</h3><div class="battle-log-lines">${parts.logs}</div></div>
    </div>`;
}

/** Owns the battlefield overlay and keeps its view in sync with engine events. */
export class BattlefieldDialog {
    private readonly engine: GameEngine;
    private readonly el: HTMLElement;
    private stateId: number | null = null;

    constructor(engine: GameEngine, el: HTMLElement) {
        this.engine = engine;
        this.el = el;
    }

    get isOpen(): boolean {
        return !this.el.classList.contains("hidden");
    }

    open(stateId: number): void {
        if (!this.engine.state.battles.some((battle) => battle.stateId === stateId)) return;
        this.stateId = stateId;
        this.el.classList.remove("hidden");
        this.render();
    }

    close(): void {
        this.stateId = null;
        this.el.classList.add("hidden");
    }

    render(): void {
        if (this.stateId === null) return;
        const battle = this.engine.state.battles.find((entry) => entry.stateId === this.stateId);
        if (!battle) {
            this.close();
            return;
        }
        renderUiView(this.el, { html: battlefieldHtml(this.engine.state, battle) });
    }
}
