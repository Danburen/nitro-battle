import type { RandomSource, SerializedRandomState } from "../../common/random/types.ts";
import { claimedDefenseSites } from "../defense.ts";
import { canBuild, canBuildProvince, canTrain, factoryTotals, resourceRates } from "../economy.ts";
import { isHostileState, stateOwner, statesReachable } from "../rules.ts";
import { availableOrigins, canAttackState } from "../stateBattle.ts";
import { armyUnitCap, nationUnitCount } from "../stateArmies.ts";
import { BUILDING_PROFILES } from "../types/building.ts";
import { RESERVE_STATE } from "../types/organization.ts";
import { UNIT_PROFILES, UnitKind } from "../types/unit.ts";
import type { GameState } from "../types/state.ts";
import type { ProvinceBuildingKind, StateBuildingKind } from "../types/building.ts";
import type { UnitKind as UnitKindType } from "../types/unit.ts";
import { tendencyProfileOf, tendencyTuning } from "./tendencies.ts";
import type { AIAction, AIController, AITendencyProfile } from "./types.ts";

const FUNDS_RESERVE = 150;
const MAX_TRAINS_PER_TURN = 2;
const MAX_BUILDS_PER_TURN = 1;

/** Economic opponent: builds, recruits into reserve and opens state battles. */
export class StandardAI implements AIController {
    readonly nationId: number;
    private readonly rand: RandomSource;

    constructor(nationId: number, rand: RandomSource) {
        this.nationId = nationId;
        this.rand = rand;
    }

    snapshotRandom(): SerializedRandomState {
        return this.rand.snapshot();
    }

    restoreRandom(state: SerializedRandomState): void {
        this.rand.restore(state);
    }

    takeTurn(state: GameState): AIAction[] {
        const actions: AIAction[] = [];
        if (!state.nations[this.nationId].alive) return actions;

        const profile = tendencyProfileOf(state.nations[this.nationId]?.tendency);
        const frontDistance = this.frontDistance(state);

        const builds = this.pickBuilds(state, profile);
        actions.push(...builds);
        const { total } = factoryTotals(state, this.nationId);
        const queued = state.construction.filter((order) => order.nation === this.nationId).length + builds.length;
        const idle = Math.min(total, Math.max(1, Math.ceil(total / 3), Math.min(Math.max(1, total - 1), queued * 2)));
        actions.push({ kind: "factoryProduction", prod: total - idle });
        actions.push(...this.pickTrains(state, frontDistance, profile));
        actions.push(...this.pickAttacks(state, profile));
        return actions;
    }

    private frontDistance(state: GameState): Int32Array {
        const distance = new Int32Array(state.provinces.length).fill(-1);
        const queue: number[] = [];

        for (const province of state.provinces) {
            if (!state.terrain.passable[province.site]) continue;
            if (!isHostileState(state, this.nationId, province.stateId)) continue;
            distance[province.site] = 0;
            queue.push(province.site);
        }

        for (let head = 0; head < queue.length; head++) {
            const site = queue[head];
            for (const edge of state.graph.adjacency[site]) {
                if (!state.terrain.passable[edge.site] || distance[edge.site] >= 0 ||
                    state.provinces[edge.site].owner !== this.nationId) continue;
                distance[edge.site] = distance[site] + 1;
                queue.push(edge.site);
            }
        }

        return distance;
    }

    private threatened(state: GameState, site: number): boolean {
        const regionId = state.provinces[site].stateId;
        for (const region of state.states) {
            if (region.id === regionId || !statesReachable(state, region.id, regionId)) continue;
            if (!isHostileState(state, this.nationId, region.id)) continue;
            if ([...state.armies.values()].some((army) => army.nation === stateOwner(state, region.id)
                && army.boundState === undefined && army.stateId === region.id && army.regiments.length > 0)) return true;
        }
        return false;
    }

