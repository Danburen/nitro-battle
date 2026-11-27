import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { t } from "../../i18n/index.ts";
import { escapeHtml, html, rawHtml } from "../text.ts";
import { PanelShell, panelHead } from "../panel.ts";
import type { HelpSpec, PanelView } from "../panel.ts";
import { nationFlagHtmlFor } from "../flags.ts";
import { nationOverviewBody, emptyNationStats, nationFigures, nationStatSteps, nationStats } from "../nation-info.ts";
import type { NationStats } from "../nation-info.ts";
import { runSlices } from "../slices.ts";
import { scopedTexts } from "../view.ts";

/**
 * Standalone nation overview panel.
 *
 * Stats are gathered lazily when the panel is shown (never on every game
 * refresh) and spread over animation frames, so opening a nation never blocks
 * a frame on large maps. The figures and rows come from the shared
 * `ui/nation-info.ts` module used by diplomacy and the topbar hover too.
 */

export interface NationPanelOptions {
    readonly help: HelpSpec;
    readonly footer?: string;
}

function nationTexts() {
    return scopedTexts("panels.nation.", {
        title: ["title"],
        loading: ["loading"],
        neutralArea: ["neutralArea"],
        neutralHint: ["neutralHint"],
    });
}
type NationTexts = ReturnType<typeof nationTexts>;

export type NationTab = "overview" | "ranking";
export type RankingMetric = "industry" | "provinces" | "armies" | "infrastructure";

const RANKING_METRICS: readonly RankingMetric[] = ["industry", "provinces", "armies", "infrastructure"];

/** Nation tabs; the ranking tab is the shared leaderboard surface. */
function nationTabs(tab: NationTab): string {
    const tabs: readonly [NationTab, string][] = [
        ["overview", t("panels.nation.tab.overview")],
        ["ranking", t("panels.nation.tab.ranking")],
    ];
    return `<div class="nation-tabs" role="tablist">${tabs
        .map(([id, label]) => `<button type="button" role="tab" data-nation-tab="${id}" aria-selected="${tab === id}" class="${tab === id ? "active" : ""}">${escapeHtml(label)}</button>`)
        .join("")}</div>`;
}

/** Leaderboard: flag + nation + value bar, sorted high to low. */
export function rankingBody(state: GameState, metric: RankingMetric): string {
    const valueOf = (stats: ReturnType<typeof nationStats>): number => {
        if (metric === "industry") return stats.factories;
        if (metric === "provinces") return stats.provinces;
        if (metric === "armies") return stats.regiments;
        return nationFigures(stats).coverage;
    };
    const rows = state.nations
        .filter((nation) => nation.alive)
        .map((nation) => {
            const value = valueOf(nationStats(state, nation.id));
            return { id: nation.id, name: nation.name, value };
        })
        .sort((a, b) => b.value - a.value || a.id - b.id);
    const max = Math.max(1, ...rows.map((row) => row.value));
    const suffix = metric === "infrastructure" ? "%" : "";
    const metrics = RANKING_METRICS
        .map((id) => `<button type="button" role="tab" data-ranking-metric="${id}" aria-selected="${metric === id}" class="${metric === id ? "active" : ""}">${escapeHtml(t(`panels.nation.ranking.metric.${id}`))}</button>`)
        .join("");
    const list = rows.map((row, index) => {
        const width = Math.max(2, Math.ceil(row.value / max * 100));
        return `<div class="ranking-row">
            <span class="ranking-pos">${index + 1}</span>
            ${nationFlagHtmlFor(state, row.id, 18)}
            <span class="ranking-name">${escapeHtml(row.name)}</span>
            <span class="ranking-value">${row.value}${suffix}</span>
            <span class="ranking-bar" style="--rc:${nationDisplayColor(state, row.id)}"><i style="width:${width}%"></i></span>
        </div>`;
    }).join("");
    return `<div class="ranking-head">${escapeHtml(t("panels.nation.ranking.title"))}</div>
        <div class="ranking-metrics" role="tablist">${metrics}</div>
        <div class="ranking-list">${list}</div>`;
}

function nationHead(name: string, color: string, text: NationTexts, options: NationPanelOptions): string {
    return panelHead({
        title: text.title,
        help: options.help,
        extras: html`<span class="owner-pill" style="--pc:${color}">${name}</span>`,
    });
}

export interface NationLoadingViewContext {
    readonly state: GameState;
    readonly nationId: number;
    readonly name: string;
    readonly color: string;
    readonly options: NationPanelOptions;
}

