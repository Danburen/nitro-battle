/** State-level battle lifecycle: entry rolls, org collapse, retreat and capture. */

import { t } from "../i18n/index.ts";
import { armiesOfState, reserveArmies } from "./armies.ts";
import { applyDamage, armyHp, armyPower, battleWidth, garrisonArmiesOf, garrisonHp, refreshGarrisonCapacity, reinforcementChance, reinforcementEta, terrainModifiers, unitStatKind } from "./battle.ts";
import type { GameCore } from "./core.ts";
import { transferState } from "./conquest.ts";
import { isLandingRoute, reachableOwnStates, isHostileState, stateOwner } from "./rules.ts";
import { seaLaneBetween } from "./naval/index.ts";
import { BATTLE_BASE_WIDTH, COMBAT_HP_FACTOR, COMBAT_ORG_FACTOR, GARRISON_ATTRITION_FACTOR, ORG_ROUT_THRESHOLD, SEA_LANDING_ETA_BONUS } from "./types/battle.ts";
import { DEPLOY_ORG, RESERVE_STATE } from "./types/organization.ts";
import { pendingArmyIds } from "./types/unitOrders.ts";
import type { Army } from "./types/organization.ts";
import type { BattleResult, BattleSide, BattleSlot, ReinforcementEntry, StateBattle } from "./types/battle.ts";
import type { BattleReport } from "./types/log.ts";
import type { GameState } from "./types/state.ts";

/** Own states still free to join an assault; one state may attack only one target. */
export function availableOrigins(state: GameState, nationId: number, targetState: number): number[] {
    const committed = new Set<number>();
    for (const battle of state.battles) {
        for (const origin of battle.originStates) committed.add(origin);
    }
    return reachableOwnStates(state, nationId, targetState).filter((id) => !committed.has(id));
}

/** Several nations may assault one state, each from its own still-free states. */
export function canAttackState(state: GameState, nationId: number, targetState: number): boolean {
    if (state.winner !== null || !isHostileState(state, nationId, targetState)) return false;
    return availableOrigins(state, nationId, targetState).length > 0;
}

/** Every army currently in a battle, including those still marching to it. */
export function committedArmies(state: GameState): Set<number> {
    const ids = new Set<number>();
    for (const battle of state.battles) {
        for (const slot of battle.engaged) ids.add(slot.armyId);
        for (const entry of battle.reinforcements) ids.add(entry.armyId);
    }
    return ids;
}

/** Shared guard so queued reinforcements cannot double-book a unit. */
export function isArmyCommitted(state: GameState, armyId: number): boolean {
    return committedArmies(state).has(armyId);
}

/** A field army still able to take part in a fresh assault. */
export function armyCanJoinAssault(state: GameState, armyId: number): boolean {
    const army = state.armies.get(armyId);
    if (!army || army.boundState !== undefined || army.stateId === RESERVE_STATE) return false;
    // A unit with a queued deployment/assignment/relocation stays out of new fights.
    if (pendingArmyIds(state).has(armyId)) return false;
    if (committedArmies(state).has(armyId)) return false;
    return army.regiments.some((regiment) => regiment.hp > 0);
}

/** The army's own state must still be a free adjacent origin for this target. */
export function canAttackWithArmy(state: GameState, armyId: number, targetState: number): boolean {
    const army = state.armies.get(armyId);
    if (!army || !armyCanJoinAssault(state, armyId)) return false;
    return availableOrigins(state, army.nation, targetState).includes(army.stateId);
}

/** Width contributed by each side; sea-borne origins share one narrow beachhead. */
function widthParts(state: GameState, targetState: number, origins: readonly number[]): { attack: number; defense: number } {
    const target = state.states[targetState];
    const defense = target ? battleWidth(state, target) : 0;
    let attack = 0;
    let beachhead = 0;
    for (const id of origins) {
        const region = id === RESERVE_STATE ? null : state.states[id];
        const width = region ? battleWidth(state, region) : BATTLE_BASE_WIDTH;
        if (id !== RESERVE_STATE && isLandingRoute(state, id, targetState)) beachhead += width;
        else attack += width;
    }
    return { attack: attack + Math.min(beachhead, BATTLE_BASE_WIDTH), defense };
}

