import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import type { UnitKind } from "../../game/types/unit.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { canTrain } from "../../game/economy.ts";
import { armyAt, regimentHp } from "../../game/rules.ts";
import { armyUnitCap, nationUnitCount, provinceComposition, PROVINCE_STANCES } from "../../game/provinceArmy.ts";
import { ORG_MAX } from "../../game/types/organization.ts";
import { MAX_HP, REGIMENT_CAP, UNIT_KINDS, UNIT_PROFILES } from "../../game/types/unit.ts";
import { t } from "../../i18n/index.ts";
import { escapeGameText, game, html } from "../text.ts";
import { tooltipAttrs } from "../tooltip.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { gameHtml, scopedTexts, trustedParts } from "../view.ts";

function deployTexts() {
    const base = scopedTexts("panels.deploy.", {
        title: ["title"],
        helpTitle: ["helpTitle"],
        help: ["help"],
        ended: ["ended"],
        noTarget: ["noTarget"],
        stance: ["stance"],
        stanceColon: ["stanceColon"],
        stanceAuto: ["stance.auto"],
        stanceAutoTip: ["stance.autoTip"],
        stanceDefend: ["stance.defend"],
        stanceDefendTip: ["stance.defendTip"],
        stanceAttack: ["stance.attack"],
        stanceAttackTip: ["stance.attackTip"],
        composition: ["composition"],
        armyGroup: ["armyGroup"],
        armyFallback: ["armyFallback"],
        closeSelection: ["closeSelection"],
        orgLabel: ["orgLabel"],
        hpLabel: ["hpLabel"],
        fieldCap: ["fieldCap"],
        removeOne: ["removeOne"],
        removeOneTip: ["removeOneTip"],
        clear: ["clear"],
        clearTip: ["clearTip"],
        garrison: ["garrison"],
        unitTypes: ["unitTypes"],
        hint: ["hint"],
    });
    return {
        ...base,
        status: (count: number, cap: number) => t("panels.deploy.status", { count, cap }),
        unitDetail: (params: { cost: string; upkeep: string; atk: number; def: number }) =>
            t("panels.deploy.unitDetail", params),
        compositionCount: (name: string, count: number) => t("panels.deploy.compositionCount", { name, count }),
        noFunds: t("panels.deploy.noFunds"),
        atCap: t("panels.deploy.atCap"),
    };
}
type DeployTexts = ReturnType<typeof deployTexts>;

function unitButton(state: GameState, kind: UnitKind, color: string, atCap: boolean, texts: DeployTexts): string {
    const up = UNIT_PROFILES[kind];
    const affordable = canTrain(state, 0, kind);
    const costParts = [game`[[funds:${up.cost}]]`];
    if (up.industryCost > 0) costParts.push(game`[[industry:${up.industryCost}]]`);
    const upkeepParts = [game`[[funds:${up.upkeep}]]`, game`[[food:${up.foodUpkeep}]]`];
    if (up.industryUpkeep > 0) upkeepParts.push(game`[[industry:${up.industryUpkeep}]]`);
    const detail = `${up.desc}\n\n${texts.unitDetail({
        cost: costParts.join(" · "), upkeep: upkeepParts.join(" · "), atk: up.atk, def: up.def,
    })}${atCap ? `\n\n${texts.atCap}` : affordable ? "" : `\n\n${texts.noFunds}`}`;
    const parts = trustedParts({
        tip: tooltipAttrs(escapeGameText(up.name), detail),
        cost: gameHtml(game`[[funds:${up.cost}]]`),
    });
    return html`<button class="deploy-kind" draggable="true" data-drag-kind="${kind}" style="--nc:${color}" ${parts.tip}>
        <span class="unit-glyph small" style="--pc:${color}">${up.glyph}</span>
        <span class="deploy-kind-name">${up.name}</span>
        <span class="deploy-kind-count">${parts.cost}</span>
    </button>`;
}

/** Province army workbench: draggable unit palette only; province command lives in the top-right panel. */
export function deployView(state: GameState): PanelView {
    const text: DeployTexts = deployTexts();
    const head = panelHead({
        title: text.title,
        help: { title: text.helpTitle, body: text.help },
        status: text.status(nationUnitCount(state, 0), armyUnitCap(state, 0)),
    });
    if (state.winner !== null) {
        return { head, body: html`<div class="empty-hint">${text.ended}</div>` };
    }

    const player = state.nations[0];
    const color = nationDisplayColor(state, 0);
    const atCap = nationUnitCount(state, 0) >= armyUnitCap(state, 0);
    const trainRows = UNIT_KINDS.map((kind) => unitButton(state, kind, color, atCap, text)).join("");
    const parts = trustedParts({
        funds: gameHtml(game`[[funds:${Math.floor(player.funds)}]]`),
        rows: trainRows,
    });

    return {
        head,
        body: html`<div class="deploy-section">
            <div class="deploy-pane province-palette">
                <div class="deploy-pane-head"><span>${text.unitTypes}</span><span>${parts.funds}</span></div>
                <div class="deploy-pane-body">${parts.rows}</div>
            </div>
            <p class="micro-hint">${text.hint}</p>
        </div>`,
    };
}

