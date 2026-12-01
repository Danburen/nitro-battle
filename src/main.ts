import "./style/index.css";
import { GameEngine } from "./game/engine.ts";
import type { EngineEvent } from "./game/types/events.ts";
import type { GameState } from "./game/types/state.ts";
import type { GameSettings, RandomMode, TerrainTuning } from "./types/settings.ts";
import { mapSizeForCells } from "./types/settings.ts";
import { generateWorld, buildWorld } from "./game/generator/index.ts";
import { DEFAULT_TERRAIN_PARAMS } from "./game/terrain/biome.ts";
import { applyPlayerTendency, setPlayerNation } from "./game/player.ts";
import { armiesOfState } from "./game/armies.ts";
import { canReinforceLegion } from "./game/stateArmies.ts";
import { canAttackWithArmy } from "./game/stateBattle.ts";
import type { TransferOutcome } from "./game/stateArmies.ts";
import { UNIT_PROFILES } from "./game/types/unit.ts";
import { stateOwner } from "./game/rules.ts";
import { AI_TENDENCY_IDS } from "./game/ai/tendencies/index.ts";
import type { AITendencyId } from "./game/ai/types.ts";
import { MapRenderer } from "./render/renderer.ts";
import { GameUI } from "./ui/index.ts";
import { mountLayout } from "./ui/layout.ts";
import { SoundManager } from "./audio/index.ts";
import type { SoundContext } from "./audio/index.ts";
import { desktop } from "./desktop.ts";
import { initGuide } from "./guide.ts";
import { t } from "./i18n/index.ts";
import { html, setGameText } from "./common/text/text.ts";
import { nationFlagHtmlFor } from "./ui/flags.ts";
import { renderUiView, trustedParts } from "./common/dom/view.ts";
import { setTendencyTip, tendencyBlurbOf } from "./ui/tendency.ts";
import { nationDisplayColor } from "./game/access.ts";
import { createDebug } from "./debug/bootstrap.ts";
import { DebugEventLog } from "./debug/services/eventLog.ts";
import { DebugJournal } from "./debug/services/journal.ts";
import { mountTerminal } from "./debug/terminal.ts";
import { readLaunchSettings } from "./debug/commands/world.ts";
import type { DebugContext } from "./debug/types.ts";
import { deserializeGame, serializeGame } from "./game/save/index.ts";
import type { RuntimeRandomState } from "./game/save/index.ts";
import { downloadSaveFile, readSaveFile } from "./persistence/saveFiles.ts";

const app = document.querySelector<HTMLDivElement>("#app") as HTMLDivElement;
mountLayout(app);

if (desktop) {
    document.documentElement.classList.add("is-desktop");
    document.documentElement.dataset.platform = desktop.platform;
}

const sound = new SoundManager();
const canvas = document.querySelector<HTMLCanvasElement>("#game-canvas") as HTMLCanvasElement;
const fpsBadge = document.querySelector<HTMLElement>("#fps-badge") as HTMLElement;

