import assert from "node:assert/strict";
import test from "node:test";
import { TerrainField } from "../game/terrain/biome.ts";
import type { Province } from "../game/types/entities.ts";
import { buildTileRaster } from "../render/detail/detailTiles.ts";
import type { TileRaster } from "../render/detail/detailTiles.ts";
import { planTown, TOWN_BARN, TOWN_FIELD, TOWN_HOUSE, TOWN_LOT, TOWN_PARK, TOWN_ROAD, TOWN_SILO, townRevisionOf } from "../render/detail/detailTown.ts";
import type { TownOptions } from "../render/detail/detailTown.ts";
import { paintBuildingSprite } from "../render/detail/detailBuildings.ts";

const SEED = 20260601;
const DOMAIN = { width: 1800, height: 1100, periodicX: true, periodicY: true };
const CENTER = { x: 900, y: 550 };
const POLYGON = [
    { x: CENTER.x - 35, y: CENTER.y - 35 },
    { x: CENTER.x + 35, y: CENTER.y - 35 },
    { x: CENTER.x + 35, y: CENTER.y + 35 },
    { x: CENTER.x - 35, y: CENTER.y + 35 },
];
const field = new TerrainField(DOMAIN, SEED);

type TownProvince = Pick<Province, "population" | "isCapital" | "isCity" | "hasSettlement" | "buildings">;

const CITY: TownProvince = {
    population: 4,
    isCapital: false,
    isCity: true,
    hasSettlement: true,
    buildings: [],
};

function townOptions(overrides: Partial<TownOptions> = {}): TownOptions {
    return {
        site: 7,
        seed: SEED,
        center: CENTER,
        polygon: POLYGON,
        region: "developedCity",
        population: CITY.population,
        hasFarm: false,
        hasFactory: false,
        capital: false,
        ...overrides,
    };
}

function raster(town: ReturnType<typeof planTown>): TileRaster {
    const result = buildTileRaster(field, {
        polygon: POLYGON,
        seed: SEED,
        season: 0,
        snow: 0,
        town,
    });
    assert.ok(result, "square fixture must rasterize");
    return result;
}