    private pickBuilds(state: GameState, profile: AITendencyProfile): AIAction[] {
        const nation = state.nations[this.nationId];
        const pending = state.construction.filter((order) => order.nation === this.nationId).length;
        // Avoid a huge backlog while retaining simultaneous construction.
        const maxPending = Math.max(2, Math.ceil(factoryTotals(state, this.nationId).total / 5) * 2);
        if (pending >= maxPending) return [];
        let funds = nation.funds - FUNDS_RESERVE;
        let industry = nation.industry;
        const actions: AIAction[] = [];
        const rates = resourceRates(state, this.nationId);
        const rawTight = rates.raw < 0;
        const foodTight = rates.food < 0;
        let maxBuilds = Math.min(maxPending - pending, nation.funds > 800 ? 2 : MAX_BUILDS_PER_TURN);
        if (rawTight || foodTight) maxBuilds = 1;
        const spend = (kind: StateBuildingKind | ProvinceBuildingKind): boolean => {
            const cost = BUILDING_PROFILES[kind];
            if (actions.length >= maxBuilds || funds < cost.costFunds || industry < cost.costIndustry) return false;
            funds -= cost.costFunds;
            industry -= cost.costIndustry;
            return true;
        };
        const defensive = tendencyTuning(profile).fortAppetite >= 0.75;
        const regions = state.states.filter((region) => stateOwner(state, region.id) === this.nationId)
            .sort((a, b) => a.id - b.id);
        for (const region of regions) {
            const priorities: StateBuildingKind[] = defensive || this.threatened(state, region.center)
                ? ["fort", "infrastructure", "admin"]
                : ["infrastructure", "fort", "admin"];
            for (const kind of priorities) {
                if (!canBuild(state, this.nationId, region.id, kind) || !spend(kind)) continue;
                actions.push({ kind: "build", stateId: region.id, buildingKind: kind });
                break;
            }
        }
        // Farms and factories occupy the state's shared province building slots.
        const claimedSites = claimedDefenseSites(state, this.nationId);
        const ownedProvinces = state.provinces
            .filter((province) => province.owner === this.nationId && state.terrain.passable[province.site])
            .filter((province) => !province.buildings.some((kind) => kind === "farm" || kind === "factory"))
            .sort((a, b) => Number(claimedSites.has(b.site)) - Number(claimedSites.has(a.site)) || a.site - b.site);
        for (const province of ownedProvinces) {
            if (actions.length >= maxBuilds) break;
            const kind: ProvinceBuildingKind = foodTight || rawTight ? "farm" : "factory";
            if (canBuildProvince(state, this.nationId, province.site, kind) && spend(kind)) {
                actions.push({ kind: "provinceBuild", site: province.site, buildingKind: kind });
            }
        }
        return actions;
    }

    private pickTrains(state: GameState, frontDistance: Int32Array, profile: AITendencyProfile): AIAction[] {
        const nation = state.nations[this.nationId];
        const hasRoom = nationUnitCount(state, this.nationId) < armyUnitCap(state, this.nationId);
        if (!hasRoom) return [];

        const rates = resourceRates(state, this.nationId);
        // Armies eat food every day; a food deficit means no new regiments.
        if (rates.food < 0) return [];

        const claimedSites = claimedDefenseSites(state, this.nationId);
        const cities = state.provinces
            .filter((province) => province.owner === this.nationId && province.isCity)
            .map((province) => ({
                site: province.site,
                distance: frontDistance[province.site] < 0 ? Infinity : frontDistance[province.site],
                claimPriority: claimedSites.has(province.site),
            }))
            .sort((a, b) => Number(b.claimPriority) - Number(a.claimPriority) || a.distance - b.distance);

        // Aggressive nations lean on armour; defensive ones keep an infantry core.
        const artilleryBias = Math.max(0.08, 0.2 + (profile.defense - 3) * 0.02 + (profile.expansion - 3) * 0.01);
        const armourBias = Math.max(0.08, 0.25 + (profile.aggression - 3) * 0.07 - (profile.defense - 3) * 0.04);
        const actions: AIAction[] = [];
        let funds = nation.funds;
        const maxTrains = funds > 1200 ? 4 : MAX_TRAINS_PER_TURN;
        for (let i = 0; i < Math.min(maxTrains, Math.max(1, cities.length)); i++) {
            const roll = this.rand.nextFloat();
            let kind: UnitKindType = UnitKind.INFANTRY;
            if (roll < artilleryBias) kind = UnitKind.ARTILLERY;
            else if (roll < artilleryBias + armourBias) kind = UnitKind.TANK;
            if (!canTrain(state, this.nationId, kind)) kind = UnitKind.INFANTRY;
            if (!canTrain(state, this.nationId, kind)) continue;
            const unitProfile = UNIT_PROFILES[kind];
            if (funds < unitProfile.cost + FUNDS_RESERVE) continue;
            funds -= unitProfile.cost;
            actions.push({ kind: "train", unitKind: kind });
        }
        return actions;
    }

    /** Attack one adjacent hostile state when the local units can spare the men. */
    private pickAttacks(state: GameState, profile: AITendencyProfile): AIAction[] {
        if (profile.aggression < 3 && this.rand.nextFloat() > 0.35) return [];
        for (const region of state.states) {
            if (stateOwner(state, region.id) !== this.nationId) continue;
            const available = [...state.armies.values()]
                .filter((army) => army.nation === this.nationId && army.boundState === undefined
                    && (army.stateId === region.id || army.stateId === RESERVE_STATE))
                .reduce((count, army) => count + army.regiments.length, 0);
            if (available < 5) continue;
            for (const target of state.states) {
                if (!statesReachable(state, region.id, target.id)) continue;
                if (!canAttackState(state, this.nationId, target.id)) continue;
                if (!availableOrigins(state, this.nationId, target.id).includes(region.id)) continue;
                if (target.garrison > available * 4) continue;
                return [{ kind: "attack", stateId: target.id }];
            }
        }
        return [];
    }
}
