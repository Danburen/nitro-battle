/** State-level unit management. Player logistics are queued and land next day. */

import { t } from "../i18n/index.ts";
import { conscriptionProfile } from "./policy.ts";
import { populationIdentity } from "./stability.ts";
import { assignArmy, armiesOfState, nextArmyName, spawnArmy } from "./armies.ts";
import { battleWidth } from "./battle.ts";
import { stateOwner, statesReachable } from "./rules.ts";
import { isArmyCommitted, registerBattleReinforcement, registerTransferReinforcements } from "./stateBattle.ts";
import { DEPLOY_ORG, RESERVE_STATE, TRANSFER_ORG_PENALTY } from "./types/organization.ts";
import { ARMY_UNITS_PER_POP } from "./types/economy.ts";
import { UNIT_PROFILES } from "./types/unit.ts";
import { pendingArmyIds } from "./types/unitOrders.ts";
import type { GameCore } from "./core.ts";
import type { Army } from "./types/organization.ts";
import type { GameState } from "./types/state.ts";
import type { UnitKind } from "./types/unit.ts";

/** What a drag-transfer expects to move, for the compact queued-order toast. */
export interface TransferOutcome {
    readonly kinds: { readonly kind: UnitKind; readonly count: number }[];
    readonly total: number;
    /** Queued as battle reinforcements rather than as a normal state transfer. */
    readonly reinforce?: boolean;
}

/** Every friendly relocation costs a little cohesion when the order lands. */
function applyRelocationOrg(army: Army): void {
    army.org = Math.max(0, army.org - TRANSFER_ORG_PENALTY);
}

/** National troop ceiling from owned population and the conscription policy. */
export function armyUnitCap(state: GameState, nationId: number): number {
    const nation = state.nations[nationId];
    if (!nation) return 0;
    let population = 0;
    for (const province of state.provinces) {
        if (province.owner === nationId && state.terrain.passable[province.site]) {
            population += province.population * populationIdentity(province, nationId);
        }
    }
    const share = conscriptionProfile(nation, state.day).share;
    return Math.max(4, Math.floor(population * share * ARMY_UNITS_PER_POP));
}

export function nationUnitCount(state: GameState, nationId: number): number {
    let count = 0;
    for (const army of state.armies.values()) {
        if (army.nation === nationId && army.boundState === undefined) count += army.regiments.length;
    }
    return count;
}

/** Standing units plus deployments already paid for but not yet landed. */
export function reservedUnitCount(state: GameState, nationId: number): number {
    let pending = 0;
    for (const order of state.unitOrders) {
        if (order.nation === nationId && order.kind === "deploy") pending += 1;
    }
    return nationUnitCount(state, nationId) + pending;
}

/** Field slots after accounting for every queued arrival and departure. */
function projectedFreeSlots(state: GameState, stateId: number): number {
    const region = state.states[stateId];
    if (!region) return -1;
    let count = armiesOfState(state, stateId).length;
    for (const order of state.unitOrders) {
        // Reinforcements stay in their home state, so they never reserve a garrison slot.
        if (order.kind === "deploy" || order.kind === "reinforce") continue;
        if (order.fromState === stateId) count--;
        if (order.toState === stateId) count++;
    }
    return battleWidth(state, region) - Math.max(0, count);
}

/**
 * Recruit one unit into the national reserve. Resources are paid up front and
 * refunded if the order is cancelled; the unit arrives after its training time.
 */
export function recruitRegiment(core: GameCore, nationId: number, kind: UnitKind): boolean {
    const state = core.state;
    const nation = state.nations[nationId];
    if (!nation?.alive || state.winner !== null) return false;
    if (reservedUnitCount(state, nationId) >= armyUnitCap(state, nationId)) return false;
    const profile = UNIT_PROFILES[kind];
    if (nation.funds < profile.cost || nation.industry < profile.industryCost) return false;
    if (nation.manpower < profile.manpowerCost) return false;

    nation.funds -= profile.cost;
    nation.industry -= profile.industryCost;
    nation.manpower -= profile.manpowerCost;
    state.unitOrders.push({
        id: state.nextUnitOrderId++, nation: nationId, kind: "deploy",
        issuedDay: state.day, readyDay: state.day + Math.max(1, profile.trainDays),
        unitKind: kind, toState: RESERVE_STATE,
    });
    core.emit({ type: "state" });
    return true;
}

/** Disband one regiment of a kind inside a player-owned unit. */
export function disbandRegiment(core: GameCore, armyId: number, kind: UnitKind): boolean {
    const state = core.state;
    const army = state.armies.get(armyId);
    if (!army || army.nation !== 0 || army.boundState !== undefined || state.winner !== null) return false;
    if (pendingArmyIds(state).has(armyId)) return false;
    const index = army.regiments.findLastIndex((regiment) => regiment.kind === kind);
    if (index < 0) return false;
    army.regiments.splice(index, 1);
    if (army.regiments.length === 0) core.removeArmy(army, false);
    core.log(t("game.stateArmies.disband", {
        nation: core.nationChip(0), unit: UNIT_PROFILES[kind].name,
    }), "econ", 0);
    core.emit({ type: "state" });
    return true;
}

