/** Queued player logistics: deployment, assignment and relocation all land next day. */
import type { UnitKind } from "./unit.ts";

export type UnitOrderKind = "deploy" | "assign" | "transfer" | "reinforce";

export interface UnitOrder {
    readonly id: number;
    readonly nation: number;
    readonly kind: UnitOrderKind;
    readonly issuedDay: number;
    readonly readyDay: number;
    /** Assign, transfer and reinforce act on an existing unit. */
    readonly armyId?: number;
    /** Deployment creates one new unit of this kind. */
    readonly unitKind?: UnitKind;
    /** RESERVE_STATE is allowed; every state move stays inside friendly territory. */
    readonly fromState?: number;
    /** Deployment always targets RESERVE_STATE. */
    readonly toState: number;
}

/** Minimal shape so the helper can be used without importing the full aggregate. */
export interface UnitOrderHolder {
    readonly unitOrders: readonly UnitOrder[];
}

/** Units with a pending order are locked in place until the order resolves. */
export function pendingArmyIds(state: UnitOrderHolder): Set<number> {
    const ids = new Set<number>();
    for (const order of state.unitOrders) {
        if (order.armyId !== undefined) ids.add(order.armyId);
    }
    return ids;
}

/** Find the one pending order attached to a unit, if any. */
export function pendingOrderOfArmy(state: UnitOrderHolder, armyId: number): UnitOrder | undefined {
    return state.unitOrders.find((order) => order.armyId === armyId);
}