/** Pure view builder for the initial loading state. */
export function nationLoadingView(ctx: NationLoadingViewContext): PanelView {
    const text = nationTexts();
    return {
        head: nationHead(ctx.name, ctx.color, text, ctx.options),
        bodyClass: "brief-body",
        body: html`<div class="brief-title">${rawHtml(nationFlagHtmlFor(ctx.state, ctx.nationId, 30))}<span>${ctx.name}</span></div>
            <p class="micro-hint">${text.loading}</p>`,
    };
}

/** Pure view builder for the neutral-area state. */
export function nationNeutralView(options: NationPanelOptions): PanelView {
    const text = nationTexts();
    return {
        head: nationHead(text.neutralArea, "#6e7781", text, options),
        bodyClass: "brief-body",
        body: html`<div class="brief-title"><span class="nation-swatch" style="--nc:#6e7781"></span>${text.neutralArea}</div>
            <p class="micro-hint">${text.neutralHint}</p>`,
    };
}

export interface NationStatsViewContext {
    readonly state: GameState;
    readonly stats: NationStats;
    readonly color: string;
    readonly options: NationPanelOptions;
    readonly tab?: NationTab;
    readonly metric?: RankingMetric;
}

/** Pure view builder for fully gathered nation statistics. */
export function nationStatsView(ctx: NationStatsViewContext): PanelView {
    const text = nationTexts();
    const nation = ctx.state.nations[ctx.stats.nationId];
    const tab = ctx.tab ?? "overview";
    const metric = ctx.metric ?? "industry";
    const footer = ctx.options.footer ? html`<p class="micro-hint">${ctx.options.footer}</p>` : "";
    const detail = tab === "ranking" ? rankingBody(ctx.state, metric) : nationOverviewBody(ctx.state, ctx.stats);
    return {
        head: nationHead(nation.name, ctx.color, text, ctx.options),
        bodyClass: "brief-body",
        body: html`<div class="brief-title">${rawHtml(nationFlagHtmlFor(ctx.state, nation.id, 30))}<span>${nation.name}</span></div>
            ${rawHtml(nationTabs(tab))}
            ${rawHtml(detail)}
            ${rawHtml(footer)}`,
    };
}

export class NationPanel {
    private readonly engine: GameEngine;
    private readonly shell: PanelShell;
    private readonly options: NationPanelOptions;
    private cancel: (() => void) | null = null;
    private token = 0;
    private nationId: number | null = null;
    private stats: NationStats | null = null;
    private tab: NationTab = "overview";
    private metric: RankingMetric = "industry";

    constructor(engine: GameEngine, el: HTMLElement, options: NationPanelOptions) {
        this.engine = engine;
        this.shell = new PanelShell(el);
        this.options = options;
        this.shell.el.addEventListener("click", (event) => {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-nation-tab],[data-ranking-metric]");
            if (!target) return;
            const tab = target.dataset.nationTab;
            if (tab === "overview" || tab === "ranking") {
                this.tab = tab;
                this.renderCurrent();
                return;
            }
            const metric = target.dataset.rankingMetric as RankingMetric | undefined;
            if (metric && RANKING_METRICS.includes(metric)) {
                this.metric = metric;
                this.tab = "ranking";
                this.renderCurrent();
            }
        });
    }

    get selected(): number | null {
        return this.nationId;
    }

    /** Open the panel and start gathering this nation's statistics. */
    show(nationId: number): void {
        const state = this.engine.state;
        const nation = state.nations[nationId];
        if (!nation) return;
        this.nationId = nationId;
        this.stop();
        this.stats = null;
        this.tab = "overview";
        this.metric = "industry";
        this.shell.show();
        this.shell.render(nationLoadingView({
            state, nationId, name: nation.name,
            color: nationDisplayColor(state, nationId), options: this.options,
        }));

        const stats = emptyNationStats(nationId);
        const token = ++this.token;
        this.cancel = runSlices(nationStatSteps(state, stats), () => {
            if (token !== this.token) return;
            this.renderStats(stats);
        });
    }

    showNeutral(): void {
        this.stop();
        this.nationId = null;
        this.shell.show();
        this.shell.render(nationNeutralView(this.options));
    }

    hide(): void {
        this.stop();
        this.shell.hide();
        this.shell.clear();
    }

    destroy(): void {
        this.hide();
        this.nationId = null;
    }

    private stop(): void {
        this.token++;
        this.cancel?.();
        this.cancel = null;
    }

    private renderStats(stats: NationStats): void {
        this.stats = stats;
        this.renderCurrent();
    }

    /** Re-render the active tab without recollecting statistics. */
    private renderCurrent(): void {
        const stats = this.stats;
        if (!stats || this.nationId === null) return;
        const state = this.engine.state;
        const nation = state.nations[stats.nationId];
        if (!nation) return;
        this.shell.render(nationStatsView({
            state, stats, color: nationDisplayColor(state, stats.nationId),
            options: this.options, tab: this.tab, metric: this.metric,
        }));
    }
}
