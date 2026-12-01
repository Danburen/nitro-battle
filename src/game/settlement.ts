import { t } from "../i18n/index.ts";
import type { GameCore } from "./core.ts";
import { checkVictory, transferControl, transferState } from "./conquest.ts";
import { advanceDiplomacy, dropOffers, isAtWar, setWar } from "./diplomacy.ts";
import { hasMilitaryAccess } from "./access.ts";
import { refreshGarrisonCapacity } from "./battle.ts";
import { clampResources, resourceRates } from "./economy.ts";
import { armiesOfState } from "./armies.ts";
import { stateOwner } from "./rules.ts";
import { RESERVE_STATE } from "./types/organization.ts";
import { MAX_HP, UNIT_PROFILES } from "./types/unit.ts";
import type { GameState } from "./types/state.ts";
import type { War } from "./types/diplomacy.ts";

function capitulated(state: GameState, nation: number, opponent: number): boolean {
    const territory = state.provinces.filter((province) => province.legalOwner === nation);
    if (territory.length === 0) return false;
    const held = territory.filter((province) => province.owner === opponent).length;
    const uncontested = territory.every((province) => province.owner === nation || province.owner === opponent);
    return uncontested && (held === territory.length ||
        (state.provinces[state.nations[nation].capital].owner === opponent && held / territory.length >= 0.6));
}

export function warGoalProgress(state: GameState, war: War): { held: number; total: number; canEnforce: boolean } {
    const sites = war.goal === "annex"
        ? state.provinces.filter((province) => province.legalOwner === war.defender).map((province) => province.site)
        : war.stateId === null ? [] : [state.states[war.stateId].center];
    const held = sites.filter((site) => state.provinces[site].legalOwner === war.defender &&
        state.provinces[site].owner === war.aggressor).length;
    return {
        held,
        total: sites.length,
        canEnforce: sites.length > 0 && (war.goal === "annex"
            ? capitulated(state, war.defender, war.aggressor)
            : held === sites.length),
    };
}

function endPairWar(core: GameCore, a: number, b: number): void {
    const state = core.state;
    setWar(state, a, b, false);
    for (let i = state.wars.length - 1; i >= 0; i--) {
        const war = state.wars[i];
        if ((war.aggressor === a && war.defender === b) || (war.aggressor === b && war.defender === a)) state.wars.splice(i, 1);
    }
    dropOffers(state, a, b);
}

function restorePairTerritory(core: GameCore, a: number, b: number): void {
    for (const province of core.state.provinces) {
        if ((province.legalOwner === a && province.owner === b) ||
            (province.legalOwner === b && province.owner === a)) transferControl(core, province.site, province.legalOwner);
    }
}

function retireLandlessNations(core: GameCore): void {
    const state = core.state;
    for (const nation of state.nations) {
        if (!nation.alive || state.provinces.some((province) => province.legalOwner === nation.id)) continue;
        nation.alive = false;
        core.emit({ type: "relations" });
        for (const other of state.nations) {
            if (isAtWar(state, nation.id, other.id)) endPairWar(core, nation.id, other.id);
        }
        dropOffers(state, nation.id, nation.id);
        for (const province of state.provinces) {
            if (province.owner === nation.id) transferControl(core, province.site, province.legalOwner);
        }
        for (const army of [...state.armies.values()]) {
            if (army.nation === nation.id) core.removeArmy(army, false);
        }
        for (let i = state.construction.length - 1; i >= 0; i--) {
            if (state.construction[i].nation === nation.id) state.construction.splice(i, 1);
        }
        core.log(t("game.settlement.annexed", { nation: core.nationChip(nation.id) }), "system", nation.id, true, {
            kind: "annex",
            nation: nation.id,
        });
    }
}

function relocateCapitals(state: GameState): void {
    for (const province of state.provinces) province.isCapital = false;
    for (const nation of state.nations) {
        if (!nation.alive) continue;
        if (state.provinces[nation.capital].legalOwner !== nation.id) {
            const territory = state.provinces.filter((province) => province.legalOwner === nation.id);
            territory.sort((a, b) => Number(b.owner === nation.id) - Number(a.owner === nation.id) ||
                Number(b.isCity) - Number(a.isCity) || a.site - b.site);
            nation.capital = territory[0].site;
        }
        state.provinces[nation.capital].isCapital = true;
    }
}