/** Width ceiling from every attacking state; never below the defender's own width. */
function combinedWidth(state: GameState, targetState: number, origins: readonly number[]): number {
    const { attack, defense } = widthParts(state, targetState, origins);
    return Math.max(defense, attack);
}

/** Current width sources for the battlefield tooltip. */
export function battleWidthBreakdown(state: GameState, battle: StateBattle): { attack: number; defense: number; total: number } {
    return { ...widthParts(state, battle.stateId, battle.originStates), total: battle.width };
}

function makeSlot(army: Army, side: "attacker" | "defender"): BattleSlot {
    return { armyId: army.id, side, originState: army.stateId };
}

const BATTLE_LOG_CAP = 12;

function nationName(state: GameState, nationId: number): string {
    return state.nations[nationId]?.name ?? "";
}

/** Append one battlefield log line; the panel only ever shows the latest turns. */
function battleLog(battle: StateBattle, line: string): void {
    battle.logs.push(line);
    if (battle.logs.length > BATTLE_LOG_CAP) battle.logs.shift();
}

function attackerArmies(
    state: GameState, nationId: number, origins: readonly number[], busy: ReadonlySet<number>,
): Army[] {
    const sites = new Set<number>([...origins, RESERVE_STATE]);
    return [...state.armies.values()].filter((army) =>
        army.nation === nationId && army.boundState === undefined && sites.has(army.stateId)
        && !busy.has(army.id) && army.regiments.some((regiment) => regiment.hp > 0));
}

/** Opens or joins a battle in its deployment phase; each side fills its own width. */
export function beginBattle(core: GameCore, nationId: number, targetState: number): number | null {
    const state = core.state;
    if (!canAttackState(state, nationId, targetState)) return null;
    const origins = availableOrigins(state, nationId, targetState);
    const busy = committedArmies(state);
    const region = state.states[targetState];
    const defender = stateOwner(state, targetState);
    const existing = state.battles.find((battle) => battle.stateId === targetState);

    if (existing) {
        // Joint assault: this nation adds its free states, their armies and width.
        const newcomers = attackerArmies(state, nationId, origins, busy);
        if (!existing.attackers.includes(nationId)) existing.attackers.push(nationId);
        existing.originStates.push(...origins);
        existing.width = combinedWidth(state, targetState, existing.originStates);
        for (const army of newcomers) {
            existing.reinforcements.push(makeReinforcement(state, army, "attacker", targetState));
        }
        const join = t("game.stateBattle.logJoin", { attacker: core.nationChip(nationId), state: region.name });
        battleLog(existing, join);
        core.log(join, "combat", nationId);
        core.emit({ type: "battle-start", battleId: existing.id, stateId: targetState, attacker: nationId, defender: existing.defender });
        core.emit({ type: "state" });
        return existing.id;
    }

    const width = combinedWidth(state, targetState, origins);
    const terrain = terrainModifiers(state, region);
    const garrison = garrisonHp(state, targetState);
    refreshGarrisonCapacity(state, region);
    const battle: StateBattle = {
        id: state.nextBattleId++,
        stateId: targetState,
        attacker: nationId,
        attackers: [nationId],
        originStates: origins,
        defender,
        turn: 1,
        width,
        phase: "mobilizing",
        terrainAttack: terrain.attack,
        terrainDefense: terrain.defense,
        engaged: [],
        reinforcements: [],
        garrison,
        garrisonBefore: garrison,
        result: "ongoing",
        logs: [],
    };
    const landing = origins.some((origin) => origin >= 0 && isLandingRoute(state, origin, targetState));
    battleLog(battle, landing
        ? t("game.stateBattle.logLanding", { attacker: nationName(state, nationId), defender: nationName(state, defender) })
        : t("game.stateBattle.logStart", { attacker: nationName(state, nationId), defender: nationName(state, defender) }));

    // Home defenders enter up to the width; everyone else rolls to join later.
    const home = armiesOfState(state, targetState)
        .filter((army) => army.nation === defender && !busy.has(army.id)
            && army.regiments.some((regiment) => regiment.hp > 0));
    for (const army of home.slice(0, width)) battle.engaged.push(makeSlot(army, "defender"));
    for (const army of home.slice(width)) battle.reinforcements.push(makeReinforcement(state, army, "defender", targetState));

    for (const army of reserveArmies(state, defender)) {
        if (!busy.has(army.id) && army.regiments.some((regiment) => regiment.hp > 0)) {
            battle.reinforcements.push(makeReinforcement(state, army, "defender", targetState));
        }
    }
    for (const army of garrisonArmiesOf(state, targetState)) {
        if (!busy.has(army.id) && armyHp(army) > 0) {
            battle.reinforcements.push(makeReinforcement(state, army, "defender", targetState));
        }
    }
    for (const army of attackerArmies(state, nationId, origins, busy)) {
        battle.reinforcements.push(makeReinforcement(state, army, "attacker", targetState));
    }

    state.battles.push(battle);
    state.stats.battles++;
    core.log(t(landing ? "game.stateBattle.startLanding" : "game.stateBattle.start", {
        attacker: core.nationChip(nationId), defender: core.nationChip(defender), state: region.name,
    }), "combat", nationId);
    core.emit({ type: "battle-start", battleId: battle.id, stateId: targetState, attacker: nationId, defender });
    core.emit({ type: "state" });
    return battle.id;
}

