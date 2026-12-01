import { nationDisplayColor } from "../../game/access.ts";
import type { GameState } from "../../game/types/state.ts";
import { daysUntilVictory, victoryStandings, VICTORY_DAY_LIMIT } from "../../game/victory.ts";
import { t } from "../../i18n/index.ts";
import { html } from "../../common/text/text.ts";
import { helpButton } from "../panel.ts";
import { gameHtml, resolveTexts, trustedParts } from "../../common/dom/view.ts";

/**
 * Countdown and live score race at the top of the statistics tab. The leader is
 * a projection: only the deadline or total elimination actually decides the war.
 */
export function victoryBanner(state: GameState): string {
    const standings = victoryStandings(state);
    const leader = standings[0] ?? null;
    const playerIndex = standings.findIndex((entry) => entry.nationId === 0);
    const player = playerIndex >= 0 ? standings[playerIndex] : null;
    const ended = state.winner !== null;
    const text = resolveTexts({
        title: ["panels.nation.stats.victory.title"],
        counting: ["panels.nation.stats.victory.counting", { days: daysUntilVictory(state) }],
        ended: ["panels.nation.stats.victory.ended"],
        leader: ["panels.nation.stats.victory.leader"],
        you: ["panels.nation.stats.victory.you"],
        rank: ["panels.nation.stats.victory.rank", { rank: playerIndex + 1, total: standings.length }],
        leaderScore: ["panels.nation.stats.victory.score", { score: leader?.score.score ?? 0 }],
        playerScore: ["panels.nation.stats.victory.score", { score: player?.score.score ?? 0 }],
        helpTitle: ["panels.nation.stats.victory.helpTitle"],
        helpBody: ["panels.nation.stats.victory.helpBody", { limit: VICTORY_DAY_LIMIT }],
    });
    const leaderName = state.nations[leader?.nationId ?? -1]?.name ?? t("misc.common.unknown");
    const playerName = state.nations[0]?.name ?? t("misc.common.unknown");
    const width = player ? Math.max(2, Math.min(100, player.score.score / Math.max(1, leader?.score.score ?? 1) * 100)) : 0;
    const parts = trustedParts({
        clock: ended ? text.ended : gameHtml(text.counting),
        help: helpButton({ title: text.helpTitle, body: text.helpBody }),
    });
    return html`<div class="victory-banner">
        <div class="victory-head"><span class="victory-title">${text.title}</span>${parts.clock}${parts.help}</div>
        <div class="victory-line">
            <span class="victory-label">${text.leader}</span>
            <span class="victory-flag" style="--vc:${nationDisplayColor(state, leader?.nationId ?? 0)}"></span>
            <span class="victory-name">${leaderName}</span>
            <span class="victory-goal">${text.leaderScore}</span>
        </div>
        <div class="victory-line">
            <span class="victory-label">${text.you}</span>
            <span class="victory-flag" style="--vc:${nationDisplayColor(state, 0)}"></span>
            <span class="victory-name">${playerName}</span>
            <span class="victory-rank">${text.rank}</span>
            <span class="victory-goal">${text.playerScore}</span>
        </div>
        <div class="victory-bar" style="--vc:${nationDisplayColor(state, 0)}"><i style="width:${width}%"></i></div>
    </div>`;
}