const startOverlay = document.querySelector<HTMLElement>("#start-overlay") as HTMLElement;
const newgameOverlay = document.querySelector<HTMLElement>("#newgame-overlay") as HTMLElement;
const seedInput = document.querySelector<HTMLInputElement>("#seed-input") as HTMLInputElement;
const nationRange = document.querySelector<HTMLInputElement>("#nation-range") as HTMLInputElement;
const nationValue = document.querySelector<HTMLElement>("#nation-value") as HTMLElement;
const nationCustom = document.querySelector<HTMLElement>("#nation-custom") as HTMLElement;
const cellsRange = document.querySelector<HTMLInputElement>("#cells-range") as HTMLInputElement;
const cellsValue = document.querySelector<HTMLElement>("#cells-value") as HTMLElement;
const cellsCustom = document.querySelector<HTMLElement>("#cells-custom") as HTMLElement;
const nationPresetButtons = [...newgameOverlay.querySelectorAll<HTMLButtonElement>("[data-nation-preset]")];
const cellsPresetButtons = [...newgameOverlay.querySelectorAll<HTMLButtonElement>("[data-cells-preset]")];
const balanceButtons = [...newgameOverlay.querySelectorAll<HTMLButtonElement>("[data-balance]")];
const randomModeButtons = [...newgameOverlay.querySelectorAll<HTMLButtonElement>("[data-random-mode]")];
const tendencySelect = document.querySelector<HTMLSelectElement>("#tendency-select") as HTMLSelectElement;
const tendencyBlurb = document.querySelector<HTMLElement>("#tendency-blurb") as HTMLElement;
const terrainInputs = [...newgameOverlay.querySelectorAll<HTMLInputElement>("[data-terrain]")];
const terrainModeButtons = [...newgameOverlay.querySelectorAll<HTMLButtonElement>("[data-terrain-mode]")];
const genOverlay = document.querySelector<HTMLElement>("#gen-overlay") as HTMLElement;
const genStatus = document.querySelector<HTMLElement>("#gen-status") as HTMLElement;
const genProgress = document.querySelector<HTMLElement>("#gen-progress") as HTMLElement;
const genBar = document.querySelector<HTMLElement>("#gen-bar") as HTMLElement;
const genPercent = document.querySelector<HTMLElement>("#gen-percent") as HTMLElement;
const pickerOverlay = document.querySelector<HTMLElement>("#nation-picker") as HTMLElement;
const nationOptions = document.querySelector<HTMLElement>("#nation-options") as HTMLElement;
const endOverlay = document.querySelector<HTMLElement>("#end-overlay") as HTMLElement;
const guide = initGuide();
const toastEl = document.querySelector<HTMLElement>("#toast") as HTMLElement;
const saveFileInput = document.querySelector<HTMLInputElement>("#save-file-input") as HTMLInputElement;
const debugEvents = new DebugEventLog();
const debugJournal = new DebugJournal();

let engine: GameEngine | null = null;
let renderer: MapRenderer | null = null;
let ui: GameUI | null = null;
let soundUnsub: (() => void) | null = null;
let pendingState: GameState | null = null;
let generationToken = 0;
let toastTimer = 0;
let terrainMode: "default" | "custom" = "default";
let newGameFromStart = false;
/** Preset choice; null means the custom slider below the presets is active. */
let nationPreset: number | null = 6;
let cellsPreset: number | null = 1500;
let balanceNations = false;
let randomMode: RandomMode = "seeded";
let lastSettings: GameSettings = {
    seed: 0, mapSize: "standard", nationCount: 6, mapCells: 1500,
    playerTendency: "balanced", randomMode: "seeded",
};

const debugContext: DebugContext = {
    get engine() { return engine; },
    get renderer() { return renderer; },
    get ui() { return ui; },
    events: debugEvents,
    journal: debugJournal,
    newGame: startDebugGame,
    tapSite: handleCellClick,
    openGuide: () => guide.open(),
};
const debug = createDebug(debugContext);
const launch = readLaunchSettings();
mountTerminal(debug.bridge, launch !== null);
Object.defineProperty(window, "__nitro", {
    get: () => ({ engine, renderer, ui, debug: debug.bridge }),
});

function randomSeed(): number {
    return Math.floor(Math.random() * 1_000_000);
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Toast fallback for import feedback before a game UI exists. */
function showMessage(text: string): void {
    if (ui) {
        ui.toast(text);
        return;
    }
    setGameText(toastEl, text, "plain");
    toastEl.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 2200);
}

/** FPS is measured in the renderer but painted in the HUD at the minimap's corner. */
function renderFpsBadge(fps: number | null): void {
    fpsBadge.classList.toggle("hidden", fps === null);
    if (fps === null) return;
    fpsBadge.textContent = fps > 0 ? `${fps} FPS` : "-- FPS";
    fpsBadge.dataset.level = fps === 0 ? "mid" : fps >= 55 ? "good" : fps >= 30 ? "mid" : "bad";
    positionFpsBadge();
}

/** Keep the badge pinned inside the minimap's upper-right corner. */
function positionFpsBadge(): void {
    const atlas = renderer?.worldAtlasViewportRect();
    if (!atlas || atlas.w <= 0 || atlas.h <= 0) return;
    const width = fpsBadge.offsetWidth || 44;
    fpsBadge.style.left = `${Math.round(Math.max(8, atlas.x + atlas.w - width - 4))}px`;
    fpsBadge.style.top = `${Math.round(Math.max(8, atlas.y + 4))}px`;
}
window.addEventListener("resize", positionFpsBadge);