function makeReinforcement(
    state: GameState, army: Army, side: "attacker" | "defender", targetState: number,
    originState = army.stateId,
): ReinforcementEntry {
    const origin = originState;
    const originCenter = origin === RESERVE_STATE ? 0 : state.states[origin].center;
    const landCost = origin === RESERVE_STATE
        ? 2
        : shortestStateCost(state, originCenter, state.states[targetState].center);
    const lane = origin === RESERVE_STATE ? null : seaLaneBetween(state, origin, targetState);
    const seaCost = lane ? lane.distance + SEA_LANDING_ETA_BONUS : Infinity;
    const distanceCost = origin === RESERVE_STATE
        ? 2
        : Number.isFinite(seaCost)
            ? Math.min(landCost, seaCost)
            : Number.isFinite(landCost) ? Math.max(1, landCost) : 4;
    const statKind = unitStatKind(army);
    return {
        armyId: army.id,
        side,
        originState: origin,
        eta: reinforcementEta(army, distanceCost, statKind),
        chance: reinforcementChance(army, statKind),
    };
}

/**
 * A unit relocated into a state already in a battle joins that battle as an
 * unarrived reinforcement. The defended state reinforces the defence, an
 * attacking origin reinforces the assault. Units already committed elsewhere
 * are skipped so one army still fights in at most one battle.
 */
export function registerTransferReinforcements(core: GameCore, armyId: number, targetStateId: number): void {
    const state = core.state;
    const army = state.armies.get(armyId);
    if (!army || army.boundState !== undefined || army.regiments.every((regiment) => regiment.hp <= 0)) return;
    if (committedArmies(state).has(armyId)) return;
    for (const battle of state.battles) {
        if (battle.result !== "ongoing") continue;
        let side: BattleSide;
        if (battle.stateId === targetStateId) side = "defender";
        else if (battle.originStates.includes(targetStateId)) side = "attacker";
        else continue;
        battle.reinforcements.push(makeReinforcement(state, army, side, battle.stateId));
    }
}

/**
 * Queue an ordered reinforcement for one battle. The army stays in its home
 * state until a free field slot lets it join, and the march takes at least one
 * extra turn even after the order lands.
 */
