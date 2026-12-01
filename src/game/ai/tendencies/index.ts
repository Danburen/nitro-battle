import { LCGRandom } from "../../../common/random/LCGRandom.ts";
import type { AITendencyId, AITendencyProfile } from "../types.ts";
import { balanced } from "./balanced.ts";
import { cooperative } from "./cooperative.ts";
import { expansionist } from "./expansionist.ts";
import { steward } from "./steward.ts";
import { trader } from "./trader.ts";

export const AI_TENDENCIES: Readonly<Record<AITendencyId, AITendencyProfile>> = {
    steward,
    balanced,
    expansionist,
    trader,
    cooperative,
};

export const AI_TENDENCY_IDS: readonly AITendencyId[] = [
    "steward",
    "balanced",
    "expansionist",
    "trader",
    "cooperative",
];

/** Hand-built test fixtures omit the field; treat them as balanced. */
export const DEFAULT_AI_TENDENCY: AITendencyId = "balanced";

export function tendencyProfileOf(id: AITendencyId | undefined): AITendencyProfile {
    return AI_TENDENCIES[id ?? DEFAULT_AI_TENDENCY] ?? AI_TENDENCIES[DEFAULT_AI_TENDENCY];
}

/**
 * A shuffled deck keeps generated worlds varied without consuming the shared
 * world RNG: the same seed always deals the same tendencies.
 */
export function aiTendencyDeck(seed: number): AITendencyId[] {
    const rand = new LCGRandom(seed ^ 0x7f4a7c15);
    const deck = [...AI_TENDENCY_IDS];
    for (let i = deck.length - 1; i > 0; i--) {
        const j = rand.nextInt(0, i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}
