import { periodicNoise2D } from "./noise.ts";
import { periodicDistance } from "./voronoi/index.ts";
import type { Domain, Vec2 } from "./voronoi/index.ts";

/**
 * Torus geometry adapters for game rules.
 *
 * Rules keep working with flat domain points; every distance and noise lookup
 * wraps at the ±180° longitude seam and the ±90° latitude edge. Nothing here
 * knows about provinces, combat or the UI.
 */

export function surfaceDistance(a: Vec2, b: Vec2, domain: Domain): number {
    return periodicDistance(a, b, domain);
}

/**
 * Periodic 2D noise sampled at the point.
 *
 * `scale` is the feature size in world units. The lattice period is derived
 * from the domain so the field stays continuous across both world seams.
 */
export function surfaceNoiseAt(
    point: Vec2,
    domain: Domain,
    scale: number,
    seed: number,
    offsetX = 0,
    offsetY = 0,
): number {
    const periodX = Math.max(1, Math.round(domain.width / scale));
    const periodY = Math.max(1, Math.round(domain.height / scale));
    return periodicNoise2D(
        point.x / scale + offsetX,
        point.y / scale + offsetY,
        periodX,
        periodY,
        seed,
    );
}
