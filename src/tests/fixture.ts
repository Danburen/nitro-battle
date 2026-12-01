/** Shared deterministic state fixtures for regression tests (no DOM, no renderer). */
import { Biome, BiomeMap } from "../game/terrain/biome.ts";
import { garrisonArmiesOf, initializeGarrison, refreshGarrisonCapacity } from "../game/garrisons.ts";
import { createRequestCooldown } from "../game/requests.ts";
import { DEFAULT_POLICIES } from "../game/types/policy.ts";
import { NEUTRAL } from "../game/types/world.ts";
import type { Nation, Province, StateRegion } from "../game/types/entities.ts";
import type { GameState } from "../game/types/state.ts";
import { MAX_HP } from "../game/types/unit.ts";

export interface FixtureOptions {
    /** Province count of each state, in state order. */
    readonly sizes?: readonly number[];
    /** Controller of each state; NEUTRAL states are hostile-free and unclaimable. */
    readonly owners?: readonly number[];
    readonly seed?: number;
    readonly funds?: number;
    readonly industry?: number;
    readonly manpower?: number;
    readonly politicalPower?: number;
    readonly garrison?: number;
    /** Mark the first province of each state as a city/settlement. */
    readonly cities?: boolean;
    /** Build full Voronoi cells (polygons/neighbours) for renderer tests. */
    readonly cells?: boolean;
}

/**
 * A simple left-to-right line map with one state per `owners` entry. Provinces
 * are wired to their immediate neighbours; renderer fixtures additionally get
 * square cells so overlay assertions can compare polygons.
 */
export function lineState(options: FixtureOptions = {}): GameState {
    const sizes = options.sizes ?? [16, 16];
    const owners = options.owners ?? [0, 1];
    const provinces: Province[] = [];
    const states: StateRegion[] = [];

    for (let id = 0; id < owners.length; id++) {
        const owner = owners[id];
        const center = provinces.length;
        const members: number[] = [];
        for (let i = 0; i < sizes[id]; i++) {
            const site = provinces.length;
            members.push(site);
            provinces.push({
                site, name: `P${site}`, owner, legalOwner: owner,
                isCity: options.cities === true && i === 0, isCapital: false,
                hasSettlement: options.cities === true && i === 0,
                income: 4, population: 2,
                coreNation: owner, occupation: owner === NEUTRAL ? 0 : 100,
                buildings: [], deposits: { raw: 0, food: 0 }, stateId: id,
            });
        }
        const garrison = options.garrison ?? 20;
        states.push({
            id, name: `S${id}`, center, provinces: members, culture: 0,
            buildings: [], factories: 1, prodFactories: 0, infrastructure: 0,
            garrison, garrisonMax: garrison,
        });
    }

    const nationIds = [...new Set(owners.filter((owner) => owner >= 0))].sort((a, b) => a - b);
    const nations: Nation[] = nationIds.map((id) => {
        const capital = provinces.find((province) => province.owner === id)!.site;
        provinces[capital].isCapital = true;
        return {
            id, name: `N${id}`, color: id === 0 ? "#1f6feb" : "#da3633",
            isPlayer: id === 0, tendency: "balanced", capital, alive: true,
            funds: options.funds ?? 10000, industry: options.industry ?? 10000,
            manpower: options.manpower ?? 10000,
            raw: 0, food: 0, politicalPower: options.politicalPower ?? 20,
            stability: 70, policies: { ...DEFAULT_POLICIES },
        };
    });

    const count = provinces.length;
    const step = options.cells ? 100 : 1;
    const domain = options.cells
        ? {
            width: count * 100, height: 600,
            periodicX: true, periodicY: false,
        }
        : {
            width: count + 1, height: 10,
            periodicX: true, periodicY: false,
        };
    const sites = provinces.map((province) => ({
        id: province.site, x: province.site * step + step / 2, y: options.cells ? 200 : 0,
    }));
    const graph = {
        domain, sites,
        mesh: { domain, points: sites, triangles: new Int32Array(), halfedges: new Int32Array() },
        vertices: [], edges: [],
        adjacency: provinces.map((province) => [province.site - 1, province.site + 1]
            .filter((site) => site >= 0 && site < count).map((site) => ({ site }))),
        cellCost: sites.map(() => 1),
        cells: options.cells ? sites.map((point) => ({
            site: point.id, centroid: point, bounded: true, area: 8000, edges: [], neighbors: [],
            polygon: [
                { x: point.x - 40, y: 150 }, { x: point.x + 40, y: 150 },
                { x: point.x + 40, y: 250 }, { x: point.x - 40, y: 250 },
            ],
        })) : undefined,
    } as unknown as GameState["graph"];

    const terrain = new BiomeMap(count);
    terrain.passable.fill(1);
    terrain.terrainCost.fill(1);
    terrain.biome.fill(Biome.PLAINS);

    const result: GameState = {
        settings: { seed: options.seed ?? 42, mapSize: "small", nationCount: nations.length },
        graph, terrain, provinces, states, nations,
        armies: new Map(), battles: [], construction: [], unitOrders: [],
        supply: null, supplyDirty: true, day: 1, seasonIndex: 0, selected: null,
        war: nationIds.map(() => nationIds.map(() => false)),
        warSince: nationIds.map(() => nationIds.map(() => -1)),
        peaceOffers: [],
        truce: nationIds.map(() => nationIds.map(() => -1)),
        peaceCooldown: nationIds.map(() => -1),
        claims: [], diplomaticActions: [], wars: [], defensePacts: [], diplomaticRequests: [],
        defensePactCooldown: nationIds.map(() => nationIds.map(() => -1)),
        requestCooldown: createRequestCooldown(nations.length),
        nextDiplomaticActionId: 1, nextDefensePactId: 1, nextRequestId: 1,
        tradeAgreements: [], nextTradeId: 1,
        log: [], winner: null, nextArmyId: 1, nextBattleId: 1,
        nextRegimentId: 1, nextConstructionId: 1, nextUnitOrderId: 1,
        stats: { battles: 0, captures: 0, recruited: 0, losses: 0 },
    };
    for (const region of result.states) {
        const requested = region.garrison;
        initializeGarrison(result, region);
        let remaining = Math.max(0, Math.min(region.garrisonMax, requested));
        for (const unit of garrisonArmiesOf(result, region.id)) {
            for (const regiment of unit.regiments) {
                if (remaining <= 0) break;
                const restored = Math.min(MAX_HP, remaining);
                regiment.hp = restored;
                remaining -= restored;
            }
        }
        refreshGarrisonCapacity(result, region);
    }
    return result;
}
