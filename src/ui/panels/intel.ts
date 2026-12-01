import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import type { Army } from "../../game/types/organization.ts";
import { isAtWar } from "../../game/diplomacy.ts";
import { infrastructureLevel, occupationGrowth, provinceFundsIncome, provinceResourceOutput, resourceYieldMultiplier, stateBuildingCapacity } from "../../game/economy.ts";
import { applyModifiers } from "../../game/modifiers/index.ts";
import type { ModifierContext, ModifierTraces } from "../../game/modifiers/index.ts";
import { armiesOfState } from "../../game/armies.ts";
import { supplyLevel } from "../../game/supply.ts";
import { canAttackState } from "../../game/stateBattle.ts";
import { regionTypeOf, terrainCityOf } from "../../game/regionType.ts";
import type { RegionType } from "../../game/regionType.ts";
import { entryCost, regimentHp } from "../../game/rules.ts";
import { BUILDING_PROFILES, INFRASTRUCTURE_MAX, STATE_BUILDING_KINDS } from "../../game/types/building.ts";
import { NEUTRAL } from "../../game/types/world.ts";
import type { BuildingKind } from "../../game/types/building.ts";
import type { Province } from "../../game/types/entities.ts";
import { BIOME_ZH, ownerColor, ownerName } from "../common.ts";
import { BIOME_PROFILES } from "../../game/terrain/biome.ts";
import type { Biome } from "../../game/terrain/biome.ts";
import { escapeGameText, game, gameText, html, iconMaskStyle, signClass } from "../../common/text/text.ts";
import { tooltipAttrs } from "../../common/dom/tooltip.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { paintTerrainThumbs } from "../terrainThumb.ts";
import { tendencyBadge } from "../tendency.ts";
import { traceLines } from "../modifierLines.ts";
import { scopedTexts, trustedParts } from "../../common/dom/view.ts";
import { t } from "../../i18n/index.ts";

function intelTexts() {
    const s = scopedTexts("panels.intel.", {
        help: ["help"],
        helpTitle: ["helpTitle"],
        stateTitle: ["state.title"],
        provinceTitle: ["province.title"],
        areaState: ["area.state"],
        areaProvince: ["area.province"],
        kindCapital: ["kind.capital"],
        kindCity: ["kind.city"],
        regionRemoteRural: ["region.remoteRural"],
        regionDevelopedRural: ["region.developedRural"],
        regionRemoteCity: ["region.remoteCity"],
        regionDevelopedCity: ["region.developedCity"],
        regionMetropolis: ["region.metropolis"],
        weatherDeepSnow: ["weather.deepSnow"],
        weatherLightSnow: ["weather.lightSnow"],
        weatherNone: ["weather.none"],
        supplyAbundant: ["supply.abundant"],
        supplyLimited: ["supply.limited"],
        supplyScarce: ["supply.scarce"],
        supplyLevelTitle: ["supply.levelTitle"],
        supplyTip: ["supply.tip"],
        deployment: ["deployment"],
        war: ["war"],
        peace: ["peace"],
        fieldController: ["field.controller"],
        fieldLegalOwner: ["field.legalOwner"],
        fieldTendency: ["field.tendency"],
        fieldEntryCost: ["field.entryCost"],
        fieldWeather: ["field.weather"],
        impassable: ["impassable"],
        applicabilityNoState: ["applicability.noState"],
        applicabilityDifferentOwner: ["applicability.differentOwner"],
        applicabilityNeutral: ["applicability.neutral"],
        applicabilitySameOwner: ["applicability.sameOwner"],
        modifiersButton: ["modifiers.button"],
        none: ["none"],
        stateHeading: ["state.heading"],
        fieldStateCenter: ["field.stateCenter"],
        fieldControl: ["field.control"],
        stateGoConstruction: ["state.goConstruction"],
        stateGoAssign: ["state.goAssign"],
        stateGoBattle: ["state.goBattle"],
        stateGoAttack: ["state.goAttack"],
        stateGoAttackTip: ["state.goAttackTip"],
    });
    return {
        ...s,
        emptyHint: (area: string) => t("panels.intel.empty.hint", { area }),
        provinceCount: (count: number) => t("panels.intel.state.provinceCount", { count }),
        stateSelection: (province: string, controller: string, legal: string) =>
            t("panels.intel.state.selection", { province, controller, legal }),
        deployCompact: (regiments: number, hp: number, org: number) =>
            t("panels.intel.deployCompact", { regiments, hp, org }),
        tagTerrain: (value: string) => t("panels.intel.tag.terrain", { value }),
        tagIncome: (value: string) => t("panels.intel.tag.income", { value }),
        supplyValue: (percent: number, level: string) => t("panels.intel.supply.value", { percent, level }),
        modifiersTitle: (name: string) => t("panels.intel.modifiers.title", { name }),
        modifiersDeposits: (params: {
            raw: number; rawOutput: string; food: number; foodOutput: string;
            infrastructure: number; yield: string; occupation: string;
        }) => t("panels.intel.modifiers.deposits", params),
        modifiersBody: (params: {
            level: number; max: number; effects: string; applicability: string; deposits: string;
        }) => t("panels.intel.modifiers.body", params),
        buildingBody: (params: { count: string; pending: number; desc: string; points: number; detail: string }) =>
            t("panels.intel.building.body", params),
        stateMultiplier: (effects: string) => t("panels.intel.state.multiplier", { effects }),
        stateControlValue: (value: string) => t("panels.intel.state.controlValue", { value }),
        stateModifiers: (lines: string) => t("panels.intel.state.modifiers", { lines }),
        factoryCounts: (prod: number, idle: number) => t("panels.intel.state.factoryCounts", { prod, idle }),
    };
}
type IntelTexts = ReturnType<typeof intelTexts>;