function repatriateArmies(core: GameCore): void {
    const state = core.state;
    const displaced = [...state.armies.values()].filter((army) => {
        if (army.stateId < 0 || army.boundState !== undefined) return false;
        const controller = stateOwner(state, army.stateId);
        return controller !== army.nation && !isAtWar(state, army.nation, controller) &&
            !hasMilitaryAccess(state, army.nation, controller);
    });
    for (const army of displaced) {
        const destinations = state.states
            .filter((region) => stateOwner(state, region.id) === army.nation)
            .sort((a, b) => armiesOfState(state, a.id).length - armiesOfState(state, b.id).length || a.id - b.id);
        const destination = destinations[0];
        if (destination) {
            core.stationArmy(army, destination.id);
            core.log(t("game.settlement.withdraw", {
                nation: core.nationChip(army.nation), army: army.name, province: destination.name,
            }), "diplo", army.nation);
        } else {
            const manpower = army.regiments.reduce((sum, regiment) =>
                sum + UNIT_PROFILES[regiment.kind].manpowerCost * regiment.hp / MAX_HP, 0);
            state.nations[army.nation].manpower += manpower;
            core.stationArmy(army, RESERVE_STATE);
            core.log(t("game.settlement.demobilized", {
                nation: core.nationChip(army.nation), army: army.name,
            }), "diplo", army.nation);
        }
    }
    for (const nation of state.nations) if (nation.alive) clampResources(nation, resourceRates(state, nation.id));
}

function finishTreaty(core: GameCore, originalOwners: number[], originalCapitals: boolean[], a: number, b: number): void {
    const state = core.state;
    retireLandlessNations(core);
    relocateCapitals(state);
    repatriateArmies(core);
    for (const region of state.states) refreshGarrisonCapacity(state, region);
    for (const province of state.provinces) {
        if (province.owner !== originalOwners[province.site] || province.isCapital !== originalCapitals[province.site]) {
            core.emit({ type: "capture", province: province.site, nationId: province.owner, eliminated: null });
        }
    }
    state.supplyDirty = true;
    advanceDiplomacy(core);
    core.emit({ type: "peace", a, b });
    checkVictory(core);
    core.emit({ type: "state" });
}

export function settlePeace(core: GameCore, a: number, b: number): void {
    const state = core.state;
    if (!isAtWar(state, a, b)) return;
    const owners = state.provinces.map((province) => province.owner);
    const capitals = state.provinces.map((province) => province.isCapital);
    endPairWar(core, a, b);
    restorePairTerritory(core, a, b);
    core.log(t("game.settlement.whitePeace", {
        a: core.nationChip(a), b: core.nationChip(b),
    }), "diplo", a, true, {
        kind: "peace",
        nation: a,
    });
    finishTreaty(core, owners, capitals, a, b);
}

export function enforceWarGoal(core: GameCore, nation: number, target: number): boolean {
    const state = core.state;
    if (state.winner !== null || !isAtWar(state, nation, target)) return false;
    const war = state.wars.find((entry) => entry.aggressor === nation && entry.defender === target);
    if (!war || !warGoalProgress(state, war).canEnforce) return false;
    const owners = state.provinces.map((province) => province.owner);
    const capitals = state.provinces.map((province) => province.isCapital);
    const sites = war.goal === "annex"
        ? state.provinces.filter((province) => province.legalOwner === target).map((province) => province.site)
        : war.stateId === null ? [] : [state.states[war.stateId].center];
    endPairWar(core, nation, target);
    if (war.goal === "conquest" && war.stateId !== null) {
        for (const site of state.states[war.stateId].provinces) state.provinces[site].legalOwner = nation;
        transferState(core, war.stateId, nation, target);
    }
    for (const site of sites) {
        const province = state.provinces[site];
        if (province.legalOwner !== target) continue;
        province.legalOwner = nation;
        transferControl(core, site, nation);
    }
    restorePairTerritory(core, nation, target);
    core.log(war.goal === "annex"
        ? t("game.settlement.annexNation", { nation: core.nationChip(nation), target: core.nationChip(target) })
        : t("game.settlement.seizeState", {
            nation: core.nationChip(nation), state: state.states[war.stateId!].name,
        }), "diplo", nation, true, {
        kind: "annex",
        nation,
    });
    finishTreaty(core, owners, capitals, nation, target);
    return true;
}

export function resolveWarOutcomes(core: GameCore): void {
    for (const war of [...core.state.wars]) {
        if (!isAtWar(core.state, war.aggressor, war.defender)) continue;
        if (warGoalProgress(core.state, war).canEnforce) {
            enforceWarGoal(core, war.aggressor, war.defender);
        } else if (capitulated(core.state, war.aggressor, war.defender)) {
            core.log(t("game.settlement.attackFailed", {
                aggressor: core.nationChip(war.aggressor), defender: core.nationChip(war.defender),
            }), "diplo", war.defender, true, {
                kind: "peace",
                nation: war.defender,
            });
            settlePeace(core, war.aggressor, war.defender);
        }
    }
}
