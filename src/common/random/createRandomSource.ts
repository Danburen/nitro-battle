import { LCGRandom } from "./LCGRandom.ts";
import { NativeRandom } from "./NativeRandom.ts";
import type { RandomMode, RandomSource } from "./types.ts";

/**
 * Create a runtime random stream. `seeded` derives the stream from seed+salt;
 * `native` ignores both and lets the browser/Node PRNG decide every roll.
 */
export function createRandomSource(mode: RandomMode | undefined, seed: number, salt: number): RandomSource {
    return (mode ?? "seeded") === "native" ? new NativeRandom() : new LCGRandom(seed ^ salt);
}