/** An adjacent own state under attack accepts reinforcements without a garrison slot. */
export function canReinforceLegion(state: GameState, armyId: number, targetStateId: number): boolean {
    const army = state.armies.get(armyId);
    if (!army || army.nation !== 0 || army.boundState !== undefined || state.winner !== null) return false;
    if (pendingArmyIds(state).has(armyId) || isArmyCommitted(state, armyId)) return false;
    if (!army.regiments.some((regiment) => regiment.hp > 0)) return false;
    if (army.stateId === RESERVE_STATE || army.stateId === targetStateId) return false;
    if (stateOwner(state, army.stateId) !== 0) return false;
    if (!state.states[targetStateId] || stateOwner(state, targetStateId) !== 0) return false;
    if (!statesReachable(state, army.stateId, targetStateId)) return false;
    return state.battles.some((battle) => battle.stateId === targetStateId && battle.result === "ongoing");
}

/** True when a unit may queue a move. Capacity includes every pending order. */
export function canAssignLegion(state: GameState, armyId: number, targetStateId: number): boolean {
    const army = state.armies.get(armyId);
    if (!army || army.nation !== 0 || army.boundState !== undefined || state.winner !== null) return false;
    if (pendingArmyIds(state).has(armyId)) return false;
    if (!army.regiments.some((regiment) => regiment.hp > 0)) return false;
    if (army.stateId === targetStateId) return false;
    if (targetStateId === RESERVE_STATE) return true;
    if (!state.states[targetStateId] || stateOwner(state, targetStateId) !== 0) return false;
    if (army.stateId !== RESERVE_STATE && !statesReachable(state, army.stateId, targetStateId)) return false;
    if (canReinforceLegion(state, armyId, targetStateId)) return true;
    return projectedFreeSlots(state, targetStateId) > 0;
}

/** Assign a unit to an own state, or recall it to the reserve, next day. */
export function assignLegion(core: GameCore, armyId: number, stateId: number): boolean {
    const state = core.state;
    if (!canAssignLegion(state, armyId, stateId)) return false;
    const army = state.armies.get(armyId)!;
    state.unitOrders.push({
        id: state.nextUnitOrderId++, nation: army.nation, kind: "assign",
        issuedDay: state.day, readyDay: state.day + 1,
        armyId, fromState: army.stateId, toState: stateId,
    });
    core.emit({ type: "state" });
    return true;
}

/** Drag-transfer: queue every eligible unit in the source state, keeping excess at home. */
export function transferLegion(core: GameCore, armyId: number, targetStateId: number): TransferOutcome | null {
    const state = core.state;
    const reinforce = canReinforceLegion(state, armyId, targetStateId);
    if (targetStateId === RESERVE_STATE || !canAssignLegion(state, armyId, targetStateId)) return null;
    const source = state.armies.get(armyId)!.stateId;
    const dragged = state.armies.get(armyId)!;
    // The grabbed unit goes first; the rest of the state follows into the same destination.
    const batch = [dragged, ...armiesOfState(state, source).filter((army) => army.id !== armyId)];
    const counts = new Map<UnitKind, number>();
    let queued = false;

    for (const army of batch) {
        if (!canAssignLegion(state, army.id, targetStateId)) continue;
        const moved = reinforce
            ? army.regiments.filter((regiment) => regiment.hp > 0)
            : army.regiments.slice(0, projectedFreeSlots(state, targetStateId));
        if (moved.length === 0) continue;
        state.unitOrders.push({
            id: state.nextUnitOrderId++, nation: army.nation, kind: reinforce ? "reinforce" : "transfer",
            issuedDay: state.day, readyDay: state.day + 1,
            armyId: army.id, fromState: army.stateId, toState: targetStateId,
        });
        queued = true;
        for (const regiment of moved) {
            if (regiment.hp > 0) counts.set(regiment.kind, (counts.get(regiment.kind) ?? 0) + 1);
        }
    }
    if (!queued) return null;

    core.emit({ type: "state" });
    return {
        kinds: [...counts.entries()]
            .map(([kind, count]) => ({ kind, count }))
            .sort((a, b) => b.count - a.count || a.kind - b.kind),
        total: [...counts.values()].reduce((sum, count) => sum + count, 0),
        reinforce,
    };
}

/** Cancel a queued order. Deployment resources are returned in full. */
export function cancelUnitOrder(core: GameCore, orderId: number): boolean {
    const state = core.state;
    const index = state.unitOrders.findIndex((order) => order.id === orderId && order.nation === 0);
    if (index < 0) return false;
    const [order] = state.unitOrders.splice(index, 1);
    if (order.kind === "deploy" && order.unitKind !== undefined) {
        const profile = UNIT_PROFILES[order.unitKind];
        const nation = state.nations[order.nation];
        nation.funds += profile.cost;
        nation.industry += profile.industryCost;
        nation.manpower += profile.manpowerCost;
    }
    core.emit({ type: "state" });
    return true;
}