export function registerBattleReinforcement(
    core: GameCore, armyId: number, battleId: number, side: BattleSide, originState: number,
): boolean {
    const state = core.state;
    const battle = state.battles.find((entry) => entry.id === battleId && entry.result === "ongoing");
    const army = state.armies.get(armyId);
    if (!battle || !army || army.boundState !== undefined) return false;
    if (army.regiments.every((regiment) => regiment.hp <= 0)) return false;
    if (isArmyCommitted(state, armyId)) return false;
    const entry = makeReinforcement(state, army, side, battle.stateId, originState);
    entry.eta = Math.max(1, entry.eta);
    battle.reinforcements.push(entry);
    return true;
}

/** Land travel cost between two state centres; Infinity when no land route exists. */
function shortestStateCost(state: GameState, from: number, to: number): number {
    const costs = new Map<number, number>([[from, 0]]);
    const queue = [from];
    while (queue.length > 0) {
        const current = queue.shift()!;
        const cost = costs.get(current) ?? 0;
        if (current === to) return cost;
        for (const edge of state.graph.adjacency[current]) {
            if (!state.terrain.passable[edge.site]) continue;
            const next = edge.site;
            const nextCost = cost + state.terrain.terrainCost[next];
            if (nextCost >= (costs.get(next) ?? Infinity)) continue;
            costs.set(next, nextCost);
            queue.push(next);
        }
    }
    return Infinity;
}

/** Broken units and morale-broken sides leave the field and rejoin the queue later. */
function retreatCollapsed(state: GameState, battle: StateBattle): void {
    const keep: BattleSlot[] = [];
    const routed = new Set<number>();
    for (const side of ["attacker", "defender"] as const) {
        const field = battle.engaged
            .filter((slot) => slot.side === side)
            .map((slot) => state.armies.get(slot.armyId))
            .filter((army): army is Army => !!army && army.boundState === undefined);
        if (field.length === 0) continue;
        const average = field.reduce((sum, army) => sum + army.org, 0) / field.length;
        if (average > ORG_ROUT_THRESHOLD) continue;
        for (const army of field) routed.add(army.id);
    }
    for (const slot of battle.engaged) {
        const army = state.armies.get(slot.armyId);
        if (!army) continue;
        if (army.boundState !== undefined) {
            // A garrison never retreats; a destroyed one simply frees its slot.
            if (armyHp(army) > 0) keep.push(slot);
            continue;
        }
        if (army.org > 0 && !routed.has(army.id)) {
            keep.push(slot);
            continue;
        }
        battleLog(battle, t("game.stateBattle.logRetreat", { army: army.name }));
        retreatArmy(state, army, battle);
        if (armyHp(army) > 0) {
            const entry = makeReinforcement(state, army, slot.side, battle.stateId);
            entry.eta = Math.max(1, entry.eta);
            battle.reinforcements.push(entry);
        }
    }
    battle.engaged = keep;
}

/** Prefer the same friendly state, then an adjacent one, otherwise the national reserve. */
function retreatArmy(state: GameState, army: Army, battle: StateBattle): void {
    if (army.boundState !== undefined) return;
    const candidates = reachableOwnStates(state, army.nation, battle.stateId);
    if (stateOwner(state, battle.stateId) === army.nation) candidates.unshift(battle.stateId);
    if (candidates.length > 0) {
        candidates.sort((a, b) => armiesOfState(state, a).length - armiesOfState(state, b).length || a - b);
        army.stateId = candidates[0];
    } else {
        army.stateId = RESERVE_STATE;
    }
    army.org = Math.max(DEPLOY_ORG, army.org + 10);
}