function syncNewGameChoices(): void {
    for (const button of nationPresetButtons) {
        const preset = button.dataset.nationPreset ?? "";
        const active = preset === "custom" ? nationPreset === null : Number(preset) === nationPreset;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    }
    for (const button of cellsPresetButtons) {
        const preset = button.dataset.cellsPreset ?? "";
        const active = preset === "custom" ? cellsPreset === null : Number(preset) === cellsPreset;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    }
    nationCustom.classList.toggle("hidden", nationPreset !== null);
    cellsCustom.classList.toggle("hidden", cellsPreset !== null);
    setGameText(nationValue, t("misc.layout.unit.countries", { count: nationPreset ?? nationRange.value }), "plain");
    setGameText(cellsValue, t("misc.layout.unit.provinces", { count: Number(cellsPreset ?? cellsRange.value).toLocaleString("zh-CN") }), "plain");
}

function syncBalanceChoice(): void {
    for (const button of balanceButtons) {
        const active = (button.dataset.balance === "on") === balanceNations;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    }
}

function syncRandomModeChoice(): void {
    for (const button of randomModeButtons) {
        const active = button.dataset.randomMode === randomMode;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    }
}

/** Keep the one-line blurb and the shared full-description hover on the current choice. */
function syncTendencyView(): void {
    const raw = tendencySelect.value as AITendencyId;
    const id = AI_TENDENCY_IDS.includes(raw) ? raw : "balanced";
    tendencyBlurb.textContent = tendencyBlurbOf(id);
    setTendencyTip(tendencyBlurb, id);
}
tendencySelect.addEventListener("change", syncTendencyView);
syncTendencyView();

function syncTerrainOutputs(): void {
    for (const input of terrainInputs) {
        const key = input.dataset.terrain;
        const output = newgameOverlay.querySelector<HTMLElement>(`[data-terrain-out="${key}"]`);
        if (!output) continue;
        setGameText(output, Number(input.value).toFixed(Number(input.dataset.digits ?? 2)), "plain");
    }
}

function setTerrainMode(mode: "default" | "custom"): void {
    terrainMode = mode;
    for (const button of terrainModeButtons) {
        const active = button.dataset.terrainMode === mode;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    }
    for (const input of terrainInputs) {
        const key = input.dataset.terrain as keyof typeof DEFAULT_TERRAIN_PARAMS;
        if (mode === "default" && key in DEFAULT_TERRAIN_PARAMS) input.value = String(DEFAULT_TERRAIN_PARAMS[key]);
        input.disabled = mode === "default";
    }
    syncTerrainOutputs();
}

function openNewGame(fromStart: boolean): void {
    newGameFromStart = fromStart;
    ui?.closeForNewGame();
    endOverlay.classList.add("hidden");
    startOverlay.classList.add("hidden");
    newgameOverlay.classList.remove("hidden");
    if (!seedInput.value) seedInput.value = String(randomSeed());
    syncNewGameChoices();
    syncBalanceChoice();
    syncRandomModeChoice();
    setTerrainMode(terrainMode);
}

function closeNewGame(): void {
    newgameOverlay.classList.add("hidden");
    if (newGameFromStart) startOverlay.classList.remove("hidden");
    newGameFromStart = false;
}

function readNewGameSettings(): GameSettings {
    const parsed = Number(seedInput.value);
    const seed = Number.isFinite(parsed) ? Math.trunc(parsed) >>> 0 : randomSeed();
    const cells = cellsPreset ?? Number(cellsRange.value);
    const terrain = terrainMode === "custom"
        ? Object.fromEntries(terrainInputs.map((input) => [input.dataset.terrain, Number(input.value)])) as TerrainTuning
        : undefined;
    const tendencyValue = tendencySelect.value as AITendencyId;
    return {
        seed,
        mapSize: mapSizeForCells(cells),
        nationCount: nationPreset ?? Number(nationRange.value),
        mapCells: cells,
        terrain,
        balanceNations,
        randomMode,
        playerTendency: AI_TENDENCY_IDS.includes(tendencyValue) ? tendencyValue : "balanced",
    };
}

