import type { GameEngine } from "../../game/engine.ts";
import type { GameState } from "../../game/types/state.ts";
import { t } from "../../i18n/index.ts";
import { html } from "../../common/text/text.ts";
import { panelHead, PanelShell } from "../panel.ts";
import type { PanelView } from "../panel.ts";
import { trustedParts } from "../../common/dom/view.ts";
import { statsBody } from "./nation.ts";
import type { StatsMetric } from "./nation.ts";

const METRICS: readonly StatsMetric[] = ["industry", "provinces", "armies", "infrastructure"];

/** Pure view builder for the in-game statistics dock tab. */
export function statsView(state: GameState, metric: StatsMetric): PanelView {
    const parts = trustedParts({ stats: statsBody(state, metric) });
    return {
        head: panelHead({ title: t("panels.nation.stats.title") }),
        body: html`<div class="stats-panel-body">${parts.stats}</div>`,
    };
}

/** Overall statistics tab (rightmost dock tab). */
export class StatsPanel {
    private readonly engine: GameEngine;
    private readonly shell = new PanelShell(document.querySelector<HTMLElement>("#stats-panel") as HTMLElement);
    private metric: StatsMetric = "industry";

    constructor(engine: GameEngine) {
        this.engine = engine;
        this.shell.el.addEventListener("click", (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-stats-metric]");
            const metric = button?.dataset.statsMetric as StatsMetric | undefined;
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
