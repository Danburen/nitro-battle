/**
 * Return positive mod
 * @param v     {@link number}  the value to be mod
 * @param N     {@link number}  the mod base
 * @returns     {@link number}  the positive mod result
 */
export const pMod = (v: number, N: number) => {
    return ((v % N) + N) % N;
};

export function clamp01(value: number): number {
    if (value < 0) return 0;
    if (value > 1) return 1;
    return value;
}