function soundContext(province: number | null, playerInvolved: boolean): SoundContext {
    return {
        visible: province === null || renderer === null || renderer.isSiteVisible(province),
        playerInvolved,
    };
}

/** State-level combat reports use state ids; sounds need the centre province. */
function stateCenterProvince(stateId: number): number | null {
    if (stateId < 0) return null;
    return engine?.state.states[stateId]?.center ?? null;
}

function handleCellClick(site: number, attackStateId?: number, armyId?: number): void {
    if (!engine || engine.state.winner !== null) return;
    const game = engine;

    if (attackStateId !== undefined && ui) {
        ui.openBattlefield(attackStateId);
        return;
    }

    if (armyId !== undefined && ui) {
        const army = game.state.armies.get(armyId);
        if (army && army.nation === 0 && army.stateId >= 0) {
            game.select(site);
            ui.openAssignment(army.stateId);
            return;
        }
    }

    if (ui?.briefing.isActive()) {
        if (site >= 0) ui.briefing.showSite(site);
        return;
    }

    if (site === -1) {
        if (ui?.cancelConstructionSelection()) return;
        game.select(null);
        return;
    }

    if (ui?.isConstructionOpen()) {
        ui.handleConstructionMapClick(site);
        return;
    }

    if (ui?.isClaimsOpen()) {
        ui.handleClaimsMapClick(site);
        return;
    }

    // An empty own state still needs a way to open the assignment dialog.
    if (ui) {
        const regionId = game.state.provinces[site]?.stateId ?? -1;
        const region = regionId >= 0 ? game.state.states[regionId] : null;
        if (region && (site === region.center || renderer?.mapMode === "state")
            && renderer?.mapMode !== "resource"
            && game.state.provinces[region.center].owner === 0
            && armiesOfState(game.state, region.id).length === 0) {
            game.select(site);
            ui.openAssignment(region.id);
            return;
        }
    }

    let selectedSite = site;
    if (renderer?.mapMode === "state") {
        const regionId = game.state.provinces[site]?.stateId;
        if (regionId !== undefined && regionId >= 0) selectedSite = game.state.states[regionId]?.center ?? site;
    }
    game.select(selectedSite);
    sound.play("select");
}

/** Success toast: glyph + unit name for each moved kind, capped with a total. */
function transferToast(outcome: TransferOutcome): string {
    const labels = outcome.kinds.slice(0, 3)
        .map(({ kind }) => `${UNIT_PROFILES[kind].glyph}${UNIT_PROFILES[kind].name}`)
        .join(" ");
    const more = outcome.total > 3
        ? ` ${t("actions.economy.transfer.more", { count: outcome.total })}`
        : "";
    return t(outcome.reinforce ? "actions.economy.reinforce.success" : "actions.economy.transfer.success", {
        units: labels + more,
    });
}

/** Drop gesture: onto an own state transfers units, onto a hostile state opens a battle. */
function handleArmyDrop(armyId: number, targetStateId: number): void {
    if (!engine || engine.state.winner !== null) return;
    const target = engine.state.states[targetStateId];
    if (!target) return;

    if (stateOwner(engine.state, targetStateId) === 0) {
        const reinforcing = canReinforceLegion(engine.state, armyId, targetStateId);
        const outcome = engine.transferLegion(armyId, targetStateId);
        if (!outcome) {
            sound.play("error");
            ui?.toast(t(reinforcing ? "actions.economy.reinforce.fail" : "actions.economy.transfer.fail"));
            return;
        }
        sound.play("select");
        ui?.toast(transferToast(outcome));
        return;
    }

    if (!canAttackWithArmy(engine.state, armyId, targetStateId)) {
        sound.play("error");
        ui?.toast(t("actions.economy.attack.fail"));
        return;
    }
    const battleId = engine.attackState(targetStateId);
    if (battleId === null) {
        sound.play("error");
        ui?.toast(t("actions.economy.attack.fail"));
        return;
    }
    sound.play("attack");
    ui?.toast(t("actions.economy.attack.success", { name: target.name }));
    ui?.openBattlefield(targetStateId);
}