function regionLabel(text: IntelTexts, type: RegionType): string {
    if (type === "remoteRural") return text.regionRemoteRural;
    if (type === "developedRural") return text.regionDevelopedRural;
    if (type === "remoteCity") return text.regionRemoteCity;
    if (type === "developedCity") return text.regionDevelopedCity;
    return text.regionMetropolis;
}

/** Units are state-level; a province only shows them at its state centre. */
function armyAt(state: GameState, site: number): Army | null {
    const province = state.provinces[site];
    const region = province.stateId >= 0 ? state.states[province.stateId] : null;
    if (!region || region.center !== site) return null;
    return armiesOfState(state, region.id).find((army) => army.nation === province.owner) ?? null;
}

/** Static pseudo-3D terrain thumbnail; its corner info carries the terrain modifiers. */
function terrainViewHtml(province: Province, biome: Biome, text: IntelTexts): string {
    const name = BIOME_ZH[biome] ?? BIOME_PROFILES[biome].name;
    const terrainCost = BIOME_PROFILES[biome].terrainCost;
    const terrainLine = text.tagTerrain(terrainCost.toFixed(2));
    const city = terrainCityOf(province);
    const body = [terrainLine, text.tagIncome(`+${Math.round(provinceFundsIncome(province) * 10) / 10}`)].join("\n");
    const parts = trustedParts({ tip: tooltipAttrs(name, body) });
    return html`<div class="intel-terrain-view">
        <canvas class="intel-terrain-canvas" width="96" height="64" data-terrain-thumb="${biome}" data-terrain-site="${province.site}" data-terrain-city="${city}" role="img" aria-label="${name}"></canvas>
        <button type="button" class="intel-help intel-info intel-terrain-info" aria-label="${name}" data-focus-key="province-${province.site}-terrain" ${parts.tip}>i</button>
    </div>`;
}

