/** State-level combat maths. Provinces contribute terrain only as an aggregate. */

import { BIOME_PROFILES } from "./terrain/biome.ts";
import { orgFactor } from "./rules.ts";
import { BATTLE_BASE_WIDTH, BATTLE_WIDTH_CAP, BATTLE_WIDTH_PER_ADMIN, BATTLE_WIDTH_PER_FORT, REINFORCE_CHANCE_BASE, REINFORCE_CHANCE_MAX, REINFORCE_CHANCE_MIN, REINFORCE_CHANCE_PER_ATK, REINFORCE_CHANCE_PER_MP, REINFORCE_CHANCE_PER_SUPPLY, TERRAIN_ATTACK_PENALTY_CAP, TERRAIN_ATTACK_PENALTY_PER_COST, TERRAIN_DEFENSE_BONUS_CAP, TERRAIN_DEFENSE_BONUS_PER_COST } from "./types/battle.ts";
import { MAX_HP, UNIT_PROFILES } from "./types/unit.ts";
import type { Army } from "./types/organization.ts";
import type { StateRegion } from "./types/entities.ts";
import type { GameState } from "./types/state.ts";
import { UnitKind } from "./types/unit.ts";

export {
    GARRISON_RECOVERY_PER_FORT, GARRISON_RECOVERY_RATE, boostGarrison, garrisonArmiesOf,
    garrisonCapacity, garrisonHp, garrisonRecoveryRate, initializeGarrison, recoverGarrison,
    refreshGarrisonCapacity, resetGarrison,
} from "./garrisons.ts";

function fortLevel(region: StateRegion): number {
    return region.buildings.filter((building) => building === "fort").length;
}

function adminLevel(region: StateRegion): number {
    return region.buildings.filter((building) => building === "admin").length;
}

/** Multipliers from all passable provinces; difficult terrain hurts the attacker and helps the defender. */
export interface TerrainModifiers {
    readonly attack: number;
    readonly defense: number;
}

export function terrainModifiers(state: GameState, region: StateRegion): TerrainModifiers {
    let total = 0;
    let count = 0;
    for (const site of region.provinces) {
        if (!state.terrain.passable[site]) continue;
        total += BIOME_PROFILES[state.terrain.biomeAt(site)].terrainCost;
        count++;
    }
    if (count === 0) return { attack: 1, defense: 1 };
    const difficulty = Math.max(0, total / count - 1);
    const attackPenalty = Math.min(TERRAIN_ATTACK_PENALTY_CAP, difficulty * TERRAIN_ATTACK_PENALTY_PER_COST);
    const defenseBonus = Math.min(TERRAIN_DEFENSE_BONUS_CAP, difficulty * TERRAIN_DEFENSE_BONUS_PER_COST);
    return { attack: 1 - attackPenalty, defense: 1 + defenseBonus };
}

/** Neighbouring states under a different owner set the base width. */
export function borderStateCount(state: GameState, region: StateRegion): number {
    const owner = state.provinces[region.center].owner;
    const neighbours = new Set<number>();
    for (const site of region.provinces) {
        for (const edge of state.graph.adjacency[site]) {
            const other = state.provinces[edge.site];
            if (!other || !state.terrain.passable[edge.site]) continue;
            if (other.stateId === region.id || other.stateId < 0) continue;
            if (state.provinces[state.states[other.stateId].center].owner === owner) continue;
            neighbours.add(other.stateId);
        }
    }
    return neighbours.size;
}

/** Width from border contacts and the defended state's fort/admin buildings, capped. */
export function battleWidth(state: GameState, region: StateRegion): number {
    const width = BATTLE_BASE_WIDTH
        + borderStateCount(state, region)
        + fortLevel(region) * BATTLE_WIDTH_PER_FORT
        + adminLevel(region) * BATTLE_WIDTH_PER_ADMIN;
    return Math.min(BATTLE_WIDTH_CAP, width);
}

export function armyPower(army: Army, attack: boolean): number {
    let power = 0;
    for (const regiment of army.regiments) {
        if (regiment.hp <= 0) continue;
        const profile = UNIT_PROFILES[regiment.kind];
        power += (attack ? profile.atk : profile.def) * (Math.max(0, regiment.hp) / MAX_HP);
    }
    return power * orgFactor(army.org);
}

/** Stat table used for reinforcement rolls; garrison units always use their own weak profile. */
export function unitStatKind(army: Army): UnitKind {
    if (army.boundState !== undefined) return UnitKind.GARRISON;
    return army.regiments.find((regiment) => regiment.hp > 0)?.kind
        ?? army.regiments[0]?.kind
        ?? UnitKind.INFANTRY;
}

/** Average movement attribute of a unit; zero for an empty unit. */
export function armySpeed(army: Army, statKind?: UnitKind): number {
    const alive = army.regiments.filter((regiment) => regiment.hp > 0);
    if (alive.length === 0) return 0;
    return alive.reduce((sum, regiment) => sum + UNIT_PROFILES[statKind ?? regiment.kind].mp, 0) / alive.length;
}

/** Average attack attribute of a unit; zero for an empty unit. */
export function armyAttack(army: Army, statKind?: UnitKind): number {
    const alive = army.regiments.filter((regiment) => regiment.hp > 0);
    if (alive.length === 0) return 0;
    return alive.reduce((sum, regiment) => sum + UNIT_PROFILES[statKind ?? regiment.kind].atk, 0) / alive.length;
}

/** Entry chance combines movement speed, attack strength and origin supply. */
export function reinforcementChance(army: Army, supply: number, statKind?: UnitKind): number {
    const chance = REINFORCE_CHANCE_BASE
        + REINFORCE_CHANCE_PER_MP * armySpeed(army, statKind)
        + REINFORCE_CHANCE_PER_ATK * armyAttack(army, statKind)
        + REINFORCE_CHANCE_PER_SUPPLY * Math.max(0, Math.min(1, supply));
    return Math.max(REINFORCE_CHANCE_MIN, Math.min(REINFORCE_CHANCE_MAX, chance));
}

/** Turns before a unit may be rolled; faster units arrive sooner. */
export function reinforcementEta(army: Army, distanceCost: number, statKind?: UnitKind): number {
    const speed = armySpeed(army, statKind);
    if (speed <= 0) return 99;
    return Math.max(0, Math.ceil(distanceCost / speed) - 1);
}

/** Distribution of a damage pool over regiments proportional to remaining HP. */
export function applyDamage(regiments: { hp: number }[], pool: number): number {
    let remaining = Math.max(0, Math.round(pool));
    const totalHp = regiments.reduce((sum, regiment) => sum + Math.max(0, regiment.hp), 0);
    if (remaining <= 0 || totalHp <= 0) return 0;

    let applied = 0;
    for (const regiment of regiments) {
        if (remaining <= 0) break;
        if (regiment.hp <= 0) continue;
        const share = Math.ceil((remaining * regiment.hp) / totalHp);
        const damage = Math.min(regiment.hp, share, remaining);
        regiment.hp -= damage;
        remaining -= damage;
        applied += damage;
    }
    if (remaining > 0) {
        for (const regiment of regiments) {
            if (remaining <= 0) break;
            const damage = Math.min(regiment.hp, remaining);
            regiment.hp -= damage;
            remaining -= damage;
            applied += damage;
        }
    }
    return applied;
}

/** Sum of regiment HP for one unit. */
export function armyHp(army: Army): number {
    return army.regiments.reduce((sum, regiment) => sum + Math.max(0, regiment.hp), 0);
}
