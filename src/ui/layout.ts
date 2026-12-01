import { MAP_SIZES, NATION_COUNT_MAX } from "../types/settings.ts";
import { DEFAULT_TERRAIN_PARAMS } from "../game/terrain/biome.ts";
import { AI_TENDENCY_IDS, tendencyProfileOf } from "../game/ai/tendencies/index.ts";
import { t } from "../i18n/index.ts";
import type { MessageKey } from "../i18n/index.ts";
import { html, iconMaskStyle, rawHtml } from "../common/text/text.ts";
import { tooltipAttrs } from "../common/dom/tooltip.ts";
import { renderUiView, resolveTexts, scopedTexts, trustedParts } from "../common/dom/view.ts";
import type { UiView } from "../common/dom/view.ts";

/** Preset line-ups; anything else goes through the custom slider. */
const NATION_COUNT_PRESETS = [2, 3, 5, 6, 10] as const;
const MAP_CELL_PRESETS = [600, 1500, 2400] as const;
const DEFAULT_NATION_COUNT = 6;
const DEFAULT_MAP_CELLS = MAP_SIZES.standard.cells;
const MAP_CELLS_MIN = 600;
const MAP_CELLS_MAX = 3000;

/** Decorative icons for the pause menu; labels stay text-only for i18n/a11y. */
const PAUSE_ICONS = {
    resume: rawHtml(`<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3.2 12.6 8 5 12.8Z"/></svg>`),
    load: rawHtml(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 4.4h3.6l1.2 1.6h6.8v6.4H2.2Z"/><path d="M8 9v3.2m0 0 1.8-1.8M8 12.2 6.2 10.4"/></svg>`),
    export: rawHtml(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.4v6.8m0 0 2.2-2.2M8 9.2 5.8 7"/><path d="M2.8 11.2v1.4c0 .5.4.9.9.9h8.6c.5 0 .9-.4.9-.9v-1.4"/></svg>`),
    settings: rawHtml(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.3"/><path d="M8 1.6v1.5m0 9.8v1.5M1.6 8h1.5m9.8 0h1.5M3.4 3.4l1.1 1.1m7 7 1.1 1.1m0-9.2-1.1 1.1m-7 7-1.1 1.1"/></svg>`),
    newGame: rawHtml(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><rect x="2.4" y="2.4" width="11.2" height="11.2" rx="2"/><path d="M8 5.2v5.6M5.2 8h5.6"/></svg>`),
    mainMenu: rawHtml(`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.4 7.2 8 2.6l5.6 4.6v5.4a.8.8 0 0 1-.8.8H3.2a.8.8 0 0 1-.8-.8Z"/><path d="M6.2 13.4V9.4h3.6v4"/></svg>`),
} as const;

/** Resolved at call time so a locale switch is visible on the next mount. */
function balanceTip(): string {
    return t("misc.layout.balanceTip");
}

function randomModeTip(): string {
    return t("misc.layout.newgame.randomModeHelp");
}

export function defaultHint(): string {
    return t("misc.layout.defaultHint");
}

interface TerrainSlider {
    readonly key: "seaLevel" | "basePeriod" | "elevationExponent" | "moistureContrast" | "freqMultiplier";
    readonly label: MessageKey;
    readonly min: number;
    readonly max: number;
    readonly step: number;
    readonly digits: number;
}

const TERRAIN_SLIDERS: readonly TerrainSlider[] = [
    { key: "seaLevel", label: "misc.layout.terrain.seaLevel", min: 0.05, max: 0.45, step: 0.01, digits: 2 },
    { key: "basePeriod", label: "misc.layout.terrain.basePeriod", min: 2, max: 10, step: 0.5, digits: 1 },
    { key: "elevationExponent", label: "misc.layout.terrain.elevationExponent", min: 1, max: 4, step: 0.1, digits: 1 },
    { key: "moistureContrast", label: "misc.layout.terrain.moistureContrast", min: 1, max: 3, step: 0.1, digits: 1 },
    { key: "freqMultiplier", label: "misc.layout.terrain.freqMultiplier", min: 1.5, max: 3, step: 0.1, digits: 1 },
];

/** One slider row; the dynamic label key is resolved before the template. */
function terrainSliderView(slider: TerrainSlider): UiView {
    const label = t(slider.label);
    const value = DEFAULT_TERRAIN_PARAMS[slider.key];
    return { html: html`<div class="field slider-field">
            <label for="terrain-${slider.key}">${label} <b data-terrain-out="${slider.key}">${value.toFixed(slider.digits)}</b></label>
            <input id="terrain-${slider.key}" type="range" data-terrain="${slider.key}" data-digits="${slider.digits}" min="${slider.min}" max="${slider.max}" step="${slider.step}" value="${value}" disabled />
        </div>` };
}

function terrainRowsView(): UiView {
    const rows = TERRAIN_SLIDERS.map((slider) => terrainSliderView(slider).html).join("");
    const parts = trustedParts({ rows });
    return { html: html`${parts.rows}` };
}

/** Static HUD / overlay skeleton; all dynamic content is rendered by ui modules. */
export function mountLayout(app: HTMLElement): void {
    const hint = defaultHint();
    const layout = scopedTexts("misc.layout.", {
        dayPill: ["dayPill"],
        stability: ["resource.stability"],
        manpower: ["resource.manpower"],
        industry: ["resource.industry"],
        raw: ["resource.raw"],
        food: ["resource.food"],
        politics: ["resource.politics"],
        actionHome: ["action.home"],
        actionReport: ["action.report"],
        actionManual: ["action.manual"],
        actionMute: ["action.mute"],
        actionSettings: ["action.settings"],
        actionNewGame: ["action.newGame"],
        actionPause: ["action.pause"],
        pauseTitle: ["pause.title"],
        pauseHint: ["pause.hint"],
        pauseResume: ["pause.resume"],
        pauseLoad: ["pause.load"],
        pauseExport: ["pause.export"],
        pauseSettings: ["pause.settings"],
        pauseNewGame: ["pause.newGame"],
        pauseMainMenu: ["pause.mainMenu"],
        claimBanner: ["claimBanner"],
        closeSettings: ["action.closeSettings"],
        settingsColorMode: ["settings.colorMode"],
        settingsDeepZoom: ["settings.deepZoom"],
        settingsDeepZoomHint: ["settings.deepZoomHint"],
        settingsShowFps: ["settings.showFps"],
        settingsShowFpsHint: ["settings.showFpsHint"],
        settingsExport: ["settings.export"],
        settingsImport: ["settings.import"],
        settingsRestoreDefaults: ["settings.restoreDefaults"],
        settingsResetColor: ["settings.resetColor"],
        settingsColorNote: ["settings.colorNote"],
        dockToggleTip: ["dock.toggleTip"],
        dockCollapse: ["dock.collapse"],
        tabDeploy: ["tab.deploy"],
        tabConstruction: ["tab.construction"],
        tabPolicy: ["tab.policy"],
        tabDiplomacy: ["tab.diplomacy"],
        tabTrade: ["tab.trade"],
        tabExpansion: ["tab.expansion"],
        mapLegend: ["mapLegend"],
        nationDetail: ["nationDetail"],
        layers: ["layers"],
        mapMode: ["mapMode"],
        layerProvince: ["layer.province"],
        layerProvinceHint: ["layer.provinceHint"],
        layerState: ["layer.state"],
        layerStateHint: ["layer.stateHint"],
        layerResource: ["layer.resource"],
        layerResourceHint: ["layer.resourceHint"],
        zoomIn: ["zoom.in"],
        zoomOut: ["zoom.out"],
        zoomFit: ["zoom.fit"],
        startTagline: ["start.tagline"],
        startImportSave: ["start.importSave"],
        actionHowto: ["action.howto"],
        summaryArmiesTitle: ["summary.armiesTitle"],
        summaryArmies: ["summary.armies"],
        summaryEconomyTitle: ["summary.economyTitle"],
        summaryEconomy: ["summary.economy"],
        summaryCommandTitle: ["summary.commandTitle"],
        summaryCommand: ["summary.command"],
        summaryNote: ["summary.note"],
        generatingTitle: ["generating.title"],
        generatingStatus: ["generating.status"],
        pickerTitle: ["picker.title"],
        pickerSub: ["picker.sub"],
        pickerRandom: ["picker.random"],
        pickerBack: ["picker.back"],
        newgameSub: ["newgame.sub"],
        newgameSeed: ["newgame.seed"],
        newgameRandomSeedTitle: ["newgame.randomSeedTitle"],
        newgameRandom: ["newgame.random"],
        newgameNationCount: ["newgame.nationCount"],
        newgameCustom: ["newgame.custom"],
        newgameCustomNationCount: ["newgame.customNationCount"],
        nationCountValue: ["unit.countries", { count: DEFAULT_NATION_COUNT }],
        newgameMapSize: ["newgame.mapSize"],
        newgameCustomMapSize: ["newgame.customMapSize"],
        mapSizeValue: ["unit.provinces", { count: DEFAULT_MAP_CELLS.toLocaleString("zh-CN") }],
        newgameBalance: ["newgame.balance"],
        newgameBalanceHelp: ["newgame.balanceHelp"],
        newgameRandomMode: ["newgame.randomMode"],
        newgameRandomModeHelp: ["newgame.randomModeHelp"],
        newgameRandomSeeded: ["newgame.randomSeeded"],
        newgameRandomNative: ["newgame.randomNative"],
        newgameTendency: ["newgame.tendency"],
        newgameAdvanced: ["newgame.advanced"],
        newgameParams: ["newgame.params"],
        newgameTerrainMode: ["newgame.terrainMode"],
        newgameDefault: ["newgame.default"],
        newgameTerrainNote: ["newgame.terrainNote"],
    });
    const color = scopedTexts("misc.colorMode.", {
        uniform: ["uniform"],
        gradient: ["gradient"],
    });
    const common = scopedTexts("misc.common.", {
        endTurn: ["endTurn"],
        on: ["on"],
        off: ["off"],
        startGame: ["startGame"],
        cancel: ["cancel"],
        areaProvince: ["area.province"],
    });
    const feed = scopedTexts("misc.feed.", {
        historyTitle: ["historyTitle"],
        close: ["close"],
    });
    const stats = scopedTexts("panels.nation.", { stats: ["tab.stats"] });
    const panelTitles = scopedTexts("panels.", {
        assignTitle: ["assign.title"],
        battleTitle: ["battle.title"],
    });
    const text = { ...layout, ...color, ...common, ...feed, ...stats, ...panelTitles };

    const nationPresets = NATION_COUNT_PRESETS.map((count) => html`<button type="button" class="preset-btn${count === DEFAULT_NATION_COUNT ? " active" : ""}" data-nation-preset="${count}" aria-pressed="${count === DEFAULT_NATION_COUNT}">${count}</button>`).join("");
    const cellPresets = MAP_CELL_PRESETS.map((cells) => {
        const label = resolveTexts({ value: ["misc.layout.unit.provinces", { count: cells }] }).value;
        return html`<button type="button" class="preset-btn${cells === DEFAULT_MAP_CELLS ? " active" : ""}" data-cells-preset="${cells}" aria-pressed="${cells === DEFAULT_MAP_CELLS}" aria-label="${label}">${cells}</button>`;
    }).join("");
    const tendencyOptions = AI_TENDENCY_IDS
        .map((id) => {
            const profile = tendencyProfileOf(id);
            return html`<option value="${id}"${id === "balanced" ? " selected" : ""}>${profile.name}</option>`;
        })
        .join("");
    const parts = trustedParts({
        warIcon: iconMaskStyle("war"),
        balanceTip: tooltipAttrs(text.newgameBalance, balanceTip()),
        randomModeTip: tooltipAttrs(text.newgameRandomMode, randomModeTip()),
        nationPresets,
        cellPresets,
        tendencyOptions,
        tendencyBlurb: tendencyProfileOf("balanced").blurb,
        terrainRows: terrainRowsView().html,
    });

    renderUiView(app, {
        html: html`
    <div class="game-shell">
        <canvas id="game-canvas"></canvas>
        <div class="hint" id="hint">${hint}</div>
        <div id="toast" class="toast" role="status"></div>
        <div id="global-tooltip" class="global-tooltip" role="tooltip" hidden><strong></strong><div class="tooltip-body"></div></div>

        <div class="hud" id="hud">
            <div class="top-bar">
                <div class="top-country">
                    <span class="top-country-name" id="top-country-name" tabindex="0" role="note">
                        <span class="top-country-flag" id="top-country-flag"></span>
                        <span class="top-country-label" id="top-country-label"></span>
                    </span>
                </div>
                <span class="pill" id="day-pill">${text.dayPill}</span>
                <div class="top-resources">
                    <span class="res-pill" id="res-stability">${text.stability}</span>
                    <span class="res-pill" id="res-funds">§300</span>
                    <span class="res-pill" id="res-manpower">${text.manpower}</span>
                    <span class="res-pill" id="res-industry">${text.industry}</span>
                    <span class="res-pill" id="res-raw">${text.raw}</span>
                    <span class="res-pill" id="res-food">${text.food}</span>
                    <span class="res-pill" id="res-pp">${text.politics}</span>
                </div>
                <div class="top-actions">
                    <button id="btn-home" class="btn btn-icon" title="${text.actionHome}" aria-label="${text.actionHome}">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.2 1.5 6.5V14a.8.8 0 0 0 .8.8h4V10h3.4v4.8h4a.8.8 0 0 0 .8-.8V6.5Z"/></svg>
                    </button>
                    <button id="btn-report" class="btn btn-icon" title="${text.actionReport}" aria-label="${text.actionReport}" aria-expanded="false" aria-controls="report-pop"><span class="resource-icon" aria-hidden="true" ${parts.warIcon}></span></button>
                    <button id="btn-help" class="btn btn-icon" title="${text.actionManual}" aria-label="${text.actionManual}">?</button>
                    <button id="btn-sound" class="btn btn-icon" aria-label="${text.actionMute}"></button>
                    <button id="btn-menu" class="btn btn-icon" title="${text.actionPause}" aria-label="${text.actionPause}" aria-expanded="false" aria-controls="pause-overlay">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11" rx="0.6"/><rect x="9.5" y="2.5" width="3" height="11" rx="0.6"/></svg>
                    </button>
                    <button id="btn-endturn" class="btn btn-primary">${text.endTurn} <kbd>E</kbd></button>
                    <div class="brief-start-hint hidden" id="brief-start-hint" role="status"></div>
                </div>
            </div>
            <div class="top-requests-slot" id="top-requests" aria-live="polite"></div>
            <div class="fps-badge hidden" id="fps-badge" role="status" aria-live="off">-- FPS</div>

                <div class="claim-manage-banner hidden" id="claim-manage-banner" role="status">${text.claimBanner}</div>

                <div class="settings-pop hidden" id="settings-pop" role="dialog" aria-label="${text.actionSettings}">
                <div class="settings-head"><span>${text.actionSettings}</span><button class="settings-x" data-action="settings-close" aria-label="${text.closeSettings}">×</button></div>
                <div class="settings-row">
                    <span class="settings-label">${text.settingsColorMode}</span>
                    <span class="settings-control settings-seg-group" role="group" aria-label="${text.settingsColorMode}">
                        <button class="settings-seg" data-action="color-mode" data-color="uniform" aria-pressed="false">${text.uniform}</button>
                        <button class="settings-seg" data-action="color-mode" data-color="gradient" aria-pressed="true">${text.gradient}</button>
                    </span>
                </div>
                <div class="settings-row">
                    <span class="settings-label">${text.settingsDeepZoom}</span>
                    <span class="settings-control settings-slider">
                        <input id="color-threshold" type="range" min="0.4" max="1.6" step="0.05" value="0.8" aria-label="${text.settingsDeepZoomHint}" />
                        <b id="color-threshold-value">0.8</b>
                    </span>
                </div>
                <div class="settings-row">
                    <span class="settings-label">${text.settingsShowFps}</span>
                    <span class="settings-control settings-seg-group" role="group" aria-label="${text.settingsShowFpsHint}">
                        <button class="settings-seg" data-action="fps-toggle" data-fps="on" aria-pressed="false" title="${text.settingsShowFpsHint}">${text.on}</button>
                        <button class="settings-seg" data-action="fps-toggle" data-fps="off" aria-pressed="true" title="${text.settingsShowFpsHint}">${text.off}</button>
                    </span>
                </div>
                <div class="settings-row">
                    <span class="settings-label">${text.settingsRestoreDefaults}</span>
                    <span class="settings-control"><button class="btn btn-sm" data-action="color-reset">${text.settingsResetColor}</button></span>
                </div>
                <p class="settings-note">${text.settingsColorNote}</p>
            </div>

            <div class="report-pop hidden" id="report-pop" role="dialog" aria-label="${text.historyTitle}">
                <div class="settings-head"><span>${text.historyTitle}</span><button class="settings-x" data-action="report-close" aria-label="${text.close}">×</button></div>
                <div class="report-history" id="report-history"></div>
            </div>

            <div class="hud-corner hud-tl">
                <div class="dock">
                    <nav class="tabs" id="info-tabs">
                        <button class="tab dock-toggle" id="btn-dock" data-action="dock-toggle" title="${text.dockToggleTip}" aria-label="${text.dockCollapse}">«</button>
                        <button class="tab" data-tab="deploy">${text.tabDeploy}</button>
                        <button class="tab" data-tab="construction">${text.tabConstruction}</button>
                        <button class="tab" data-tab="policy">${text.tabPolicy}</button>
                        <button class="tab active" data-tab="diplomacy">${text.tabDiplomacy}</button>
                        <button class="tab" data-tab="trade">${text.tabTrade}</button>
                        <button class="tab" data-tab="expansion">${text.tabExpansion}</button>
                        <button class="tab" data-tab="stats">${text.stats}</button>
                    </nav>
                    <section class="panel dock-panel hidden" id="deploy-panel"></section>
                    <section class="panel dock-panel hidden" id="construction-panel"></section>
                    <section class="panel dock-panel hidden" id="policy-panel"></section>
                    <section class="panel dock-panel hidden" id="diplomacy-panel"></section>
                    <section class="panel dock-panel hidden" id="trade-panel"></section>
                    <section class="panel dock-panel hidden" id="expansion-panel"></section>
                    <section class="panel dock-panel hidden" id="stats-panel"></section>
                </div>
                <section class="panel map-legend hidden" id="map-legend" aria-label="${text.mapLegend}"></section>
            </div>

            <section class="panel brief-panel hidden" id="brief-panel" aria-label="${text.nationDetail}"></section>

            <div class="hud-feed">
                <div class="feed-live" id="feed-live"></div>
            </div>

            <div class="hud-corner hud-bl">
                <section class="panel dock-panel" id="intel-panel"></section>
            </div>

            <div class="map-layers" id="map-layers">
                <button class="map-layers-toggle" data-action="layers-toggle" aria-label="${text.layers}" title="${text.layers}" aria-expanded="true" aria-controls="map-layer-options">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 4.5 8 2l6 2.5L8 7 2 4.5Z"/><path d="m2 8 6 2.5L14 8M2 11.5 8 14l6-2.5"/></svg>
                    <span id="map-layer-name">${text.areaProvince}</span><span id="map-layer-chevron">▾</span>
                </button>
                <div class="map-layer-options" id="map-layer-options" role="group" aria-label="${text.mapMode}">
                    <button class="map-layer active" data-action="map-mode" data-mode="province" aria-pressed="true" aria-label="${text.layerProvince}，${text.layerProvinceHint}">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>
                        <span>${text.layerProvince}</span>
                    </button>
                    <button class="map-layer" data-action="map-mode" data-mode="state" aria-pressed="false" aria-label="${text.layerState}，${text.layerStateHint}">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M2.5 3h11v10h-11z"/><path d="M6 3v10M10 3v10M2.5 7h11"/></svg>
                        <span>${text.layerState}</span>
                    </button>
                    <button class="map-layer" data-action="map-mode" data-mode="resource" aria-pressed="false" aria-label="${text.layerResource}，${text.layerResourceHint}">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="m8 1.8 5 4.2-2 7.2H5L3 6l5-4.2Z"/><path d="M3 6h10M5 13l3-7 3 7"/></svg>
                        <span>${text.layerResource}</span>
                    </button>
                </div>
            </div>

            <div class="hud-corner hud-br">
                <div class="canvas-tools">
                    <button id="zoom-in" class="tool-btn" aria-label="${text.zoomIn}">+</button>
                    <button id="zoom-out" class="tool-btn" aria-label="${text.zoomOut}">−</button>
                    <button id="zoom-fit" class="tool-btn" aria-label="${text.zoomFit}">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg>
                    </button>
                </div>
            </div>
        </div>
    </div>
    <div class="overlay" id="start-overlay">
        <div class="start-card">
            <div class="start-strip"></div>
            <div class="start-inner">
                <div class="start-brand">
                    <svg width="40" height="40" viewBox="0 0 32 32" aria-hidden="true">
                        <rect width="32" height="32" rx="6" fill="#0d1117" stroke="#30363d"/>
                        <path d="M8 24V8l16 16V8" stroke="#1f6feb" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
                        <circle cx="24" cy="8" r="3" fill="#1f883d"/>
                    </svg>
                    <div>
                        <h1>Nitro Battle</h1>
                        <p class="start-sub">${text.startTagline}</p>
                    </div>
                </div>
                <div class="start-actions">
                    <button id="btn-start" class="btn btn-primary btn-lg" type="button">${text.actionNewGame}</button>
                    <button id="btn-import-save" class="btn btn-lg" type="button">${text.startImportSave}</button>
                    <button id="btn-howto" class="btn btn-lg" type="button">${text.actionHowto}</button>
                </div>
                <ul class="start-summary">
                    <li><b>${text.summaryArmiesTitle}</b>${text.summaryArmies}</li>
                    <li><b>${text.summaryEconomyTitle}</b>${text.summaryEconomy}</li>
                    <li><b>${text.summaryCommandTitle}</b>${text.summaryCommand}</li>
                </ul>
                <p class="start-note">${text.summaryNote}</p>
            </div>
        </div>
    </div>
    <div class="overlay overlay-top hidden" id="gen-overlay">
        <div class="start-card gen-card">
            <div class="gen-inner">
                <h2>${text.generatingTitle}</h2>
                <div class="gen-progress" id="gen-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                    <i id="gen-bar"></i>
                </div>
                <div class="gen-meta">
                    <p class="start-sub" id="gen-status">${text.generatingStatus}</p>
                    <span class="gen-percent" id="gen-percent">0%</span>
                </div>
            </div>
        </div>
    </div>
    <div class="overlay hidden" id="nation-picker">
        <div class="start-card picker-card">
            <div class="start-strip"></div>
            <div class="start-inner">
                <h2 class="picker-title">${text.pickerTitle}</h2>
                <p class="start-sub">${text.pickerSub}</p>
                <div class="nation-options" id="nation-options"></div>
                <div class="start-actions">
                    <button id="btn-random-nation" class="btn btn-primary" type="button">${text.pickerRandom}</button>
                    <button id="btn-back-start" class="btn" type="button">${text.pickerBack}</button>
                </div>
            </div>
        </div>
    </div>
    <div class="overlay hidden" id="newgame-overlay">
        <div class="start-card newgame-card">
            <div class="start-strip"></div>
            <div class="start-inner">
                <h2 class="picker-title">${text.actionNewGame}</h2>
                <p class="start-sub">${text.newgameSub}</p>
                <div class="start-form newgame-form">
                    <div class="field">
                        <label for="seed-input">${text.newgameSeed}</label>
                        <div class="seed-row">
                            <input id="seed-input" type="number" step="1" />
                            <button id="btn-dice" class="btn" type="button" title="${text.newgameRandomSeedTitle}">${text.newgameRandom}</button>
                        </div>
                    </div>
                    <div class="field">
                        <span class="field-label">${text.newgameNationCount}</span>
                        <div class="preset-row" role="group" aria-label="${text.newgameNationCount}">
                            ${parts.nationPresets}
                            <button type="button" class="preset-btn" data-nation-preset="custom" aria-pressed="false">${text.newgameCustom}</button>
                        </div>
                        <div class="preset-custom hidden" id="nation-custom">
                            <input id="nation-range" type="range" min="2" max="${NATION_COUNT_MAX}" step="1" value="${DEFAULT_NATION_COUNT}" aria-label="${text.newgameCustomNationCount}" />
                            <b id="nation-value">${text.nationCountValue}</b>
                        </div>
                    </div>
                    <div class="field">
                        <span class="field-label">${text.newgameMapSize}</span>
                        <div class="preset-row" role="group" aria-label="${text.newgameMapSize}">
                            ${parts.cellPresets}
                            <button type="button" class="preset-btn" data-cells-preset="custom" aria-pressed="false">${text.newgameCustom}</button>
                        </div>
                        <div class="preset-custom hidden" id="cells-custom">
                            <input id="cells-range" type="range" min="${MAP_CELLS_MIN}" max="${MAP_CELLS_MAX}" step="100" value="${DEFAULT_MAP_CELLS}" aria-label="${text.newgameCustomMapSize}" />
                            <b id="cells-value">${text.mapSizeValue}</b>
                        </div>
                    </div>
                    <div class="field">
                        <span class="field-label">${text.newgameBalance}
                            <button type="button" class="intel-help intel-info" aria-label="${text.newgameBalanceHelp}" ${parts.balanceTip}>i</button>
                        </span>
                        <span class="settings-control settings-seg-group" role="group" aria-label="${text.newgameBalance}">
                            <button type="button" class="settings-seg" data-balance="on" aria-pressed="false">${text.on}</button>
                            <button type="button" class="settings-seg active" data-balance="off" aria-pressed="true">${text.off}</button>
                        </span>
                    </div>
                    <div class="field">
                        <span class="field-label">${text.newgameRandomMode}
                            <button type="button" class="intel-help intel-info" aria-label="${text.newgameRandomModeHelp}" ${parts.randomModeTip}>i</button>
                        </span>
                        <span class="settings-control settings-seg-group" role="group" aria-label="${text.newgameRandomMode}">
                            <button type="button" class="settings-seg active" data-random-mode="seeded" aria-pressed="true">${text.newgameRandomSeeded}</button>
                            <button type="button" class="settings-seg" data-random-mode="native" aria-pressed="false">${text.newgameRandomNative}</button>
                        </span>
                    </div>
                    <div class="field tendency-field">
                        <span class="field-label">${text.newgameTendency}</span>
                        <div class="tendency-control">
                            <select id="tendency-select">${parts.tendencyOptions}</select>
                            <span id="tendency-blurb" class="tendency-blurb" tabindex="0">${parts.tendencyBlurb}</span>
                        </div>
                    </div>
                    <details class="newgame-advanced" id="newgame-advanced">
                        <summary>${text.newgameAdvanced}</summary>
                        <div class="advanced-mode">
                            <span class="settings-label">${text.newgameParams}</span>
                            <span class="settings-seg-group" role="group" aria-label="${text.newgameTerrainMode}">
                                <button type="button" class="settings-seg active" data-terrain-mode="default" aria-pressed="true">${text.newgameDefault}</button>
                                <button type="button" class="settings-seg" data-terrain-mode="custom" aria-pressed="false">${text.newgameCustom}</button>
                            </span>
                        </div>
                        ${parts.terrainRows}
                        <p class="settings-note">${text.newgameTerrainNote}</p>
                    </details>
                </div>
                <div class="start-actions">
                    <button id="btn-newgame-start" class="btn btn-primary btn-lg" type="button">${text.startGame}</button>
                    <button id="btn-newgame-cancel" class="btn btn-lg" type="button">${text.cancel}</button>
                </div>
            </div>
        </div>
    </div>
    <div class="overlay hidden pause-overlay" id="pause-overlay" role="dialog" aria-label="${text.pauseTitle}">
        <div class="start-card pause-card">
            <div class="start-strip"></div>
            <div class="start-inner pause-inner">
                <h2 class="picker-title">${text.pauseTitle}</h2>
                <p class="start-sub">${text.pauseHint}</p>
                <div class="start-actions pause-actions">
                    <button class="btn btn-primary btn-lg" type="button" data-pause="resume">${PAUSE_ICONS.resume}${text.pauseResume}</button>
                    <button class="btn btn-lg" type="button" data-pause="load">${PAUSE_ICONS.load}${text.pauseLoad}</button>
                    <button class="btn btn-lg" type="button" data-pause="export">${PAUSE_ICONS.export}${text.pauseExport}</button>
                    <button class="btn btn-lg" type="button" data-pause="settings">${PAUSE_ICONS.settings}${text.pauseSettings}</button>
                    <button class="btn btn-lg" type="button" data-pause="new">${PAUSE_ICONS.newGame}${text.pauseNewGame}</button>
                    <button class="btn btn-lg" type="button" data-pause="menu">${PAUSE_ICONS.mainMenu}${text.pauseMainMenu}</button>
                </div>
            </div>
        </div>
    </div>
    <div class="overlay hidden" id="assignment-overlay" aria-label="${text.assignTitle}"></div>
    <div class="overlay hidden" id="battlefield-overlay" aria-label="${text.battleTitle}"></div>
    <div class="overlay hidden" id="guide-overlay"></div>
    <div class="overlay hidden" id="end-overlay"></div>
    <input id="save-file-input" class="hidden" type="file" accept=".json,application/json" aria-label="${text.settingsImport}" />`,
    });
}
