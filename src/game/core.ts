import { t } from "../i18n/index.ts";
import { chipToken } from "../common/text/spec.ts";
import { createRandomSource } from "../common/random/createRandomSource.ts";
import type { RandomSource } from "../common/random/types.ts";
import type { RuntimeRandomState } from "./save/types.ts";
import { nationDisplayColor } from "./access.ts";
import { StandardAI } from "./ai/index.ts";
import type { AIController } from "./ai/index.ts";
import { NEUTRAL } from "./types/world.ts";
import type { Army } from "./types/organization.ts";
import type { EngineEvent } from "./types/events.ts";
import type { GameState } from "./types/state.ts";
import type { LogEvent, LogTone } from "./types/log.ts";

type Listener = (event: EngineEvent) => void;

const LOG_CAP = 240;

/** Shared state access and low-level army bookkeeping used by every domain module. */
export class GameCore {
    readonly state: GameState;
    readonly controllers: AIController[];
    readonly rand: RandomSource;
    private readonly listeners = new Set<Listener>();

    constructor(state: GameState) {
        this.state = state;
        const mode = state.settings.randomMode;
        this.rand = createRandomSource(mode, state.settings.seed, 0x51ab3c);
        this.controllers = state.nations
            .filter((nation) => !nation.isPlayer)
            .map((nation) => new StandardAI(
                nation.id,
                createRandomSource(mode, state.settings.seed, Math.imul(nation.id, 0x9e3779b1)),
            ));
    }

    /** Capture every gameplay random cursor; pure visual randomness stays outside. */
    snapshotRandom(): RuntimeRandomState {
        return {
            core: this.rand.snapshot(),
            ai: this.controllers.map((controller) => ({
                nationId: controller.nationId,
                state: controller.snapshotRandom(),
            })),
        };
    }

    /** Restore cursors on the freshly created streams after loading a save. */
    restoreRandom(data: RuntimeRandomState): void {
        this.rand.restore(data.core);
        const byNation = new Map(data.ai.map((entry) => [entry.nationId, entry.state]));
        for (const controller of this.controllers) {
            const saved = byNation.get(controller.nationId);
            if (!saved) throw new Error(`存档缺少国家 ${controller.nationId} 的随机状态`);
            controller.restoreRandom(saved);
        }
    }

    subscribe(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    emit(event: EngineEvent): void {
        for (const listener of this.listeners) listener(event);
    }

    log(text: string, tone: LogTone, nationId: number, major = false, event?: LogEvent): void {
        this.state.log.push({ day: this.state.day, text, tone, nationId, major, event });
        if (this.state.log.length > LOG_CAP) this.state.log.shift();
    }

    nationName(id: number): string {
        return id === NEUTRAL ? t("game.core.neutralGarrison") : this.state.nations[id].name;
    }

    /** Colored nation chip for log lines; falls back to plain text for invalid colors. */
    nationChip(id: number): string {
        if (id === NEUTRAL) return t("game.core.neutralGarrison");
        const nation = this.state.nations[id];
        return chipToken(nationDisplayColor(this.state, id), nation.name);
    }

    // ---- selection ----

    select(site: number | null): void {
        this.state.selected = site;
        this.emit({ type: "state" });
    }

    // ---- army bookkeeping ----

    /** Station a unit in a state; RESERVE_STATE keeps it out of every state. */
    stationArmy(army: Army, stateId: number): void {
        army.stateId = stateId;
    }

    removeArmy(army: Army, countLoss: boolean): void {
        const state = this.state;
        state.armies.delete(army.id);
        if (countLoss && army.nation === 0) state.stats.losses += army.regiments.length;
        if (countLoss) this.emit({ type: "army-lost", armyId: army.id, stateId: army.stateId, nationId: army.nation });
    }
}