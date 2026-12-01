import type { GameEngine } from "../../game/engine.ts";
import { nationDisplayColor } from "../../game/access.ts";
import { NEUTRAL, SEASONS } from "../../game/types/world.ts";
import type { GameState } from "../../game/types/state.ts";
import type { LogEntry } from "../../game/types/log.ts";
import { t } from "../../i18n/index.ts";
import { chipToken, escapeHtml, html } from "../../common/text/text.ts";
import { gameHtml, renderUiView, scopedTexts, trustedParts } from "../../common/dom/view.ts";
import type { UiPart, UiView } from "../../common/dom/view.ts";
import { buildReportDigest } from "./digest.ts";
import type { DayBlock } from "./digest.ts";

/** All feed copy resolved before any `html` template; no `t()` inside markup. */
function feedTexts() {
    const s = scopedTexts("misc.feed.", {
        empty: ["empty"],
        etc: ["etc"],
        listSeparator: ["listSeparator"],
        neutralGarrison: ["neutralGarrison"],
        unknownNation: ["unknownNation"],
        dismiss: ["dismiss"],
    });
    return {
        ...s,
        captureSummary: (nation: string, count: number, tail: string): string =>
            t("misc.feed.captureSummary", { nation, count, tail }),
        battleDetail: (params: { attackLoss: number; defenseLoss: number }): string =>
            t("misc.feed.battleDetail", params),
        warDeclared: (aggressor: string): string =>
            t("misc.feed.warDeclared", { aggressor }),
    };
}
type FeedTexts = ReturnType<typeof feedTexts>;

interface FeedRenderContext {
    readonly state: GameState;
    readonly day: number;
    readonly seasonIndex: number;
    readonly openKeys: ReadonlySet<string>;
    readonly text: FeedTexts;
}

/** Nation chip as a plain HTML string, ready for `trustedParts()` at the template edge. */
function nationChip(state: GameState, id: number | undefined, text: FeedTexts): string {
    if (id === undefined || id === NEUTRAL) return text.neutralGarrison;
    const nation = state.nations[id];
    if (!nation) return text.unknownNation;
    return gameHtml(chipToken(nationDisplayColor(state, id), nation.name));
}

/** Stable identity for a headline so a dismissed item stays hidden across renders. */
function feedEntryKey(entry: LogEntry): string {
    return `${entry.day}:${entry.text}`;
}

function highlightHtml(entry: LogEntry, state: GameState, text: FeedTexts): UiPart {
    const event = entry.event;
    const own = event?.kind === "capture" && Boolean(event.stateFlipped);
    const lost = own && event?.previousOwner === 0 && event?.nation !== 0;
    const mark = own ? (lost ? "▼" : "▲")
        : event?.kind === "claim" ? "!"
            : event?.kind === "season" ? "◈"
                : event?.kind === "peace" ? "✓" : "★";
    // War headlines name only the declaring nation; ally join notices stay in the archive.
    const body = event?.kind === "war" && event.declaration
        ? text.warDeclared(nationChip(state, event.nation ?? entry.nationId, text))
        : entry.text;
    const parts = trustedParts({ body });
    return html`<div class="feed-highlight tone-${entry.tone}${lost ? " feed-highlight--lost" : ""}">
        <span class="feed-highlight-mark">${mark}</span>
        <span class="feed-highlight-text">${parts.body}</span>
        <span class="feed-highlight-day">D${entry.day}</span>
        <button type="button" class="feed-highlight-close" data-feed-dismiss="${feedEntryKey(entry)}" title="${text.dismiss}" aria-label="${text.dismiss}">×</button>
    </div>`;
}

function starHtml(entry: LogEntry): UiPart {
    const parts = trustedParts({ text: entry.text });
    return html`<div class="feed-star tone-${entry.tone}"><span class="feed-star-mark">★</span>${parts.text}</div>`;
}