/** FNV-1a over the pixel buffer: stable across runs and cheap to compare. */
function digest(data: ArrayLike<number>): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) {
        hash ^= data[i];
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

test("ground raster is deterministic for one fixed world", () => {
    const first = raster(null);
    const second = raster(null);
    assert.equal(first.width, second.width);
    assert.equal(first.height, second.height);
    assert.equal(digest(first.data), digest(second.data));
    assert.ok(first.data.some((value) => value !== 0), "raster must not be blank");
});

test("town revision follows saved province state, not ownership", () => {
    const base = townRevisionOf(CITY);
    assert.equal(townRevisionOf({ ...CITY }), base);
    assert.notEqual(townRevisionOf({ ...CITY, population: 5 }), base);
    assert.notEqual(townRevisionOf({ ...CITY, isCapital: true }), base);
    assert.notEqual(townRevisionOf({ ...CITY, buildings: ["factory"] }), base);
    assert.notEqual(townRevisionOf({ ...CITY, buildings: ["farm"] }), base);
});

test("town plan is deterministic and the layout reacts to a new factory", () => {
    const plain = planTown(townOptions());
    assert.ok(plain, "developed city must produce a plan");
    const again = planTown(townOptions());
    assert.ok(again);
    assert.deepEqual(plain.tiles, again.tiles);

    const count = (kind: number): number => plain.tiles.reduce((total, tile) => total + (tile === kind ? 1 : 0), 0);
    assert.ok(count(TOWN_ROAD) > 0, "town needs streets");
    assert.ok(count(TOWN_HOUSE) > 0, "town needs houses");

    const factory = planTown(townOptions({ hasFactory: true }));
    assert.ok(factory);
    assert.notDeepEqual(factory.tiles, plain.tiles, "a factory must grow the plan");
});

test("town raster is stable, and rebuilding after a factory changes the pixels", () => {
    const town = planTown(townOptions());
    assert.ok(town);
    const first = raster(town);
    const second = raster(town);
    assert.equal(digest(first.data), digest(second.data));

    const bare = raster(null);
    assert.notEqual(digest(first.data), digest(bare.data), "town pixels must reach the raster");

    const factory = planTown(townOptions({ hasFactory: true }));
    assert.ok(factory);
    const rebuilt = raster(factory);
    assert.notEqual(digest(first.data), digest(rebuilt.data), "factory revision must repaint the province");
});

test("a province without a settlement only gets a plan when it has a building", () => {
    assert.equal(planTown(townOptions({ region: null })), null);
    const homestead = planTown(townOptions({ region: null, hasFarm: true }));
    assert.ok(homestead, "a farm in open country still needs a visible farmstead");
    const farmKinds = homestead.buildings.map((building) => building.kind);
    assert.ok(farmKinds.includes("barn"), "the farm needs a barn");
    assert.ok(farmKinds.includes("silo"), "the farm needs a silo");
    assert.ok(farmKinds.includes("house"), "the farm needs a farmhouse");
    assert.ok(
        homestead.tiles.filter((tile) => tile === TOWN_FIELD).length >= 10,
        "the farm keeps a small crop plot",
    );
    assert.ok(
        homestead.tiles.some((tile) => tile === TOWN_BARN) && homestead.tiles.some((tile) => tile === TOWN_SILO),
        "barn and silo footprints must be painted",
    );
    assert.equal(
        homestead.tiles.filter((tile) => tile === TOWN_ROAD).length,
        0,
        "an ordinary province must not grow a street network",
    );
    for (const kind of ["barn", "silo"] as const) {
        const building = homestead.buildings.find((entry) => entry.kind === kind);
        assert.ok(building, `farm needs a ${kind}`);
        const sprite = paintBuildingSprite(building, 0);
        assert.ok(sprite.width > 0 && sprite.height > 0, `${kind} sprite must paint`);
    }
    const factory = planTown(townOptions({ region: null, hasFactory: true }));
    assert.ok(factory);
    assert.deepEqual(factory.buildings.map((building) => building.kind), ["factory"]);
    assert.equal(factory.tiles.filter((tile) => tile === TOWN_ROAD).length, 0);
    assert.ok(!factory.tiles.some((tile) => tile === TOWN_FIELD));
});

test("big cities are denser, taller and keep visible vacant lots", () => {
    const metro = planTown(townOptions({ region: "metropolis", population: 6, capital: true }));
    const rural = planTown(townOptions({ region: "developedRural", population: 3 }));
    assert.ok(metro);
    assert.ok(rural);

    const tallest = (plan: NonNullable<ReturnType<typeof planTown>>): number =>
        plan.buildings.reduce((max, building) => Math.max(max, building.floors), 0);
    assert.ok(tallest(metro) >= 6, "a metropolis needs multi-storey buildings");
    assert.ok(tallest(rural) <= 4, "rural houses stay low-rise");
    const ruralTall = rural.buildings.filter((building) => building.floors >= 3).length;
    assert.ok(
        ruralTall <= Math.max(1, Math.floor(rural.buildings.length * 0.2)),
        "only a few rural buildings rise above two storeys",
    );
    assert.ok(
        metro.buildings.length > rural.buildings.length * 2,
        "a metropolis must be much denser than a village",
    );
    assert.ok(
        metro.tiles.some((tile) => tile === TOWN_LOT),
        "a large city should leave some cleared lots",
    );
    assert.ok(
        metro.tiles.some((tile) => tile === TOWN_PARK),
        "a large city should keep pocket parks between blocks",
    );
    assert.ok(
        metro.buildings.some((building) => building.kind === "factory"),
        "outer city districts should include decorative workshops",
    );
    assert.equal(metro.style, "modern");
    assert.equal(rural.style, "wartime");

    const tower = metro.buildings.find((building) => building.floors >= 6);
    assert.ok(tower, "expected a tall building");
    const sprite = paintBuildingSprite(tower, 0);
    assert.ok(sprite.width > 0 && sprite.height > 0);
    assert.ok(
        sprite.data.some((value, index) => index % 4 === 3 && value === 255),
        "sprite pixels must be opaque",
    );
});

test("detail settlements keep factories visible and produce modern capital styles", () => {
    const capital = planTown(townOptions({ region: "metropolis", population: 6, capital: true, hasFactory: true, hasFarm: true }));
    assert.ok(capital);
    assert.equal(capital.style, "modern");
    assert.ok(capital.buildings.some((b) => b.kind === "factory"), "capital factory must be visible");
    assert.ok(capital.buildings.some((b) => b.kind === "civic"), "capital civic building must exist");
    assert.ok(capital.buildings.filter((b) => b.kind === "house" && b.floors >= 4).length >= 5, "modern capital needs tall houses");

    const ruralFactory = planTown(townOptions({ region: "developedRural", population: 3, hasFactory: true, hasFarm: true }));
    assert.ok(ruralFactory);
    assert.ok(ruralFactory.buildings.some((b) => b.kind === "factory"), "rural factory homestead must be visible");
});
