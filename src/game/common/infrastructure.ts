/** Pure infrastructure curves shared by economy, rules, supply and construction. */

import { INFRASTRUCTURE_MAX } from "../types/building.ts";
import {
    RESOURCE_INFRASTRUCTURE_BASE, RESOURCE_INFRASTRUCTURE_PER_LEVEL,
    SUPPLY_INFRASTRUCTURE_BONUS_PER_LEVEL,
} from "../types/economy.ts";
import { NEUTRAL } from "../types/world.ts";
import type { GameState } from "../types/state.ts";

export function clampInfrastructure(level: number): number {
    return Number.isFinite(level) ? Math.max(0, Math.min(INFRASTRUCTURE_MAX, Math.floor(level))) : 0;
}

/** Occupied outlying provinces cannot borrow the center owner's roads. */
export function infrastructureLevel(state: GameState, site: number): number {
    const province = state.provinces[site];
    const region = province && state.states[province.stateId];
    if (!region || province.owner === NEUTRAL || state.provinces[region.center].owner !== province.owner) return 0;
    return clampInfrastructure(region.infrastructure);
}

export function infrastructureOutputMultiplier(level: number): number {
    return 0.8 + 0.05 * clampInfrastructure(level);
}

/** Resource-chain curve: 60% baseline, +10% per infrastructure level. */
export function resourceYieldMultiplier(level: number): number {
    return RESOURCE_INFRASTRUCTURE_BASE + RESOURCE_INFRASTRUCTURE_PER_LEVEL * clampInfrastructure(level);
}

export function infrastructureBuildMultiplier(level: number): number {
    return 0.8 + 0.05 * clampInfrastructure(level);
}

export function infrastructureMoveMultiplier(level: number): number {
    return 1 - 0.05 * clampInfrastructure(level);
}

export function infrastructureSupplyBonus(level: number): number {
    return SUPPLY_INFRASTRUCTURE_BONUS_PER_LEVEL * clampInfrastructure(level);
}
