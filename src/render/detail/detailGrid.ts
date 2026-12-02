/**
 * Global grid constants for the province detail layer.
 *
 * They live in their own module so the pure town planner and the rasterizer can
 * both read them without importing each other.
 */

/** World pixels covered by one logical detail tile. Global, never per province. */
export const TILE_WORLD = 0.5;
/** Raster pixels per tile edge; two pixels leave room for texture inside a tile. */
export const TILE_PX = 2;
/** Raster pixels per world pixel at the detail layer. */
export const DETAIL_SCALE = TILE_PX / TILE_WORLD;
/** Refuse pathological cells rather than allocating a huge canvas. */
export const MAX_TILE_SPAN = 160;