/** Roll every eligible reinforcement into its own side's free width slots. */
function rollReinforcements(core: GameCore, battle: StateBattle): number {
    const state = core.state;
    let entered = 0;
    const pending: ReinforcementEntry[] = [];
    const used: Record<BattleSide, number> = { attacker: 0, defender: 0 };
    for (const slot of battle.engaged) used[slot.side]++;
    for (const entry of battle.reinforcements) {
        const army = state.armies.get(entry.armyId);
        if (!army || army.regiments.every((regiment) => regiment.hp <= 0)) continue;
        if (army.org <= 0) {
            pending.push(entry);
            continue;
        }
        if (entry.eta > 0) {
            entry.eta--;
            pending.push(entry);
            continue;
        }
        if (used[entry.side] >= battle.width || core.rand.nextFloat() >= entry.chance) {
            pending.push(entry);
            continue;
        }
        used[entry.side]++;
        battle.engaged.push(makeSlot(army, entry.side));
        battleLog(battle, t("game.stateBattle.logEnter", { army: army.name }));
        entered++;
    }
    battle.reinforcements = pending;
    return entered;
}

function engagedArmies(state: GameState, battle: StateBattle, side: "attacker" | "defender"): Army[] {
    return battle.engaged
        .filter((slot) => slot.side === side)
        .map((slot) => state.armies.get(slot.armyId))
        .filter((army): army is Army => !!army && army.regiments.some((regiment) => regiment.hp > 0));
}

function removeEmpty(state: GameState, battle: StateBattle, core: GameCore): void {
    const keep: BattleSlot[] = [];
    for (const slot of battle.engaged) {
        const army = state.armies.get(slot.armyId);
        if (!army) continue;
        if (army.boundState !== undefined) {
            // Garrison regiments stay bound to the state for daily recovery.
            if (armyHp(army) > 0) keep.push(slot);
            continue;
        }
        if (army.regiments.every((regiment) => regiment.hp <= 0)) {
            core.removeArmy(army, true);
            continue;
        }
        keep.push(slot);
    }
    battle.engaged = keep;
}

/** Direct pressure on the garrison so a defended state can actually be stormed. */
function erodeGarrison(state: GameState, battle: StateBattle, pool: number): number {
    const region = state.states[battle.stateId];
    if (!region || pool <= 0) return 0;
    const regiments = garrisonArmiesOf(state, battle.stateId).flatMap((army) => army.regiments);
    if (regiments.length === 0) return 0;
    const lost = applyDamage(regiments, pool);
    if (lost > 0) refreshGarrisonCapacity(state, region);
    return lost;
}

/** Split one damage pool across units without losing fractions to per-unit rounding. */
function damageArmies(armies: Army[], pool: number, attack: boolean): number[] {
    const total = armies.reduce((sum, army) => sum + armyPower(army, attack), 0);
    const losses = armies.map(() => 0);
    let carry = 0;
    for (let index = 0; index < armies.length; index++) {
        const army = armies[index];
        const weight = total > 0 ? armyPower(army, attack) : 1;
        const exact = total > 0 ? (pool * weight) / total : pool / armies.length;
        carry += exact;
        const amount = Math.floor(carry);
        carry -= amount;
        const lost = applyDamage(army.regiments, amount);
        carry += amount - lost;
        losses[index] = lost;
    }
    return losses;
}

/** Split a morale pool into whole-point shocks so collapse is never lost to fractions. */
function shockOrg(armies: Army[], pool: number, attack: boolean): number[] {
    const total = armies.reduce((sum, army) => sum + armyPower(army, attack), 0);
    const losses = armies.map(() => 0);
    let carry = 0;
    for (let index = 0; index < armies.length; index++) {
        const army = armies[index];
        const weight = total > 0 ? armyPower(army, attack) : 1;
        const exact = total > 0 ? (pool * weight) / total : pool / armies.length;
        carry += exact;
        const amount = Math.floor(carry);
        carry -= amount;
        const before = army.org;
        army.org = Math.max(0, before - amount);
        losses[index] = before - army.org;
    }
    return losses;
}

/** Empty report used when a battle ends before the first exchange. */
function idleBattleReport(battle: StateBattle): BattleReport {
    return {
        attacker: battle.attacker, defender: battle.defender,
        attackLoss: 0, defenseLoss: 0, attackRegimentsLost: 0, defenseRegimentsLost: 0,
        attackerOrg: 0, defenderOrg: 0, breach: battle.garrison <= 0, outcome: "ongoing",
    };
}

