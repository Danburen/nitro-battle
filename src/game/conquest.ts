import { t } from "../i18n/index.ts";
import type { GameCore } from "./core.ts";
import { resetGarrison } from "./battle.ts";
import { BUILD_REFUND } from "./types/unit.ts";
import { RESERVE_STATE } from "./types/organization.ts";
import type { BattleReport } from "./types/log.ts";
import type { GameState } from "./types/state.ts";
import { adjacentOwnStates } from "./rules.ts";
import { resolveScoreVictory, VICTORY_DAY_LIMIT } from "./victory.ts";

/** Transfer one province; kept as the low-level primitive for treaty restoration. */
export function transferControl(core: GameCore, site: number, nation: number): boolean {
    const state = core.state;
    const province = state.provinces[site];
    if (province.owner === nation) return false;
    province.owner = nation;
    province.occupation = province.coreNation === nation ? 100 : 0;
    for (let i = state.construction.length - 1; i >= 0; i--) {
        const order = state.construction[i];
        if (order.site !== site || order.nation === nation) continue;
        const owner = state.nations[order.nation];
        if (owner?.alive) {
            owner.funds += order.paidFunds * BUILD_REFUND;
            owner.industry += order.paidIndustry * BUILD_REFUND;
        }
        state.construction.splice(i, 1);
    }
    state.supplyDirty = true;
    return true;
}

/** A state is the unit of conquest: every province flips together. */
export function transferState(
    core: GameCore, stateId: number, nation: number, previousOwner: number, battle?: BattleReport,
): boolean {
    const state = core.state;
    const region = state.states[stateId];
    if (!region || region.provinces.every((site) => state.provinces[site].owner === nation)) return false;
    for (const site of region.provinces) transferControl(core, site, nation);

    resetGarrison(state, region, nation);

    // Every foreign unit left behind in the captured state falls back to its own territory.
    for (const army of [...state.armies.values()]) {
        if (army.nation === nation || army.stateId !== stateId || army.boundState !== undefined) continue;
        const fallback = adjacentOwnStates(state, army.nation, stateId)[0] ?? RESERVE_STATE;
        army.stateId = fallback;
    }

    state.stats.captures++;
    const center = state.provinces[region.center];
    const flag = center.isCapital ? t("game.conquest.capitalFlag")
        : center.isCity ? t("game.conquest.cityFlag") : "";
    core.log(t("game.conquest.captureState", {
        nation: core.nationChip(nation), province: center.name, state: region.name, flag,
    }), "capture", nation, true, {
        kind: "capture", nation, previousOwner, site: center.site, province: center.name,
        stateName: region.name, stateFlipped: true, battle,
    });
    core.emit({ type: "capture", province: center.site, nationId: nation, eliminated: null, stateFlipped: true });
    checkVictory(core);
    return true;
}

/** Losing every controlled state is defeat, independent of treaty/legal-owner flags. */
function controlsTerritory(state: GameState, nationId: number): boolean {
    return state.states.some((region) => state.provinces[region.center]?.owner === nationId)
        || state.provinces.some((province) => province.owner === nationId);
}

export function checkVictory(core: GameCore): void {
    const state = core.state;
    if (state.winner !== null) return;
    const player = state.nations[0];
    if (!player.alive || !controlsTerritory(state, player.id)) {
        player.alive = false;
        state.winner = -1;
        core.log(t("game.conquest.defeat", { nation: core.nationChip(0) }), "system", 0, true, { kind: "global", nation: 0 });
        core.emit({ type: "gameover", winner: -1 });
        return;
    }
    if (!state.nations.some((nation) => !nation.isPlayer && nation.alive && controlsTerritory(state, nation.id))) {
        state.winner = player.id;
        core.log(t("game.conquest.victory", { nation: core.nationChip(0) }), "system", 0, true, { kind: "global", nation: 0 });
        core.emit({ type: "gameover", winner: player.id });
        return;
    }
    if (state.day >= VICTORY_DAY_LIMIT) resolveScoreVictory(core);
}
