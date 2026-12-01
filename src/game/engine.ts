import { GameCore } from "./core.ts";
import { assignLegion as assignLegionOf, cancelUnitOrder as cancelUnitOrderOf, disbandRegiment, recruitRegiment, transferLegion as transferLegionOf } from "./stateArmies.ts";
import type { TransferOutcome } from "./stateArmies.ts";
import { beginBattle } from "./stateBattle.ts";
import { cancelDiplomaticAction, claimState, cancelClaim, prepareDiplomaticAction, proposePeace, respondPeace, startWar } from "./diplomacy.ts";
import { enforceWarGoal } from "./settlement.ts";
import { respondDiplomaticRequest as respondDiplomaticRequestOf } from "./requestHandlers.ts";
import {
    breakDefensePact as breakDefensePactOf,
    proposeDefensePact as proposeDefensePactOf,
} from "./defensePact.ts";
import { cancelPolicySwitch, startPolicySwitch } from "./policy.ts";
import { proposeTrade as proposeTradeOf } from "./trade.ts";
import {
    cancelBuild,
    enqueueBuild,
    enqueueProvinceBuild,
    reorderConstruction,
    setFactoryProduction,
} from "./production.ts";
import { endTurn } from "./turn.ts";
import { RESERVE_STATE } from "./types/organization.ts";
import type { StateBuildingKind, ProvinceBuildingKind } from "./types/building.ts";
import type { DiplomaticActionKind } from "./types/diplomacy.ts";
import type { GameState } from "./types/state.ts";
import type { PolicyCategory } from "./types/policy.ts";
import type { TradeKind, TradeTransfer } from "./types/trade.ts";
import type { UnitKind } from "./types/unit.ts";
import { generateWorld } from "./generator/index.ts";
import type { RuntimeRandomState } from "./save/types.ts";

/** Public facade: every command delegates to its domain module. */
export class GameEngine extends GameCore {
    static create(seed: number, mapSize: GameState["settings"]["mapSize"], nationCount: number): GameEngine {
        return new GameEngine(generateWorld({ seed, mapSize, nationCount }));
    }

    static restore(state: GameState, rng: RuntimeRandomState): GameEngine {
        const engine = new GameEngine(state);
        engine.restoreRandom(rng);
        return engine;
    }

    // ---- state-level units (game/stateArmies.ts, game/stateBattle.ts) ----

    /** Recruit into the national reserve. */
    recruitUnit(kind: UnitKind): boolean {
        return recruitRegiment(this, 0, kind);
    }

    assignLegion(armyId: number, stateId: number): boolean {
        return assignLegionOf(this, armyId, stateId);
    }

    recallLegion(armyId: number): boolean {
        return assignLegionOf(this, armyId, RESERVE_STATE);
    }

    /** Drag-transfer queues a batch from the source state into free neighbouring slots. */
    transferLegion(armyId: number, stateId: number): TransferOutcome | null {
        return transferLegionOf(this, armyId, stateId);
    }

    disbandRegiment(armyId: number, kind: UnitKind): boolean {
        return disbandRegiment(this, armyId, kind);
    }

    /** Cancel a queued deploy / assign / transfer order before the day break. */
    cancelUnitOrder(orderId: number): boolean {
        return cancelUnitOrderOf(this, orderId);
    }

    /** Open or join a state-level assault from adjacent own states; reserve only reinforces. */
    attackState(stateId: number): number | null {
        return beginBattle(this, 0, stateId);
    }

    // ---- production (game/production.ts) ----

    queueBuild(stateId: number, kind: StateBuildingKind): boolean {
        return enqueueBuild(this, 0, stateId, kind);
    }

    queueProvinceBuild(site: number, kind: ProvinceBuildingKind): boolean {
        return enqueueProvinceBuild(this, 0, site, kind);
    }

    setFactoryProduction(prod: number): boolean {
        return setFactoryProduction(this, 0, prod);
    }

    reorderConstruction(orderId: number, beforeId: number | null): boolean {
        return reorderConstruction(this, orderId, beforeId);
    }

    cancelBuild(orderId: number): boolean {
        return cancelBuild(this, orderId);
    }

    // ---- governance & diplomacy (game/policy.ts, game/diplomacy.ts) ----

    startPolicySwitch(category: PolicyCategory, value: string): boolean {
        return startPolicySwitch(this, category, value);
    }

    cancelPolicySwitch(category: PolicyCategory): boolean {
        return cancelPolicySwitch(this, category);
    }

    claimState(stateId: number): boolean {
        return claimState(this, 0, stateId);
    }

    cancelClaim(stateId: number): boolean {
        return cancelClaim(this, 0, stateId);
    }

    prepareDiplomaticAction(kind: DiplomaticActionKind, target: number, stateId: number | null): boolean {
        return prepareDiplomaticAction(this, 0, kind, target, stateId);
    }

    cancelDiplomaticAction(id: number): boolean {
        return cancelDiplomaticAction(this, 0, id);
    }

    declareWar(targetId: number, actionId?: number): boolean {
        if (this.state.winner !== null) return false;
        return startWar(this, 0, targetId, actionId);
    }

    enforceWarGoal(targetId: number): boolean {
        return enforceWarGoal(this, 0, targetId);
    }

    proposePeace(targetId: number): boolean {
        return proposePeace(this, targetId);
    }

    respondPeace(fromId: number, accept: boolean): boolean {
        return respondPeace(this, fromId, accept);
    }

    // ---- defense pacts & requests (game/defensePact.ts, game/requestHandlers.ts) ----

    respondDiplomaticRequest(requestId: number, accept: boolean): boolean {
        return respondDiplomaticRequestOf(this, requestId, accept);
    }

    /** One action to propose a bilateral, defensive-only pact. */
    proposeDefensePact(targetId: number): boolean {
        return proposeDefensePactOf(this, 0, targetId);
    }

    breakDefensePact(targetId: number): boolean {
        return breakDefensePactOf(this, 0, targetId);
    }

    // ---- trade (game/trade.ts) ----

    /** Player offer: the target's willingness is resolved immediately and logged on refusal. */
    proposeTrade(
        targetId: number, kind: TradeKind, give: readonly TradeTransfer[], receive: readonly TradeTransfer[],
        days?: number,
    ): boolean {
        return proposeTradeOf(this, 0, targetId, { kind, give, receive }, days);
    }

    // ---- turn resolution (game/turn.ts) ----

    endTurn(): void {
        endTurn(this);
    }
}