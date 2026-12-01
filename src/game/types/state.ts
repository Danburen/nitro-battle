/** The single mutable game state aggregate. Composed from the feature type modules. */
import type { BiomeMap } from "../terrain/biome.ts";
import type { VoronoiGraph } from "../terrain/voronoi/index.ts";
import type { GameSettings } from "../../types/settings.ts";
import type { ConstructionOrder } from "./building.ts";
import type {
    DefensePact, DiplomaticAction, DiplomaticRequest, DiplomaticRequestKind, StateClaim, War,
} from "./diplomacy.ts";
import type { SupplyMap } from "./economy.ts";
import type { Nation, Province, StateRegion } from "./entities.ts";
import type { GameStats, LogEntry } from "./log.ts";
import type { Army } from "./organization.ts";
import type { StateBattle } from "./battle.ts";
import type { TradeAgreement } from "./trade.ts";
import type { UnitOrder } from "./unitOrders.ts";

export interface GameState {
    readonly settings: GameSettings;
    readonly graph: VoronoiGraph;
    readonly terrain: BiomeMap;
    readonly provinces: Province[];
    readonly states: StateRegion[];
    readonly nations: Nation[];
    readonly armies: Map<number, Army>;
    /** Active state-level battles; resolved once per day. */
    readonly battles: StateBattle[];
    readonly construction: ConstructionOrder[];
    /** Queued deploy / assign / transfer orders, resolved at the next day break. */
    readonly unitOrders: UnitOrder[];
    supply: SupplyMap | null;
    supplyDirty: boolean;
    day: number;
    seasonIndex: number;
    selected: number | null;
    /** Symmetric war matrix; every pair starts at peace. */
    readonly war: boolean[][];
    readonly warSince: number[][];
    readonly peaceOffers: number[];
    readonly truce: number[][];
    readonly peaceCooldown: number[];
    readonly claims: StateClaim[];
    readonly diplomaticActions: DiplomaticAction[];
    readonly wars: War[];
    readonly defensePacts: DefensePact[];
    readonly diplomaticRequests: DiplomaticRequest[];
    /** Signed recurring trade treaties; fixed-only deals settle at signing and never appear here. */
    readonly tradeAgreements: TradeAgreement[];
    nextTradeId: number;
    /** Symmetric rejection cooldown matrix for defense pacts; -1 when free. */
    readonly defensePactCooldown: number[][];
    /** Per request kind, symmetric player-to-nation rejection cooldowns; -1 when free. */
    readonly requestCooldown: Record<DiplomaticRequestKind, number[][]>;
    nextDiplomaticActionId: number;
    nextDefensePactId: number;
    nextRequestId: number;
    readonly log: LogEntry[];
    /** null while playing; nation id of winner, or -1 when the player lost. */
    winner: number | null;
    nextArmyId: number;
    nextBattleId: number;
    nextRegimentId: number;
    nextConstructionId: number;
    nextUnitOrderId: number;
    readonly stats: GameStats;
}
