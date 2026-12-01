/** State-level unit storage: a unit belongs to a state or to the national reserve. */

import { t } from "../i18n/index.ts";
import { MAX_HP, UNIT_PROFILES } from "./types/unit.ts";
import { RESERVE_STATE } from "./types/organization.ts";
import type { Army } from "./types/organization.ts";
import type { GameState } from "./types/state.ts";
import type { UnitKind } from "./types/unit.ts";

const ARMY_NAME_KEYS = [
    "game.armies.name.1", "game.armies.name.2", "game.armies.name.3", "game.armies.name.4", "game.armies.name.5",
    "game.armies.name.6", "game.armies.name.7", "game.armies.name.8", "game.armies.name.9", "game.armies.name.10",
] as const;

export function nextArmyName(state: GameState, nation: number): string {
    const used = new Set<string>();
    for (const army of state.armies.values()) {
        if (army.nation === nation) used.add(army.name);
    }
    for (const key of ARMY_NAME_KEYS) {
        const name = t(key);
        if (!used.has(name)) return name;
    }
    return t("game.armies.name.fallback", { id: state.nextArmyId });
}

/** Newly recruited units always start in the national reserve. */
export function spawnArmy(state: GameState, nation: number, kinds: UnitKind[], org: number, stateId = RESERVE_STATE): Army {
    const id = state.nextArmyId++;
    const name = kinds.length === 1
        ? t("game.armies.name.unit", { id, kind: UNIT_PROFILES[kinds[0]].name })
        : nextArmyName(state, nation);
    const army: Army = {
        id,
        nation,
        name,
        stateId,
        regiments: kinds.map((kind) => ({ id: state.nextRegimentId++, kind, hp: MAX_HP })),
        org,
    };
    state.armies.set(army.id, army);
    return army;
}

/** Deployable units only; a state's garrison is exposed through garrison helpers. */
export function armiesOfState(state: GameState, stateId: number): Army[] {
    return [...state.armies.values()].filter((army) => army.stateId === stateId && army.boundState === undefined);
}

export function reserveArmies(state: GameState, nation: number): Army[] {
    return [...state.armies.values()].filter((army) =>
        army.nation === nation && army.stateId === RESERVE_STATE && army.boundState === undefined);
}

/** Move a unit between states or into reserve; callers validate ownership. */
export function assignArmy(army: Army, stateId: number): void {
    army.stateId = stateId;
}
