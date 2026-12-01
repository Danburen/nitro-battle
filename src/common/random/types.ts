/**
 * Shared random source for game logic.
 *
 * Seeded runs use LCGRandom; free runs use NativeRandom. Domain code only sees
 * this interface so callers never depend on a concrete generator.
 */
export type RandomMode = "seeded" | "native";

/** Portable cursor data; native sources have no cursor to preserve. */
export type SerializedRandomState =
    | { readonly algorithm: "lcg"; readonly cursor: number }
    | { readonly algorithm: "native" };

export interface RandomSource {
    /** Next unsigned 32-bit value, matching LCGRandom.next(). */
    next(): number;
    /** Next float in [0, 1). */
    nextFloat(): number;
    /** Next integer in [min, max). */
    nextInt(min: number, max: number): number;
    /** Capture the cursor so a seeded run can continue from the same point. */
    snapshot(): SerializedRandomState;
    /** Restore a captured cursor. Native sources ignore nothing and validate the mode. */
    restore(state: SerializedRandomState): void;
}