/** A side with nothing on the field loses at once; there is no turn limit. */
function settleEmptySide(core: GameCore, battle: StateBattle, report: BattleReport): boolean {
    const state = core.state;
    const attackers = engagedArmies(state, battle, "attacker");
    const defenders = engagedArmies(state, battle, "defender");
    const noDefenders = battle.garrison <= 0 && defenders.length === 0;
    if (noDefenders && attackers.length > 0) {
        battle.result = "attacker";
        finishBattle(core, battle, "attacker", { ...report, outcome: "captured", breach: true });
    } else if (attackers.length === 0) {
        battle.result = "defender";
        finishBattle(core, battle, "defender", { ...report, outcome: "repelled" });
    } else {
        return false;
    }
    const index = state.battles.indexOf(battle);
    if (index >= 0) state.battles.splice(index, 1);
    return true;
}

function finishBattle(core: GameCore, battle: StateBattle, result: BattleResult, report: BattleReport): void {
    const state = core.state;
    const captured = result === "attacker";
    // The garrison unit stays bound to the state; only its HP cache is shared.
    const region = state.states[battle.stateId];
    if (region) refreshGarrisonCapacity(state, region);
    battle.garrison = garrisonHp(state, battle.stateId);
    for (const entry of battle.reinforcements) {
        const army = state.armies.get(entry.armyId);
        if (army) army.stateId = entry.originState;
    }
    if (!captured) {
        // A repelled assault falls back to its origin, so no attacker is left
        // stranded inside a state it failed to take.
        for (const slot of battle.engaged) {
            if (slot.side !== "attacker") continue;
            const army = state.armies.get(slot.armyId);
            if (!army) continue;
            const originOwned = slot.originState === RESERVE_STATE || stateOwner(state, slot.originState) === army.nation;
            army.stateId = originOwned
                ? slot.originState
                : reachableOwnStates(state, army.nation, battle.stateId)[0] ?? RESERVE_STATE;
        }
    }
    if (captured) {
        transferState(core, battle.stateId, battle.attacker, battle.defender, report);
    }
    const message = t(captured ? "game.stateBattle.captured" : "game.stateBattle.repelled", {
        attacker: core.nationChip(battle.attacker), defender: core.nationChip(battle.defender),
        state: state.states[battle.stateId].name,
    });
    battleLog(battle, message);
    core.log(message, captured ? "capture" : "combat", captured ? battle.attacker : battle.defender, captured);
    core.emit({ type: "battle-end", battleId: battle.id, stateId: battle.stateId, winner: captured ? battle.attacker : battle.defender, captured });
    core.emit({ type: "combat", stateId: battle.stateId, attackerNation: battle.attacker, defenderNation: battle.defender,
        outcome: captured ? "captured" : "repelled", attackerLoss: report.attackLoss, defenderLoss: report.defenseLoss,
        attackerRegimentsLost: report.attackRegimentsLost, defenderRegimentsLost: report.defenseRegimentsLost,
        garrisonBefore: battle.garrisonBefore, garrisonAfter: battle.garrison,
        attackerOrg: report.attackerOrg, defenderOrg: report.defenderOrg });
}

