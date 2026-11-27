import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import { t } from "../../i18n/index.ts";
import { html, rawHtml } from "../text.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { rankingBody } from "./nation.ts";
import type { RankingMetric } from "./nation.ts";

const METRICS: readonly RankingMetric[] = ["industry", "provinces", "armies", "infrastructure"];

/** Pure view builder for the in-game leaderboard dock tab. */
export function statsView(state: GameState, metric: RankingMetric): PanelView {
    return {
        head: panelHead({ title: t("panels.nation.ranking.title") }),
        body: html`<div class="stats-panel-body">${rawHtml(rankingBody(state, metric))}</div>`,
    };
}

/** Overall statistics / ranking tab (rightmost dock tab). */
export class StatsPanel {
    private readonly engine: GameEngine;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#stats-panel") as HTMLElement);
    private metric: RankingMetric = "industry";

    constructor(engine: GameEngine) {
        this.engine = engine;
        this.shell.el.addEventListener("click", (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-ranking-metric]");
            const metric = button?.dataset.rankingMetric as RankingMetric | undefined;
            if (!metric || !METRICS.includes(metric)) return;
            this.metric = metric;
            this.render();
        });
    }

    setHidden(hidden: boolean): void {
        if (hidden) this.shell.hide();
        else this.shell.show();
    }

    render(): void {
        this.shell.render(statsView(this.engine.state, this.metric));
    }
}