/** Compact selection-bound editor shown at the top right, outside the dock. */
function armyEditView(state: GameState): PanelView {
    const text = deployTexts();
    const site = state.selected;
    const province = site !== null ? state.provinces[site] ?? null : null;
    const army = province && site !== null ? armyAt(state, site) : null;
    const owner = army?.nation ?? province?.owner ?? 0;
    const color = nationDisplayColor(state, owner);
    const editable = !!province && state.winner === null
        && province.owner === 0 && (!army || army.nation === 0);
    const hasArmy = !!army && army.regiments.length > 0;
    const composition = hasArmy && site !== null ? provinceComposition(state, site) : [];
    const stance = province?.stance ?? "auto";
    const nextStance = PROVINCE_STANCES[(PROVINCE_STANCES.indexOf(stance) + 1) % PROVINCE_STANCES.length] ?? "auto";
    const stanceLabel = stance === "auto" ? text.stanceAuto : stance === "defend" ? text.stanceDefend : text.stanceAttack;
    const stanceTip = stance === "auto" ? text.stanceAutoTip : stance === "defend" ? text.stanceDefendTip : text.stanceAttackTip;
    const rows = composition.map((entry) => {
        const profile = UNIT_PROFILES[entry.kind];
        const removeParts = trustedParts({ tip: tooltipAttrs(text.removeOne, text.removeOneTip) });
        const remove = editable
            ? html`<button type="button" class="arm-edit-remove" data-action="disband-regiment" data-kind="${entry.kind}" ${removeParts.tip}>-</button>`
            : "";
        const parts = trustedParts({
            tip: tooltipAttrs(profile.name, text.compositionCount(profile.name, entry.count)),
            remove,
        });
        return html`<div class="arm-edit-row">
            <span class="unit-glyph small" style="--pc:${color}" ${parts.tip}>${profile.glyph}</span>
            <span class="arm-edit-count">×${entry.count}</span>
            ${parts.remove}
        </div>`;
    }).join("");
    const stanceTipParts = trustedParts({ tip: tooltipAttrs(text.stance, stanceTip) });
    const stanceControl = editable
        ? html`<span class="arm-edit-stance-group"><span class="arm-edit-stance-label">${text.stanceColon}</span><button type="button" class="arm-edit-stance" data-action="province-stance" data-stance="${nextStance}" data-focus-key="army-stance" ${stanceTipParts.tip}>( ${stanceLabel} )</button></span>`
        : "";
    const closeParts = trustedParts({ tip: tooltipAttrs(text.closeSelection, "") });
    const extras = html`<span class="arm-edit-province" style="--nc:${color}">${province?.name ?? text.noTarget}</span>
        <button type="button" class="arm-edit-close" data-action="selection-clear" ${closeParts.tip}>×</button>`;
    const head = panelHead({ title: text.armyGroup, extras });
    const hp = hasArmy && army ? regimentHp(army) : 0;
    const hpMax = hasArmy && army ? army.regiments.length * MAX_HP : 0;
    const org = hasArmy && army ? Math.round(army.org) : 0;
    const garrison = province?.garrison ?? 0;
    const garrisonMax = province?.garrisonMax ?? 0;
    const garrisonPercent = garrisonMax > 0 ? Math.max(0, Math.min(100, Math.round((garrison / garrisonMax) * 100))) : 0;
    const detailParts = trustedParts({ rows });
    const detail = hasArmy
        ? html`<div class="arm-edit-grid">${detailParts.rows}</div>
            <dl class="arm-edit-stats">
                <div><dt>${text.orgLabel}</dt><dd>${org}/${ORG_MAX}</dd></div>
                <div><dt>${text.hpLabel}</dt><dd>${hp}/${hpMax}</dd></div>
                <div><dt>${text.fieldCap}</dt><dd>${army!.regiments.length}/${REGIMENT_CAP}</dd></div>
            </dl>`
        : html`<div class="arm-edit-garrison">
            <div class="arm-edit-garrison-row"><span>${text.garrison}</span><span>${garrison}/${garrisonMax}</span></div>
            <div class="arm-edit-hp-track" role="img" aria-label="${garrisonPercent}%"><i style="width:${garrisonPercent}%"></i></div>
            <dl class="arm-edit-stats">
                <div><dt>${text.fieldCap}</dt><dd>0/${REGIMENT_CAP}</dd></div>
            </dl>
        </div>`;
    const parts = trustedParts({ stance: stanceControl, detail });
    return {
        head,
        body: html`<div class="arm-edit-army">
            <div class="arm-edit-army-head">
                <strong class="arm-edit-name">${hasArmy && army ? army.name : text.armyFallback}</strong>
                ${parts.stance}
            </div>
            ${parts.detail}
        </div>`,
    };
}

/** Province army editor (independent compact panel near the top right). */
export class ArmyEditPanel {
    private readonly engine: GameEngine;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#army-edit-panel") as HTMLElement);

    constructor(engine: GameEngine) {
        this.engine = engine;
    }

    render(): void {
        this.shell.render(armyEditView(this.engine.state));
    }
}

/** Province army workbench (dock tab 1). */
export class DeployPanel {
    private readonly engine: GameEngine;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#deploy-panel") as HTMLElement);

    constructor(engine: GameEngine) {
        this.engine = engine;
        this.shell.el.addEventListener("dragstart", (event) => {
            const button = (event.target as HTMLElement).closest<HTMLElement>("[data-drag-kind]");
            if (!button || !(event instanceof DragEvent)) return;
            event.dataTransfer?.setData("text/plain", button.dataset.dragKind ?? "");
            if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
        });
    }

    setHidden(hidden: boolean): void {
        if (hidden) this.shell.hide();
        else this.shell.show();
    }

    render(): void {
        this.shell.render(deployView(this.engine.state));
    }
}