/** Land every order that was queued on an earlier day. Called inside advanceDay. */
export function resolveUnitOrders(core: GameCore): void {
    const state = core.state;
    const ready = state.unitOrders
        .filter((order) => order.readyDay <= state.day)
        .sort((a, b) => a.id - b.id);
    if (ready.length === 0) return;

    for (const order of ready) {
        const index = state.unitOrders.indexOf(order);
        if (index >= 0) state.unitOrders.splice(index, 1);
        if (order.kind === "deploy") {
            const kind = order.unitKind;
            if (kind === undefined || !state.nations[order.nation]?.alive) continue;
            const army = spawnArmy(state, order.nation, [kind], DEPLOY_ORG, RESERVE_STATE);
            state.stats.recruited++;
            core.emit({ type: "deploy", armyId: army.id, nationId: order.nation, kind });
            continue;
        }

        const army = order.armyId === undefined ? undefined : state.armies.get(order.armyId);
        if (!army || army.nation !== order.nation || army.boundState !== undefined) continue;
        if (order.fromState !== undefined && army.stateId !== order.fromState) continue;
        const from = army.stateId;
        const target = order.toState;

        if (order.kind === "assign") {
            if (target !== RESERVE_STATE) {
                if (!state.states[target] || stateOwner(state, target) !== 0) continue;
                const free = battleWidth(state, state.states[target]) - armiesOfState(state, target).length;
                if (free <= 0) continue;
            }
            assignArmy(army, target);
            applyRelocationOrg(army);
            if (target !== RESERVE_STATE) registerTransferReinforcements(core, army.id, target);
            core.emit({ type: "assignment", armyId: army.id, fromState: from, toState: target });
            continue;
        }

        // Ordered reinforcements stay at home and join the battle only when a field slot opens.
        if (order.kind === "reinforce") {
            if (!state.states[target] || stateOwner(state, target) !== 0) continue;
            if (from === RESERVE_STATE || from === target || !statesReachable(state, from, target)) continue;
            const battle = state.battles.find((entry) => entry.stateId === target && entry.result === "ongoing");
            if (battle) {
                let side: "attacker" | "defender" | null = null;
                if (battle.defender === army.nation) side = "defender";
                else if (battle.attackers.includes(army.nation)) side = "attacker";
                if (side === null) continue;
                if (!registerBattleReinforcement(core, army.id, battle.id, side, from)) continue;
                applyRelocationOrg(army);
                core.emit({ type: "assignment", armyId: army.id, fromState: from, toState: target });
                continue;
            }

            // The battle ended first: fall back to an ordinary move if a real slot remains.
            const free = battleWidth(state, state.states[target]) - armiesOfState(state, target).length;
            const moved = army.regiments.slice(0, Math.max(0, free));
            if (moved.length === 0) continue;
            let arriving = army;
            if (moved.length === army.regiments.length) {
                assignArmy(army, target);
            } else {
                army.regiments = army.regiments.slice(moved.length);
                arriving = {
                    id: state.nextArmyId++,
                    nation: army.nation,
                    name: nextArmyName(state, army.nation),
                    stateId: target,
                    regiments: moved,
                    org: army.org,
                };
                state.armies.set(arriving.id, arriving);
            }
            applyRelocationOrg(arriving);
            core.emit({ type: "assignment", armyId: army.id, fromState: from, toState: target });
            continue;
        }

        // Transfer lands only in an adjacent own state; extras stay at home.
        if (!state.states[target] || stateOwner(state, target) !== 0) continue;
        if (from !== RESERVE_STATE && !statesReachable(state, from, target)) continue;
        const free = battleWidth(state, state.states[target]) - armiesOfState(state, target).length;
        const moved = army.regiments.slice(0, Math.max(0, free));
        if (moved.length === 0) continue;

        let arriving = army;
        if (moved.length === army.regiments.length) {
            assignArmy(army, target);
        } else {
            army.regiments = army.regiments.slice(moved.length);
            arriving = {
                id: state.nextArmyId++,
                nation: army.nation,
                name: nextArmyName(state, army.nation),
                stateId: target,
                regiments: moved,
                org: army.org,
            };
            state.armies.set(arriving.id, arriving);
        }
        applyRelocationOrg(arriving);
        registerTransferReinforcements(core, arriving.id, target);
        core.emit({ type: "assignment", armyId: army.id, fromState: from, toState: target });
    }
    core.emit({ type: "state" });
}

/** Compact unit counts for the assignment dialog. */
export function armyComposition(state: GameState, armyId: number): { kind: UnitKind; count: number }[] {
    const army = state.armies.get(armyId);
    if (!army) return [];
    const counts = new Map<UnitKind, number>();
    for (const regiment of army.regiments) {
        if (regiment.hp <= 0) continue;
        counts.set(regiment.kind, (counts.get(regiment.kind) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([kind, count]) => ({ kind, count }));
}
