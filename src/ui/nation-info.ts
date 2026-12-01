import { INFRASTRUCTURE_MAX } from "../game/types/building.ts";
import { NEUTRAL } from "../game/types/world.ts";
import type { GameState } from "../game/types/state.ts";
import { hasDefensePact } from "../game/access.ts";
import { stabilityOf } from "../game/stability.ts";
import { t } from "../i18n/index.ts";
import { html } from "../common/text/text.ts";
import { helpButton } from "./panel.ts";
import { tendencyBadge } from "./tendency.ts";
import { resolveTexts, trustedParts } from "../common/dom/view.ts";

/**
 * One nation-overview implementation shared by every surface: the nation
 * detail panel, the diplomacy nation card and the topbar hover. Stats are
 * accumulated the same way everywhere; callers may spread the work over frames
 * (`nationStatSteps`) or take it in one pass (`nationStats`).
 */

export interface NationStats {
    nationId: number;
    provinces: number;
    states: number;
    /** States whose center this nation controls; matches the infrastructure denominator. */
    controlledStates: number;
    cities: number;
    armies: number;
    regiments: number;
    factories: number;
    maxFactories: number;
    farms: number;
    /** Sum of infrastructure levels over controlled states (0–8 each). */
    infrastructure: number;
    readonly stateIds: Set<number>;
}

export function emptyNationStats(nationId: number): NationStats {
    return {
        nationId,
        provinces: 0,
        states: 0,
        controlledStates: 0,
        cities: 0,
        armies: 0,
        regiments: 0,
        factories: 0,
        maxFactories: 0,
        farms: 0,
        infrastructure: 0,
        stateIds: new Set(),
    };
}

/** Chunked collection steps; each closure is safe to run in its own frame. */
export function nationStatSteps(state: GameState, stats: NationStats, chunk = 240): (() => void)[] {
    const steps: (() => void)[] = [];
    for (let start = 0; start < state.provinces.length; start += chunk) {
        const end = Math.min(state.provinces.length, start + chunk);
        steps.push(() => {
            for (let i = start; i < end; i++) {
                const province = state.provinces[i];
                if (province.owner !== stats.nationId) continue;
                stats.provinces++;
                if (province.isCity) stats.cities++;
                stats.farms += province.buildings.filter((building) => building === "farm").length;
                if (province.stateId >= 0) stats.stateIds.add(province.stateId);
            }
        });
    }
    steps.push(() => {
        for (const army of state.armies.values()) {
            if (army.nation !== stats.nationId || army.boundState !== undefined) continue;
            stats.armies++;
            stats.regiments += army.regiments.length;
        }
    });
    steps.push(() => {
        stats.states = stats.stateIds.size;
        const byOwner = new Map<number, number>();
        for (const region of state.states) {
            const owner = state.provinces[region.center]?.owner ?? NEUTRAL;
            if (owner === NEUTRAL) continue;
            byOwner.set(owner, (byOwner.get(owner) ?? 0) + region.factories);
            if (owner !== stats.nationId) continue;
            stats.controlledStates++;
            stats.factories += region.factories;
            stats.infrastructure += region.infrastructure;
        }
        stats.maxFactories = Math.max(0, ...byOwner.values());
    });
    return steps;
}

/** Synchronous variant for small, on-demand surfaces such as hover text. */
export function nationStats(state: GameState, nationId: number): NationStats {
    const stats = emptyNationStats(nationId);
    for (const step of nationStatSteps(state, stats)) step();
    return stats;
}

export interface NationFigures {
    readonly infrastructureAverage: number;
    readonly coverage: number;
    readonly industryRatio: number;
}

export function nationFigures(stats: NationStats): NationFigures {
    const infrastructureAverage = stats.controlledStates > 0 ? stats.infrastructure / stats.controlledStates : 0;
    return {
        infrastructureAverage,
        coverage: Math.round(infrastructureAverage / INFRASTRUCTURE_MAX * 100),
        industryRatio: stats.maxFactories > 0 ? stats.factories / stats.maxFactories : 0,
    };
}

