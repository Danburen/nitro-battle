import { activeTendencyEffectLines, tendencyHelpBody, tendencyProfileOf } from "../game/ai/tendencies.ts";
import type { AITendencyId } from "../game/ai/tendencies.ts";
import { nationDisplayColor } from "../game/access.ts";
import { resourceRates } from "../game/economy.ts";
import { resourceVisibility, tradeResourceRate } from "../game/resourceVisibility.ts";
import type { ResourceVisibilityMode } from "../game/resourceVisibility.ts";
import type { GameState } from "../game/types/state.ts";
import type { Nation } from "../game/types/entities.ts";
import type { TradeResource } from "../game/types/trade.ts";
import { t } from "../i18n/index.ts";
import { richHelpButton } from "./panel.ts";
import { chipToken, escapeHtml, html, TEXT_TERMS } from "../common/text/text.ts";
import { resolveTexts, trustedParts } from "../common/dom/view.ts";

const INTEL_RESOURCES: readonly TradeResource[] = ["funds", "manpower", "industry", "raw", "food"];

/** Short, grouped version of the trade panel's resource-intel rules. */
function resourceIntelLine(state: GameState, nation: Nation): string {
    const rates = resourceRates(state, nation.id);
    const groups = new Map<ResourceVisibilityMode, string[]>();
    for (const resource of INTEL_RESOURCES) {
        const visibility = resourceVisibility(state, 0, nation.id, resource, tradeResourceRate(rates, resource));
        const names = groups.get(visibility.mode) ?? [];
        names.push(TEXT_TERMS[resource].label);
        groups.set(visibility.mode, names);
    }
    if (groups.size === 1 && groups.has("exact")) return t("misc.tendency.intelExact");
    const labels = resolveTexts({
        exact: ["misc.tendency.intel.exact"],
        surplus: ["misc.tendency.intel.surplus"],
        shortage: ["misc.tendency.intel.shortage"],
        unknown: ["misc.tendency.intel.unknown"],
        prefix: ["misc.tendency.intelPrefix"],
        separator: ["misc.tendency.intelSeparator"],
        suffix: ["misc.tendency.intelSuffix"],
        listSeparator: ["misc.common.listSeparator"],
    });
    const parts = [...groups].map(([mode, names]) => resolveTexts({
        group: ["misc.tendency.intel.group", {
            names: names.join(labels.listSeparator),
            label: labels[mode],
        }],
    }).group);
    return `${labels.prefix}${parts.join(labels.separator)}${labels.suffix}`;
}

/**
 * Unified hover copy: the tendency's own description and trait lines (the same
 * wording the nation card has always used), then one line per real modifier.
 * Tokens stay as source here; `setGameHtml` renders them once through the same
 * pipeline as the HUD. A baseline nation gets a sentence instead of five zeroes.
 */
function tendencyEffectTip(id: AITendencyId | undefined): string {
    const profile = tendencyProfileOf(id);
    const [blurb, traits = ""] = tendencyHelpBody(profile).split("\n\n");
    const traitLines = traits
        ? `<div class="tip-desc">${traits.split("\n").map((line) => `<div>${line}</div>`).join("")}</div>`
        : "";
    const active = activeTendencyEffectLines(id);
    const effects = active.length
        ? `<div class="tip-effect-lines">${active.map((line) => `<div>${line.text}</div>`).join("")}</div>`
        : `<p>${escapeHtml(t("game.effect.none"))}</p>`;
    return `<p>${escapeHtml(blurb)}</p>${traitLines}${effects}`;
}

/** Put the same full-description hover on any tendency explainer. */
export function setTendencyTip(el: HTMLElement, id: AITendencyId | undefined): void {
    el.dataset.tooltipTitle = t("misc.tendency.effectTitle");
    el.dataset.tooltipHtml = tendencyEffectTip(id);
}

/** The one-line blurb rendered beside the (narrow) setup dropdown. */
export function tendencyBlurbOf(id: AITendencyId | undefined): string {
    return tendencyProfileOf(id).blurb;
}

/**
 * Detail surfaces keep their original compact chip + [i] card; no inline blurb
 * label beside it. The hover body reuses the same copy as the setup screen, so
 * only the presentation differs between the two places.
 */
export function tendencyBadge(nation: Nation | undefined, state?: GameState): string {
    if (!nation) return "";
    const profile = tendencyProfileOf(nation.tendency);
    const intel = state ? resourceIntelLine(state, nation) : "";
    const color = state ? nationDisplayColor(state, nation.id) : nation.color;
    const title = t("misc.tendency.badgeTitle", { name: profile.name });
    const body = `<p>${chipToken(color, nation.name)}</p>${tendencyEffectTip(nation.tendency)}${
        intel ? `<p>${escapeHtml(intel)}</p>` : ""
    }`;
    const parts = trustedParts({
        help: richHelpButton(title, body, t("misc.tendency.badgeLabel")),
    });
    return html`<span class="tendency-name">${profile.name}</span>${parts.help}`;
}
