import assert from "node:assert/strict";
import test from "node:test";
import { GameEngine } from "../game/engine.ts";
import { BiomeMap } from "../game/terrain/biome.ts";
import { deserializeGame, parseSaveFile, serializeGame } from "../game/save/index.ts";
import { lineState } from "./fixture.ts";

test("save files round-trip state shape, armies and random cursors", () => {
    const original = new GameEngine(lineState({ sizes: [4, 4], owners: [0, 1], garrison: 12, cells: true }));
    const file = serializeGame(original.state, original.snapshotRandom(), 1234);

    const parsed = parseSaveFile(JSON.stringify(file));
    assert.equal(parsed.checksum, file.checksum);
    assert.equal(parsed.meta.day, original.state.day);
    assert.equal(parsed.meta.randomMode, "seeded");

    const loaded = deserializeGame(parsed);
    assert.ok(loaded.state.terrain instanceof BiomeMap);
    assert.ok(ArrayBuffer.isView(loaded.state.graph.mesh.triangles));
    assert.ok(loaded.state.armies instanceof Map);
    assert.deepEqual([...loaded.state.armies.keys()], [...original.state.armies.keys()]);
    assert.equal(loaded.state.supply, null);
    assert.equal(loaded.state.supplyDirty, true);
    assert.equal(loaded.state.graph.mesh.points, loaded.state.graph.sites);

    const restored = GameEngine.restore(loaded.state, loaded.rng);
    assert.equal(restored.rand.nextInt(0, 1_000), original.rand.nextInt(0, 1_000));
    assert.deepEqual(restored.snapshotRandom(), original.snapshotRandom());
});

test("native random mode saves restore the current position without a replayable cursor", () => {
    const source = lineState({ sizes: [2, 2], owners: [0, 1], garrison: 5, cells: true });
    const state = { ...source, settings: { ...source.settings, randomMode: "native" as const } };
    const original = new GameEngine(state);
    const file = serializeGame(original.state, original.snapshotRandom(), 9012);

    const loaded = deserializeGame(parseSaveFile(JSON.stringify(file)));
    assert.equal(loaded.state.settings.randomMode, "native");
    assert.equal(loaded.rng.core.algorithm, "native");
    const restored = GameEngine.restore(loaded.state, loaded.rng);
    assert.equal(restored.snapshotRandom().core.algorithm, "native");
    assert.deepEqual(restored.snapshotRandom(), original.snapshotRandom());
});

test("corrupted save checksums are rejected before deserialization", () => {
    const engine = new GameEngine(lineState({ sizes: [2, 2], owners: [0, 1], garrison: 5, cells: true }));
    const file = serializeGame(engine.state, engine.snapshotRandom(), 5678);
    const corrupted = { ...file, checksum: "00000000" };
    assert.throws(() => parseSaveFile(JSON.stringify(corrupted)), /校验失败/);
});