/** Resolve one game day for every active battle. New battles deploy before they fight. */
export function advanceBattles(core: GameCore): void {
    const state = core.state;
    for (const battle of [...state.battles]) {
        if (battle.result !== "ongoing") continue;

        // Opening day: both sides fill their own width, but no damage is dealt yet.
        if (battle.phase === "mobilizing") {
            rollReinforcements(core, battle);
            battleLog(battle, t("game.stateBattle.logDeploy", { turn: battle.turn }));
            battle.phase = "engaged";
            settleEmptySide(core, battle, idleBattleReport(battle));
            continue;
        }

        battle.turn++;
        retreatCollapsed(state, battle);
        rollReinforcements(core, battle);

        const attackers = engagedArmies(state, battle, "attacker");
        const defenders = engagedArmies(state, battle, "defender");
        const attackPower = attackers.reduce((sum, army) => sum + armyPower(army, true), 0) * battle.terrainAttack;
        const defensePower = defenders.reduce((sum, army) => sum + armyPower(army, false), 0) * battle.terrainDefense;
        const garrisonBefore = garrisonHp(state, battle.stateId);
        let attackLoss = 0;
        let attackRegimentsLost = 0;
        let defenderLoss = 0;
        let defenderRegimentsLost = 0;

        if (attackPower > 0 || defensePower > 0) {
            // Morale absorbs most of the pressure; equipment and manpower only trickle down.
            shockOrg(defenders, attackPower * COMBAT_ORG_FACTOR, false);
            shockOrg(attackers, defensePower * COMBAT_ORG_FACTOR, true);
            const fieldDefenders = defenders.filter((army) => army.boundState === undefined);
            const defenderLosses = damageArmies(fieldDefenders, attackPower * COMBAT_HP_FACTOR, false);
            for (let index = 0; index < fieldDefenders.length; index++) {
                const army = fieldDefenders[index];
                const before = army.regiments.filter((regiment) => regiment.hp > 0).length;
                defenderLoss += defenderLosses[index];
                army.regiments = army.regiments.filter((regiment) => regiment.hp > 0);
                const after = army.regiments.filter((regiment) => regiment.hp > 0).length;
                defenderRegimentsLost += Math.max(0, before - after);
            }
            // Garrison HP is eroded directly; its units still hold width and roll to enter.
            defenderLoss += erodeGarrison(state, battle, attackPower * GARRISON_ATTRITION_FACTOR);

            const attackerLosses = damageArmies(attackers, defensePower * COMBAT_HP_FACTOR, true);
            for (let index = 0; index < attackers.length; index++) {
                const army = attackers[index];
                const before = army.regiments.length;
                attackLoss += attackerLosses[index];
                army.regiments = army.regiments.filter((regiment) => regiment.hp > 0);
                attackRegimentsLost += before - army.regiments.length;
            }
        }
        battle.garrison = garrisonHp(state, battle.stateId);
        removeEmpty(state, battle, core);

        // Re-read the field after damage: destroyed units no longer hold a slot.
        const remainingAttackers = engagedArmies(state, battle, "attacker");
        const remainingDefenders = engagedArmies(state, battle, "defender");
        const attackerOrg = Math.round(remainingAttackers.reduce((sum, army) => sum + army.org, 0) / Math.max(1, remainingAttackers.length));
        const defenderOrg = Math.round(remainingDefenders.reduce((sum, army) => sum + army.org, 0) / Math.max(1, remainingDefenders.length));
        const report: BattleReport = {
            attacker: battle.attacker, defender: battle.defender, attackLoss, defenseLoss: defenderLoss,
            attackRegimentsLost, defenseRegimentsLost: defenderRegimentsLost, attackerOrg, defenderOrg,
            breach: battle.garrison <= 0, outcome: "ongoing",
        };
        battleLog(battle, t("game.stateBattle.logTurn", {
            turn: battle.turn,
            attack: Math.round(attackLoss),
            defense: Math.round(defenderLoss),
            garrison: Math.round(battle.garrison),
        }));

        // No turn cap: the battle ends as soon as either side is empty.
        if (settleEmptySide(core, battle, report)) continue;
        core.emit({ type: "combat", stateId: battle.stateId, attackerNation: battle.attacker, defenderNation: battle.defender,
            outcome: "ongoing", attackerLoss: attackLoss, defenderLoss: defenderLoss,
            attackerRegimentsLost: attackRegimentsLost, defenderRegimentsLost, garrisonBefore, garrisonAfter: battle.garrison,
            attackerOrg, defenderOrg });
    }
}