function modifiersHtml(state: GameState, province: Province, text: IntelTexts): string {
    const region = state.states[province.stateId];
    const infrastructure = infrastructureLevel(state, province.site);
    const applicability = !region ? text.applicabilityNoState
        : state.provinces[region.center].owner !== province.owner ? text.applicabilityDifferentOwner
            : province.owner === NEUTRAL ? text.applicabilityNeutral
                : text.applicabilitySameOwner;
    const title = text.modifiersTitle(escapeGameText(province.name));
    const output = provinceResourceOutput(state, province);
    const deposits = text.modifiersDeposits({
        raw: province.deposits.raw, rawOutput: output.raw.toFixed(2),
        food: province.deposits.food,
        foodOutput: (output.food + output.farmFood).toFixed(2),
        infrastructure: output.infrastructure,
        yield: resourceYieldMultiplier(output.infrastructure).toFixed(2),
        occupation: output.occupation.toFixed(2),
    });
    // The same registered traces that drive construction, movement and supply
    // rules also produce the hover lines, so display and calculation cannot drift.
    const ctx: ModifierContext = { state, nationId: province.owner, provinceSite: province.site };
    const traces: ModifierTraces = {
        factoryOutput: applyModifiers("factoryOutput", 1, ctx),
        constructionSpeed: applyModifiers("constructionSpeed", 1, ctx),
        movementCost: applyModifiers("movementCost", 1, ctx),
        supply: applyModifiers("supply", 0, ctx),
    };
    const effects = traceLines(traces, "factoryOutput", "constructionSpeed", "movementCost", "supply");
    const body = text.modifiersBody({
        level: infrastructure, max: INFRASTRUCTURE_MAX,
        effects, applicability, deposits,
    });
    const label = gameText(title, "plain", null);
    const parts = trustedParts({ tip: tooltipAttrs(title, body) });
    return html`<button type="button" class="intel-help intel-modifiers" aria-label="${label}" data-focus-key="province-${province.site}-modifiers" ${parts.tip}>${text.modifiersButton}</button>`;
}

function buildingCardHtml(kind: BuildingKind, built: number, limit: number, pending: number, focusKey: string, text: IntelTexts, detail = ""): string {
    const profile = BUILDING_PROFILES[kind];
    const count = pending > 0 ? `${built}+${pending}/${limit}` : `${built}/${limit}`;
    const countHtml = pending > 0
        ? html`${built}<span class="building-pending">+${pending}</span>/${limit}`
        : html`${built}/${limit}`;
    const title = game`[[${kind}]]`;
    const body = text.buildingBody({
        count, pending, desc: profile.desc, points: profile.constructionPoints,
        detail: detail ? `\n${detail}` : "",
    });
    const label = gameText(`${title}：${body}`, "plain", null);
    const parts = trustedParts({
        tip: tooltipAttrs(title, body),
        icon: iconMaskStyle(profile.icon),
        count: countHtml,
    });
    return html`<span class="intel-building-card${pending > 0 ? " pending" : ""}" tabindex="0" role="img" aria-label="${label}" data-focus-key="${focusKey}" ${parts.tip}>
        <span class="building-icon" aria-hidden="true" ${parts.icon}></span>
        <span class="intel-building-count">${parts.count}</span>
    </span>`;
}