function captureGroups(block: DayBlock, ctx: FeedRenderContext): UiPart[] {
    const groups = new Map<number, LogEntry[]>();
    for (const entry of block.captures) {
        const nation = entry.event?.nation ?? NEUTRAL;
        groups.set(nation, [...(groups.get(nation) ?? []), entry]);
    }
    return [...groups.entries()].map(([nation, entries]) => {
        const key = "cap:" + block.day + ":" + nation;
        const states = [...new Set(entries.map((entry) => entry.event?.stateName).filter((name): name is string => Boolean(name)))];
        const tail = states.length
            ? "，" + states.slice(0, 2).map((name) => escapeHtml(name)).join(ctx.text.listSeparator) +
                (states.length > 2 ? ctx.text.etc : "")
            : "";
        const rows = entries.map((entry) => {
            const rowParts = trustedParts({ text: entry.text });
            const battle = entry.event?.battle;
            if (!battle) return html`<li>${rowParts.text}</li>`;
            const detailParts = trustedParts({
                detail: ctx.text.battleDetail({
                    attackLoss: battle.attackLoss,
                    defenseLoss: battle.defenseLoss,
                }),
            });
            return html`<li>${rowParts.text}<div class="feed-battle-detail">${detailParts.detail}</div></li>`;
        }).join("");
        const summary = ctx.text.captureSummary(nationChip(ctx.state, nation, ctx.text), entries.length, tail);
        const parts = trustedParts({
            open: ctx.openKeys.has(key) ? " open" : "",
            summary,
            rows,
        });
        return html`<details class="feed-fold" data-key="${key}"${parts.open}>
            <summary>${parts.summary}</summary>
            <ul class="feed-list">${parts.rows}</ul>
        </details>`;
    });
}

function dayHtml(block: DayBlock, ctx: FeedRenderContext): UiPart {
    const season = ctx.day === block.day ? SEASONS[ctx.seasonIndex]?.name ?? "" : "";
    const seasonPart = season ? html`<span>${season}</span>` : "";
    const body = [
        ...block.stars.map((entry) => starHtml(entry)),
        ...captureGroups(block, ctx),
        ...block.other.map((entry) => {
            const rowParts = trustedParts({ text: entry.text });
            return html`<div class="feed-other">${rowParts.text}</div>`;
        }),
    ].join("");
    const parts = trustedParts({ seasonPart, body });
    return html`<section class="feed-day">
        <div class="feed-day-head"><span>D${block.day}</span>${parts.seasonPart}</div>
        ${parts.body}
    </section>`;
}

/** Floating headline strip. Pure builder: explicit inputs, no DOM access. */
export function feedLiveView(highlights: readonly LogEntry[], state: GameState): UiView {
    const text = feedTexts();
    const items = highlights.map((entry) => highlightHtml(entry, state, text)).join("");
    if (!items) return { html: "" };
    const parts = trustedParts({ items });
    return { html: html`<div class="feed-highlights">${parts.items}</div>` };
}

export interface FeedDetailViewContext {
    readonly state: GameState;
    readonly days: readonly DayBlock[];
    readonly globals: readonly LogEntry[];
    readonly day: number;
    readonly seasonIndex: number;
    readonly openKeys: ReadonlySet<string>;
}

/** Expanded day-by-day report. Pure builder: all text and grouping resolved up front. */
export function feedDetailView(ctx: FeedDetailViewContext): UiView {
    const text = feedTexts();
    const renderCtx: FeedRenderContext = {
        state: ctx.state, day: ctx.day, seasonIndex: ctx.seasonIndex, openKeys: ctx.openKeys, text,
    };
    const globalItems = ctx.globals.map((entry) => {
        const itemParts = trustedParts({ text: entry.text });
        return html`<span class="feed-global-item">${itemParts.text}</span>`;
    }).join("");
    const pinnedParts = trustedParts({ items: globalItems });
    const pinned = ctx.globals.length
        ? html`<div class="feed-global">${pinnedParts.items}</div>`
        : "";
    const body = ctx.days.length
        ? ctx.days.map((block) => dayHtml(block, renderCtx)).join("")
        : html`<p class="feed-empty">${text.empty}</p>`;
    const parts = trustedParts({ pinned, body });
    return { html: html`${parts.pinned}${parts.body}` };
}