function startGame(state: GameState, options: { briefing?: boolean; nation?: number; rng?: RuntimeRandomState } = {}): void {
    lastSettings = state.settings;
    soundUnsub?.();
    renderer?.destroy();
    ui?.destroy();
    endOverlay.classList.add("hidden");

    engine = options.rng ? GameEngine.restore(state, options.rng) : new GameEngine(state);
    debugEvents.attach(engine);
    debugJournal.clear();
    renderer = new MapRenderer(canvas, engine, handleCellClick, handleArmyDrop);
    renderer.setFpsListener(renderFpsBadge);
    // The world atlas stays visible in every phase, including the nation preview.
    renderer.setWorldAtlasVisible(true);
    ui = new GameUI(engine, sound, {
        onNewGame: () => {
            pendingState = null;
            generationToken++;
            pickerOverlay.classList.add("hidden");
            genOverlay.classList.add("hidden");
            openNewGame(false);
        },
        onRestart: () => beginCampaign({ ...lastSettings, seed: randomSeed() }),
        onExportSave: () => exportCurrentSave(),
        onImportSave: () => saveFileInput.click(),
        onHome: () => renderer?.centerOnCapital(),
        onMainMenu: () => {
            generationToken++;
            pendingState = null;
            ui?.closeForNewGame();
            pickerOverlay.classList.add("hidden");
            genOverlay.classList.add("hidden");
            newgameOverlay.classList.add("hidden");
            endOverlay.classList.add("hidden");
            startOverlay.classList.remove("hidden");
        },
        onMapMode: (mode) => renderer?.setMapMode(mode),
        onColorMode: (mode) => renderer?.setColorMode(mode),
        onDeepZoom: (value) => renderer?.setDeepZoom(value),
        getColorMode: () => renderer?.getColorMode() ?? "gradient",
        getDeepZoom: () => renderer?.getDeepZoom() ?? 0.8,
        onShowFps: (on) => renderer?.setShowFps(on),
        getShowFps: () => renderer?.getShowFps() ?? false,
        onConstructionView: (kind) => renderer?.setConstructionView(kind),
        onAssignmentHints: (on) => renderer?.setAssignmentHints(on),
        onClaimFocus: (stateId) => renderer?.setClaimFocus(stateId),
        onClaimsOverlay: (on) => renderer?.setClaimsOverlay(on),
        onCenterSite: (site) => renderer?.centerOnSite(site),
        onBriefingInspect: (nationId) => {
            renderer?.setNationHighlight(nationId);
            renderer?.centerOnNation(nationId);
        },
        onBriefingEnd: (nationId) => {
            // Commit the inspected nation, then rebuild the UI as the campaign HUD.
            const committed = engine!.state;
            setPlayerNation(committed, nationId);
            applyPlayerTendency(committed);
            startGame(committed);
        },
    });
    soundUnsub = engine.subscribe((event: EngineEvent) => {
        switch (event.type) {
            case "combat":
                sound.play("attack", soundContext(
                    stateCenterProvince(event.stateId),
                    event.attackerNation === 0 || event.defenderNation === 0,
                ));
                break;
            case "capture":
                sound.play(
                    event.stateFlipped ? "stateFlip" : "capture",
                    soundContext(event.province, event.nationId === 0),
                );
                break;
            case "army-lost":
                sound.play("annihilation", soundContext(stateCenterProvince(event.stateId), event.nationId === 0));
                break;
            case "deploy": {
                const current = engine;
                if (!current) break;
                const army = current.state.armies.get(event.armyId);
                const province = army ? stateCenterProvince(army.stateId) : null;
                sound.play("recruit", soundContext(province, event.nationId === 0));
                break;
            }
            case "build":
                sound.play("recruit", soundContext(event.province, event.nationId === 0));
                break;
            case "war":
                sound.play("attack", soundContext(null, event.aggressor === 0 || event.defender === 0));
                break;
            case "claim-warning":
                ui?.toast(t("misc.main.claimWarning", {
                    nation: engine?.state.nations[event.nation]?.name ?? t("misc.common.otherNation"),
                    state: event.stateName,
                }));
                break;
            case "peace":
                sound.play("select", soundContext(null, event.a === 0 || event.b === 0));
                break;
            default:
                break;
        }
    });
    if (options.briefing) {
        const nationId = options.nation ?? 0;
        // Keep the whole world in view: only the borders highlight, the camera never flies to a capital.
        renderer.setNationHighlight(nationId);
        renderer.fitMap();
        ui.startBriefing(nationId);
    } else {
        renderer.centerOnCapital();
    }
    startOverlay.classList.add("hidden");
    newgameOverlay.classList.add("hidden");
    pickerOverlay.classList.add("hidden");
    genOverlay.classList.add("hidden");
}