function stateSectionHtml(state: GameState, province: Province, text: IntelTexts): string {
    if (province.stateId < 0) return "";
    const region = state.states[province.stateId];
    const center = state.provinces[region.center];
    const capacity = region.provinces.length;
    const controlled = region.provinces.filter((site) => state.provinces[site].owner === center.owner).length;
    const stateCtx: ModifierContext = { state, nationId: center.owner, provinceSite: region.center };
    const stateTraces: ModifierTraces = {
        factoryOutput: applyModifiers("factoryOutput", 1, stateCtx),
        constructionSpeed: applyModifiers("constructionSpeed", 1, stateCtx),
        resourceYield: applyModifiers("resourceYield", 1, stateCtx),
        supply: applyModifiers("supply", 0, stateCtx),
    };
    const stateEffects = traceLines(stateTraces, "factoryOutput", "constructionSpeed", "resourceYield", "supply");
    const buildings = STATE_BUILDING_KINDS.map((kind) => {
        const { built, pending, limit } = stateBuildingCapacity(state, region, kind);
        const detail = kind === "infrastructure" ? text.stateModifiers(stateEffects) : "";
        return buildingCardHtml(kind, built, limit, pending, `state-${region.id}-${kind}`, text, detail);
    }).join("");
    const badge = center.owner > 0 ? trustedParts({ badge: tendencyBadge(state.nations[center.owner], state) }) : null;
    const tendencyRow = badge
        ? html`<div class="kv-row"><dt>${text.fieldTendency}</dt><dd>${badge.badge}</dd></div>`
        : "";
    const factoryRow = html`<div class="kv-row"><dt>${"[[factory]]"}</dt><dd>${text.factoryCounts(region.prodFactories, region.factories - region.prodFactories)}</dd></div>`;
    const battle = state.battles.find((entry) => entry.stateId === region.id);
    const attackParts = trustedParts({ tip: tooltipAttrs(text.stateGoAttack, text.stateGoAttackTip) });
    const attack = center.owner !== 0 && canAttackState(state, 0, region.id)
        ? html`<button class="btn btn-sm" data-action="attack-state" data-state="${region.id}" ${attackParts.tip}>${text.stateGoAttack}</button>`
        : "";
    const buttons = [
        center.owner === 0 ? html`<button class="btn btn-sm" data-action="open-assign" data-state="${region.id}">${text.stateGoAssign}</button>` : "",
        battle ? html`<button class="btn btn-sm" data-action="open-battle" data-state="${region.id}">${text.stateGoBattle}</button>` : "",
        attack,
        center.owner === 0 || province.owner === 0 ? html`<button class="btn btn-sm" data-action="open-construction">${text.stateGoConstruction}</button>` : "",
    ].join("");
    const parts = trustedParts({ tendencyRow, buildings, factoryRow, buttons });
    return html`<div class="state-section">
        <div class="deploy-head"><span class="intel-state-heading"><span>${text.stateHeading}</span><span>${region.name}</span></span></div>
        <dl class="kv">
            <div class="kv-row"><dt>${text.fieldStateCenter}</dt><dd>${center.name}，${ownerName(state, center.owner)}</dd></div>
            <div class="kv-row"><dt>${text.fieldControl}</dt><dd>${text.stateControlValue(`${controlled}/${capacity}`)}</dd></div>
            ${parts.tendencyRow}
            ${parts.factoryRow}
        </dl>
        <div class="intel-building-cards">${parts.buildings}</div>
        ${parts.buttons}
    </div>`;
}

export interface IntelViewContext {
    readonly state: GameState;
    readonly mode: "province" | "state";
}

