import type { GameEngine } from "../game/engine.ts";
import type { SoundManager } from "../audio/index.ts";
import { nationProvinceCount } from "../game/rules.ts";
import { game, html } from "../common/text/text.ts";
import { gameHtml, renderUiView, resolveTexts, trustedParts } from "../common/dom/view.ts";

/** Victory / defeat overlay with campaign statistics. */
export function showEndOverlay(engine: GameEngine, sound: SoundManager, winner: number): void {
    const el = document.querySelector<HTMLElement>("#end-overlay") as HTMLElement;
    const state = engine.state;
    const won = winner >= 0;
    sound.play(won ? "victory" : "defeat");
    const text = resolveTexts({
        statDuration: ["misc.endOverlay.stat.duration"],
        statCaptured: ["misc.endOverlay.stat.captured"],
        statBattles: ["misc.endOverlay.stat.battles"],
        statDeployed: ["misc.endOverlay.stat.deployed"],
        statLosses: ["misc.endOverlay.stat.losses"],
        statTerritory: ["misc.endOverlay.stat.territory"],
        captured: ["misc.endOverlay.count.provinces", { count: state.stats.captures }],
        battles: ["misc.endOverlay.count.times", { count: state.stats.battles }],
        deployed: ["misc.endOverlay.count.regiments", { count: state.stats.recruited }],
        losses: ["misc.endOverlay.count.regiments", { count: state.stats.losses }],
        territory: ["misc.endOverlay.count.provinces", { count: nationProvinceCount(state, 0) }],
        victory: ["misc.endOverlay.victory"],
        defeat: ["misc.endOverlay.defeat"],
        victoryDesc: ["misc.endOverlay.victoryDesc"],
        defeatDesc: ["misc.endOverlay.defeatDesc"],
        restart: ["misc.endOverlay.restart"],
        menu: ["misc.endOverlay.menu"],
    });
    const stats = [
        [text.statDuration, gameHtml(game`[[turn:${state.day}]]`)],
        [text.statCaptured, text.captured],
        [text.statBattles, text.battles],
        [text.statDeployed, text.deployed],
        [text.statLosses, text.losses],
        [text.statTerritory, text.territory],
    ].map(([label, value]) => {
        const parts = trustedParts({ value });
        return html`<div class="end-stat"><dt>${label}</dt><dd>${parts.value}</dd></div>`;
    }).join("");
    const parts = trustedParts({ stats });

    renderUiView(el, {
        html: html`
            <div class="end-card ${won ? "won" : "lost"}">
                <div class="end-badge">${won ? "★" : "✕"}</div>
                <h2>${won ? text.victory : text.defeat}</h2>
                <p>${won ? text.victoryDesc : text.defeatDesc}</p>
                <dl class="end-stats">${parts.stats}</dl>
                <div class="end-actions">
                    <button class="btn btn-primary btn-lg" data-end="restart">${text.restart}</button>
                    <button class="btn btn-lg" data-end="menu">${text.menu}</button>
                </div>
            </div>`,
    });
    el.classList.remove("hidden");
}