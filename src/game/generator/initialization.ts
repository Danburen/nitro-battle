import { t } from "../../i18n/index.ts";
import { chipToken } from "../../common/text/spec.ts";
import { Biome } from "../terrain/biome.ts";
import { surfaceDistance } from "../terrain/surface.ts";
import type { RandomSource } from "../../common/random/types.ts";
import { spawnArmy } from "../armies.ts";
import { initializeGarrison, refreshGarrisonCapacity } from "../battle.ts";
import { armyUnitCap } from "../stateArmies.ts";
import { computeSupply } from "../supply.ts";
import { NEUTRAL } from "../types/world.ts";
import { START_ORG } from "../types/organization.ts";
import { UnitKind } from "../types/unit.ts";
import { stateBuildingSlots } from "../economy.ts";
import type { GameState } from "../types/state.ts";
import { compensateStartingNations, ensureStartingResourceDeposits } from "./balance.ts";

const POP_BIOMES = new Set<number>([Biome.PLAINS, Biome.FOREST, Biome.HILLS, Biome.BEACH]);

export function initializeWorld(state: GameState, rand: RandomSource): void {
    const { terrain, provinces, states, nations } = state;

    for (const region of states) {
        region.buildings = [];
        region.infrastructure = 1;
        region.prodFactories = 0;
        // Farms and factories live in provinces and share the state's building slots.
        const slots = stateBuildingSlots(region);
        const capital = region.center;
        const members = region.provinces.filter((site) => terrain.passable[site] && site !== capital);
        // One farm or factory per province, matching canBuildProvince() during play.
        let placed = 0;
        if (slots > 0 && terrain.passable[capital]) {
            provinces[capital].buildings.push(slots > 1 ? "factory" : "farm");
            placed++;
        }
        // Leave the last slot open so balance compensation can place bonus farms.
        for (const site of members) {
            if (placed >= slots - 1) break;
            provinces[site].buildings.push("farm");
            placed++;
        }
        region.factories = region.provinces.filter((site) => provinceHasFactory(state, site)).length;
        if (provinces[capital].isCapital) region.buildings.push("admin");
        initializeGarrison(state, region);
    }

    if (state.settings.balanceNations) compensateStartingNations(state);
    ensureStartingResourceDeposits(state);

    for (const province of provinces) {
        province.coreNation = province.owner;
        province.legalOwner = province.owner;
        province.occupation = 100;
        if (!terrain.passable[province.site]) continue;
        province.population = 1 + (POP_BIOMES.has(terrain.biomeAt(province.site)) ? 1 : 0)
            + (province.isCity ? 1 : 0) + (province.isCapital ? 2 : 0) + rand.nextInt(0, 2);
    }
    for (const region of states) refreshGarrisonCapacity(state, region);

    for (const nation of nations) {
        const cap = armyUnitCap(state, nation.id);
        let units = 0;
        const spawn = (stateId: number, kinds: readonly UnitKind[]): boolean => {
            if (units + kinds.length > cap) return false;
            // One deployable unit per army; each gets its own name as it is raised.
            for (const kind of kinds) {
                spawnArmy(state, nation.id, [kind], START_ORG, stateId);
                units++;
            }
            return true;
        };
        spawn(provinces[nation.capital].stateId, [UnitKind.INFANTRY, UnitKind.INFANTRY, UnitKind.INFANTRY, UnitKind.TANK]);
        const cities = states
            .filter((region) => provinces[region.center].owner === nation.id && provinces[region.center].isCity
                && region.center !== nation.capital)
            .sort((a, b) => surfaceDistance(state.graph.sites[a.center], state.graph.sites[nation.capital], state.graph.domain)
                - surfaceDistance(state.graph.sites[b.center], state.graph.sites[nation.capital], state.graph.domain));
        for (const region of cities.slice(0, 2)) {
            if (!spawn(region.id, [UnitKind.INFANTRY, UnitKind.INFANTRY])) spawn(region.id, [UnitKind.INFANTRY]);
        }
    }

    // Distribute production workers after all starting units exist.
    const owned = states.filter((region) => provinces[region.center].owner !== NEUTRAL);
    for (const region of owned) {
        const total = region.factories;
        region.prodFactories = total;
    }
    for (const nation of nations) {
        const national = owned.filter((region) => provinces[region.center].owner === nation.id);
        const total = national.reduce((sum, region) => sum + region.factories, 0);
        let prod = total - Math.max(1, Math.ceil(total / 3));
        for (const region of national) {
            region.prodFactories = Math.max(0, Math.min(region.factories, prod));
            prod -= region.prodFactories;
        }
    }

    state.supply = computeSupply(state);
    state.supplyDirty = false;
    const chips = nations.map((nation) => chipToken(nation.color, nation.name));
    state.log.push({
        day: 1,
        text: t("game.generator.initial.battleStart", { nations: chips.join(" ") }),
        tone: "system",
        nationId: NEUTRAL,
    });
}

function provinceHasFactory(state: GameState, site: number): boolean {
    return state.provinces[site]?.buildings.includes("factory") ?? false;
}