/** Pure view builder: province/state intelligence panel. */
export function intelView(ctx: IntelViewContext): PanelView {
    const { state, mode } = ctx;
    const text = intelTexts();
    const help = { title: text.helpTitle, body: text.help };
    const site = state.selected;
    if (site === null) {
        return {
            head: panelHead({ title: mode === "state" ? text.stateTitle : text.provinceTitle, help }),
            body: html`<div class="empty-hint">${text.emptyHint(mode === "state" ? text.areaState : text.areaProvince)}</div>`,
        };
    }

    const province = state.provinces[site];
    if (mode === "state" && province.stateId >= 0) {
        const region = state.states[province.stateId];
        const center = state.provinces[region.center];
        const ownerPill = html`<span class="owner-pill" style="--pc:${ownerColor(state, center.owner)}">${ownerName(state, center.owner)}</span>`;
        const modifiers = modifiersHtml(state, province, text);
        const stateSection = stateSectionHtml(state, province, text);
        const parts = trustedParts({ modifiers, stateSection });
        return {
            head: panelHead({ title: text.stateTitle, help, extras: ownerPill }),
            body: html`<div class="prov-title">${region.name}<span class="prov-kind">${text.provinceCount(region.provinces.length)}</span></div>
                <div class="intel-selection"><span>${text.stateSelection(province.name, ownerName(state, province.owner), ownerName(state, province.legalOwner))}</span>${parts.modifiers}</div>
                ${parts.stateSection}`,
        };
    }

    const biome = state.terrain.biomeAt(site);
    const profile = BIOME_PROFILES[biome];
    const snow = state.terrain.snowCover[site];
    const occupant = armyAt(state, site);
    const regionType = regionTypeOf(province);
    const kindLabel = regionType ? regionLabel(text, regionType) : text.areaProvince;
    const snowText = snow === 2 ? text.weatherDeepSnow : snow === 1 ? text.weatherLightSnow : text.weatherNone;
    const supply = supplyLevel(state, site);
    const supplyText = supply >= 0.8 ? text.supplyAbundant : supply >= 0.5 ? text.supplyLimited : text.supplyScarce;
    const supplyClass = supply >= 0.8 ? "good" : supply >= 0.5 ? "mid" : "bad";
    const isCore = province.owner !== NEUTRAL && province.coreNation === province.owner;
    const occGrowth = occupationGrowth(state, province, province.owner);
    const ownerPill = html`<span class="owner-pill" style="--pc:${ownerColor(state, province.owner)}">${ownerName(state, province.owner)}</span>`;
    const occupationRow = province.owner !== NEUTRAL && !isCore ? html`<div class="kv-row"><dt>${"[[occupation]]"}</dt><dd>
        <div class="garrison-bar occ"><i style="width:${province.occupation}%"></i></div>
        ${Math.floor(province.occupation)}%<span class="garrison-note ${signClass(String(occGrowth))}">${occGrowth >= 0 ? "+" : ""}${occGrowth.toFixed(0)}/${"[[turn]]"}</span>
    </dd></div>` : "";
    const presence = occupant ? html`<div class="army-presence">
        <span class="army-presence-label">${text.deployment}</span>
        <span>${text.deployCompact(occupant.regiments.length, regimentHp(occupant), Math.round(occupant.org))}</span>
    </div>` : "";
    const warTag = province.owner !== NEUTRAL && province.owner !== 0
        ? html`<span class="tag">${isAtWar(state, 0, province.owner) ? text.war : text.peace}</span>` : "";
    const badge = province.owner > 0 ? trustedParts({ badge: tendencyBadge(state.nations[province.owner], state) }) : null;
    const tendencyRow = badge
        ? html`<div class="kv-row"><dt>${text.fieldTendency}</dt><dd>${badge.badge}</dd></div>`
        : "";
    const modifiers = modifiersHtml(state, province, text);
    const stateSection = stateSectionHtml(state, province, text);
    const parts = trustedParts({
        terrain: terrainViewHtml(province, biome, text),
        supplyTip: tooltipAttrs(text.supplyLevelTitle, text.supplyTip),
        warTag,
        modifiers,
        tendencyRow,
        occupationRow,
        presence,
        stateSection,
    });

    return {
        head: panelHead({ title: text.provinceTitle, help, extras: ownerPill }),
        body: html`<div class="prov-title">${province.name}<span class="prov-kind">${kindLabel}</span></div>
            <div class="tag-row">
                ${parts.terrain}
                <span class="tag">${BIOME_ZH[biome] ?? profile.name}</span>
                <span class="tag supply-${supplyClass}" ${parts.supplyTip}>${text.supplyValue(Math.round(supply * 100), supplyText)}</span>
                ${parts.warTag}
                ${parts.modifiers}
            </div>
            <dl class="kv">
                <div class="kv-row"><dt>${text.fieldController}</dt><dd>${ownerName(state, province.owner)}</dd></div>
                <div class="kv-row"><dt>${text.fieldLegalOwner}</dt><dd>${ownerName(state, province.legalOwner)}</dd></div>
                ${parts.tendencyRow}
                ${parts.occupationRow}
                <div class="kv-row"><dt>${text.fieldEntryCost}</dt><dd>${state.terrain.passable[site] ? entryCost(state, site).toFixed(2) : text.impassable}</dd></div>
                <div class="kv-row"><dt>${text.fieldWeather}</dt><dd>${snowText}</dd></div>
            </dl>
            ${parts.presence}${parts.stateSection}`,
    };
}

/** Province/state intelligence panel (left dock). */
export class IntelPanel {
    private readonly engine: GameEngine;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#intel-panel") as HTMLElement);

    constructor(engine: GameEngine) {
        this.engine = engine;
    }

    render(mode: "province" | "state" | "resource"): void {
        if (mode === "resource" || this.engine.state.selected === null) {
            this.shell.hide();
            return;
        }
        this.shell.show();
        this.shell.render(intelView({ state: this.engine.state, mode }));
        paintTerrainThumbs(this.shell.el);
    }
}
