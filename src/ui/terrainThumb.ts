/** Paint the intel panel's terrain thumbnails from the shared map terrain art. */
import type { TerrainCity } from "../game/regionType.ts";
import { paintTerrainScene, terrainVariantOf } from "../render/terrainSlices.ts";

/** Paint every terrain thumbnail in a freshly rendered panel. */
export function paintTerrainThumbs(root: HTMLElement): void {
    for (const canvas of root.querySelectorAll<HTMLCanvasElement>("canvas[data-terrain-thumb]")) {
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        const city = (canvas.dataset.terrainCity ?? "none") as TerrainCity;
        paintTerrainScene(
            ctx,
            Number(canvas.dataset.terrainThumb),
            terrainVariantOf(Number(canvas.dataset.terrainSite)),
            city,
        );
    }
}