function exportCurrentSave(): void {
    const current = engine;
    if (!current) return;
    downloadSaveFile(serializeGame(current.state, current.snapshotRandom()));
    showMessage(t("misc.main.save.exported"));
}

async function importSaveFile(file: File): Promise<void> {
    try {
        const loaded = deserializeGame(await readSaveFile(file));
        generationToken++;
        pendingState = null;
        startGame(loaded.state, { rng: loaded.rng });
        showMessage(t("misc.main.save.imported"));
    } catch (error) {
        showMessage(t("misc.main.save.failed", { message: errorMessage(error) }));
    }
}

/** Skip every overlay: generate, remap the chosen nation to player 0, and play. */
function startDebugGame(settings: GameSettings, nation = 0): void {
    const state = generateWorld(settings);
    setPlayerNation(state, nation);
    applyPlayerTendency(state);
    startGame(state);
}

/** Generate the world stage by stage behind a progress bar, then offer the generated nations. */
function beginCampaign(settings: GameSettings): void {
    lastSettings = settings;
    newGameFromStart = false;
    const token = ++generationToken;
    pendingState = null;
    renderUiView(nationOptions, { html: "" });
    ui?.closeForNewGame();
    endOverlay.classList.add("hidden");
    startOverlay.classList.add("hidden");
    newgameOverlay.classList.add("hidden");
    pickerOverlay.classList.add("hidden");
    setGenProgress(0, t("misc.main.generation.preparing"));
    genOverlay.classList.remove("hidden");
    const started = performance.now();
    const stages = buildWorld(settings);

    const step = (): void => {
        if (token !== generationToken) return;
        const result = stages.next();
        if (result.done) {
            pendingState = result.value;
            setGenProgress(1, t("misc.main.generation.ready"));
            renderNationOptions(result.value);
            const remaining = Math.max(0, 700 - (performance.now() - started));
            window.setTimeout(() => {
                if (token !== generationToken || !pendingState) return;
                genOverlay.classList.add("hidden");
                pickerOverlay.classList.remove("hidden");
            }, remaining);
            return;
        }
        setGenProgress(result.value.progress, result.value.label);
        // Yield a frame so the progress bar paints between generation stages.
        window.setTimeout(() => requestAnimationFrame(step), 0);
    };
    requestAnimationFrame(step);
}

function setGenProgress(ratio: number, label: string): void {
    const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    genBar.style.width = `${percent}%`;
    setGameText(genPercent, `${percent}%`, "plain");
    genProgress.setAttribute("aria-valuenow", String(percent));
    setGameText(genStatus, label, "plain");
}

function renderNationOptions(state: GameState): void {
    const rows = state.nations.map((nation) => {
        const parts = trustedParts({ flag: nationFlagHtmlFor(state, nation.id, 26) });
        return html`<button class="nation-option" type="button" data-nation="${nation.id}" style="--nc:${nationDisplayColor(state, nation.id)}">
            ${parts.flag}
            <span class="nation-option-name">${nation.name}</span>
        </button>`;
    }).join("");
    const parts = trustedParts({ rows });
    renderUiView(nationOptions, { html: html`${parts.rows}` });
}

/** Enter the pre-game inspection with a nation selected; the campaign starts only on 开始游戏. */
function previewNation(nationId: number): void {
    const state = pendingState;
    if (!state || !Number.isInteger(nationId) || nationId < 0 || nationId >= state.nations.length) return;
    pendingState = null;
    startGame(state, { briefing: true, nation: nationId });
}

seedInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") document.querySelector<HTMLButtonElement>("#btn-newgame-start")?.click();
});
nationRange.addEventListener("input", () => {
    nationPreset = null;
    syncNewGameChoices();
});
cellsRange.addEventListener("input", () => {
    cellsPreset = null;
    syncNewGameChoices();
});
for (const button of nationPresetButtons) {
    button.addEventListener("click", () => {
        const preset = button.dataset.nationPreset ?? "custom";
        nationPreset = preset === "custom" ? null : Number(preset);
        if (nationPreset !== null) nationRange.value = String(nationPreset);
        syncNewGameChoices();
    });
}
for (const button of cellsPresetButtons) {
    button.addEventListener("click", () => {
        const preset = button.dataset.cellsPreset ?? "custom";
        cellsPreset = preset === "custom" ? null : Number(preset);
        if (cellsPreset !== null) cellsRange.value = String(cellsPreset);
        syncNewGameChoices();
    });
}
for (const button of balanceButtons) {
    button.addEventListener("click", () => {
        balanceNations = button.dataset.balance === "on";
        syncBalanceChoice();
    });
}
for (const button of randomModeButtons) {
    button.addEventListener("click", () => {
        randomMode = button.dataset.randomMode === "native" ? "native" : "seeded";
        syncRandomModeChoice();
    });
}
for (const input of terrainInputs) input.addEventListener("input", syncTerrainOutputs);
for (const button of terrainModeButtons) {
    button.addEventListener("click", () => setTerrainMode(button.dataset.terrainMode === "custom" ? "custom" : "default"));
}
document.querySelector<HTMLButtonElement>("#btn-start")?.addEventListener("click", () => {
    sound.unlock();
    openNewGame(true);
});
document.querySelector<HTMLButtonElement>("#btn-newgame-start")?.addEventListener("click", () => {
    sound.unlock();
    beginCampaign(readNewGameSettings());
});
document.querySelector<HTMLButtonElement>("#btn-newgame-cancel")?.addEventListener("click", closeNewGame);
document.querySelector<HTMLButtonElement>("#btn-dice")?.addEventListener("click", () => {
    seedInput.value = String(randomSeed());
});
document.querySelector<HTMLButtonElement>("#btn-random-nation")?.addEventListener("click", () => {
    if (!pendingState) return;
    previewNation(Math.floor(Math.random() * pendingState.nations.length));
});
document.querySelector<HTMLButtonElement>("#btn-back-start")?.addEventListener("click", () => {
    pendingState = null;
    generationToken++;
    pickerOverlay.classList.add("hidden");
    genOverlay.classList.add("hidden");
    openNewGame(true);
});
nationOptions.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-nation]");
    if (!target) return;
    previewNation(Number(target.dataset.nation));
});
document.querySelector<HTMLButtonElement>("#btn-howto")?.addEventListener("click", () => guide.open());
document.querySelector<HTMLButtonElement>("#btn-import-save")?.addEventListener("click", () => {
    sound.unlock();
    saveFileInput.click();
});
saveFileInput.addEventListener("change", () => {
    const file = saveFileInput.files?.[0];
    if (file) void importSaveFile(file);
    saveFileInput.value = "";
});
document.querySelector<HTMLButtonElement>("#btn-help")?.addEventListener("click", () => {
    sound.unlock();
    guide.open();
});

document.querySelector<HTMLButtonElement>("#zoom-in")?.addEventListener("click", () => renderer?.zoomBy(1.3));
document.querySelector<HTMLButtonElement>("#zoom-out")?.addEventListener("click", () => renderer?.zoomBy(1 / 1.3));
document.querySelector<HTMLButtonElement>("#zoom-fit")?.addEventListener("click", () => renderer?.fitMap());

// Live map behind the start screen, unless a debug URL launched a campaign directly.
if (launch) {
    startDebugGame(launch.settings, launch.nation);
} else {
    startGame(generateWorld({ seed: randomSeed(), mapSize: "small", nationCount: 4 }));
    startOverlay.classList.remove("hidden");
}