/**
 * Battle report UI. The HUD keeps only the live headline strip; the full
 * day-by-day archive lives behind a topbar popover. The class owns DOM writes,
 * events and `details.open` restoration only.
 */
export class BattleReport {
    private readonly engine: GameEngine;
    private open = false;
    private readonly openKeys = new Set<string>();
    private readonly dismissed = new Set<string>();
    private readonly live = document.querySelector<HTMLElement>("#feed-live") as HTMLElement;
    private readonly history = document.querySelector<HTMLElement>("#report-history") as HTMLElement;
    private readonly popover = document.querySelector<HTMLElement>("#report-pop") as HTMLElement;
    private readonly toggleBtn = document.querySelector<HTMLButtonElement>("#btn-report") as HTMLButtonElement;

    constructor(engine: GameEngine) {
        this.engine = engine;
        this.history.addEventListener("toggle", this.rememberOpen, true);
        this.live.addEventListener("click", this.onLiveClick);
        this.toggleBtn.addEventListener("click", this.handleToggle);
        document.addEventListener("pointerdown", this.onPointerDown, true);
    }

    get isOpen(): boolean {
        return this.open;
    }

    toggle(): void {
        if (this.open) this.close();
        else this.show();
    }

    private show(): void {
        this.open = true;
        this.popover.classList.remove("hidden");
        this.toggleBtn.setAttribute("aria-expanded", "true");
        this.renderDetail();
    }

    close(): boolean {
        if (!this.open) return false;
        this.open = false;
        this.popover.classList.add("hidden");
        this.toggleBtn.setAttribute("aria-expanded", "false");
        return true;
    }

    render(): void {
        const state = this.engine.state;
        const { highlights } = buildReportDigest(state);
        renderUiView(this.live, feedLiveView(highlights.filter((entry) => !this.dismissed.has(feedEntryKey(entry))), state));
        if (this.open) this.renderDetail();
    }

    destroy(): void {
        this.history.removeEventListener("toggle", this.rememberOpen, true);
        this.live.removeEventListener("click", this.onLiveClick);
        this.toggleBtn.removeEventListener("click", this.handleToggle);
        document.removeEventListener("pointerdown", this.onPointerDown, true);
        renderUiView(this.live, { html: "" });
        renderUiView(this.history, { html: "" });
        this.popover.classList.add("hidden");
        this.toggleBtn.setAttribute("aria-expanded", "false");
        this.open = false;
        this.openKeys.clear();
        this.dismissed.clear();
    }

    private readonly handleToggle = (): void => this.toggle();

    private readonly onLiveClick = (event: MouseEvent): void => {
        const button = (event.target as HTMLElement).closest<HTMLElement>("[data-feed-dismiss]");
        if (!button?.dataset.feedDismiss) return;
        event.preventDefault();
        this.dismissed.add(button.dataset.feedDismiss);
        this.render();
    };

    private readonly onPointerDown = (event: PointerEvent): void => {
        if (!this.open) return;
        const target = event.target as HTMLElement;
        if (!this.popover.contains(target) && !this.toggleBtn.contains(target)) this.close();
    };

    private readonly rememberOpen = (event: Event): void => {
        const target = event.target;
        if (!(target instanceof HTMLDetailsElement) || !target.dataset.key) return;
        if (target.open) this.openKeys.add(target.dataset.key);
        else this.openKeys.delete(target.dataset.key);
    };

    private renderDetail(): void {
        const state = this.engine.state;
        const { days, globals } = buildReportDigest(state);
        renderUiView(this.history, feedDetailView({
            state, days, globals, day: state.day, seasonIndex: state.seasonIndex, openKeys: this.openKeys,
        }));
        for (const el of this.history.querySelectorAll<HTMLDetailsElement>("details[data-key]")) {
            el.open = this.openKeys.has(el.dataset.key!);
        }
    }
}
