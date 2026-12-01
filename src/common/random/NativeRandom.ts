import type { RandomSource, SerializedRandomState } from "./types.ts";

/** Random source backed by the platform PRNG. Not reproducible from a seed. */
export class NativeRandom implements RandomSource {
    next(): number {
        return Math.floor(Math.random() * 2 ** 32);
    }

    nextFloat(): number {
        return Math.random();
    }

    nextInt(min: number, max: number): number {
        return min + Math.floor(this.nextFloat() * (max - min));
    }

    snapshot(): SerializedRandomState {
        return { algorithm: "native" };
    }

    restore(state: SerializedRandomState): void {
        if (state.algorithm !== "native") throw new Error("NativeRandom cannot restore a seeded random state");
    }
}