/** Shared stat rows (everything before the pact extra). */
export function nationInfoRows(state: GameState, stats: NationStats): string {
    const nation = state.nations[stats.nationId];
    const capital = nation ? state.provinces[nation.capital]?.name ?? t("misc.common.unknown") : t("misc.common.unknown");
    const stability = nation ? Math.round(stabilityOf(nation)) : 0;
    const figures = nationFigures(stats);
    const industryWidth = Math.round(Math.max(0.04, figures.industryRatio) * 100);
    const text = resolveTexts({
        provinces: ["misc.nationInfo.provinces"],
        provinceValue: ["misc.nationInfo.provinceValue", { provinces: stats.provinces, states: stats.states }],
        capital: ["misc.nationInfo.capital"],
        cities: ["misc.nationInfo.cities"],
        citiesCount: ["misc.nationInfo.countSites", { count: stats.cities }],
        industryLevel: ["misc.nationInfo.industryLevel"],
        factoriesUnit: ["misc.nationInfo.factoriesUnit"],
        farms: ["misc.nationInfo.farms"],
        farmsCount: ["misc.nationInfo.countSites", { count: stats.farms }],
        infrastructure: ["misc.nationInfo.infrastructure"],
        infrastructureAverage: ["misc.nationInfo.infrastructureAverage", {
            value: figures.infrastructureAverage.toFixed(1), max: INFRASTRUCTURE_MAX,
        }],
        armies: ["misc.nationInfo.armies"],
        armyValue: ["misc.nationInfo.armyValue", { armies: stats.armies, regiments: stats.regiments }],
        stability: ["misc.nationInfo.stability"],
        tendency: ["misc.tendency.title"],
    });
    const parts = trustedParts({ badge: nation ? tendencyBadge(nation, state) : "—" });
    return html`<div class="kv-row"><dt>${text.provinces}</dt><dd><span class="game-text game-text--construction">${text.provinceValue}</span></dd></div>
        <div class="kv-row"><dt>${text.capital}</dt><dd><span class="game-text game-text--keyword">${capital}</span></dd></div>
        <div class="kv-row"><dt>${text.cities}</dt><dd><span class="game-text game-text--construction">${text.citiesCount}</span></dd></div>
        <div class="kv-row"><dt>${text.industryLevel}</dt><dd>
            <span class="industry-line">
                <span class="industry-meter"><i style="width:${industryWidth}%"></i></span>
                <b class="game-text--industry">${stats.factories}</b>${text.factoriesUnit}
            </span>
        </dd></div>
        <div class="kv-row"><dt>${text.farms}</dt><dd><span class="game-text game-text--funds">${text.farmsCount}</span></dd></div>
        <div class="kv-row"><dt>${text.infrastructure}</dt><dd><span class="game-text game-text--construction">${figures.coverage}%</span><span class="kv-note">${text.infrastructureAverage}</span></dd></div>
        <div class="kv-row"><dt>${text.armies}</dt><dd><span class="game-text game-text--manpower">${text.armyValue}</span></dd></div>
        <div class="kv-row"><dt>${text.stability}</dt><dd><span class="game-text game-text--stability">${stability}</span></dd></div>
        <div class="kv-row"><dt>${text.tendency}</dt><dd>${parts.badge}</dd></div>`;
}

/**
 * The one nation-overview body used by the nation detail panel, the diplomacy
 * card and the topbar hover. All three render this exact markup, so colours
 * and every figure stay in sync by construction.
 */
export function nationOverviewBody(state: GameState, stats: NationStats, extraClass = ""): string {
    const nationId = stats.nationId;
    const pact = hasDefensePact(state, 0, nationId);
    const text = resolveTexts({
        pact: ["misc.nationInfo.pact"],
        pactHelp: ["misc.nationInfo.pactHelp"],
        pactText: pact
            ? ["misc.nationInfo.pactText", { name: state.nations[nationId]?.name ?? "?" }]
            : ["misc.common.none"],
    });
    const parts = trustedParts({
        rows: nationInfoRows(state, stats),
        help: helpButton({ title: text.pactHelp, body: t("game.defensePact.help.body") }),
    });
    return html`<dl class="kv${extraClass}">
        ${parts.rows}
        <div class="kv-row"><dt>${text.pact}</dt><dd>${text.pactText} ${parts.help}</dd></div>
    </dl>`;
}
