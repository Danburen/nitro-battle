import { payloadChecksum } from "./checksum.ts";
import { SAVE_FORMAT, SAVE_VERSION } from "./types.ts";
import type { SaveFileV1, SavePayloadV1 } from "./types.ts";

function invalid(detail: string): never {
    throw new Error(`存档文件结构无效：${detail}`);
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function object(value: unknown, label: string): Record<string, unknown> {
    if (!isObject(value)) invalid(`${label} 不是对象`);
    return value;
}

function array(value: unknown, label: string): unknown[] {
    if (!Array.isArray(value)) invalid(`${label} 不是数组`);
    return value;
}

function number(value: unknown, label: string): number {
    if (typeof value !== "number" || !Number.isFinite(value)) invalid(`${label} 不是有效数字`);
    return value;
}

function string(value: unknown, label: string): string {
    if (typeof value !== "string") invalid(`${label} 不是文本`);
    return value;
}

function numberArray(value: unknown, label: string): unknown[] {
    const items = array(value, label);
    for (let i = 0; i < items.length; i++) number(items[i], `${label}[${i}]`);
    return items;
}

function assertSettings(value: unknown): void {
    const settings = object(value, "settings");
    number(settings.seed, "settings.seed");
    string(settings.mapSize, "settings.mapSize");
    number(settings.nationCount, "settings.nationCount");
    if (settings.randomMode !== undefined && settings.randomMode !== "seeded" && settings.randomMode !== "native") {
        invalid("settings.randomMode 无效");
    }
}

function assertRandomState(value: unknown, label: string): void {
    const state = object(value, label);
    if (state.algorithm === "lcg") number(state.cursor, `${label}.cursor`);
    else if (state.algorithm !== "native") invalid(`${label}.algorithm 无效`);
}

function assertGraph(value: unknown): void {
    const graph = object(value, "state.graph");
    object(graph.domain, "state.graph.domain");
    const mesh = object(graph.mesh, "state.graph.mesh");
    object(mesh.domain, "state.graph.mesh.domain");
    array(mesh.points, "state.graph.mesh.points");
    numberArray(mesh.triangles, "state.graph.mesh.triangles");
    numberArray(mesh.halfedges, "state.graph.mesh.halfedges");
    array(graph.sites, "state.graph.sites");
    array(graph.cells, "state.graph.cells");
    array(graph.vertices, "state.graph.vertices");
    array(graph.edges, "state.graph.edges");
    array(graph.adjacency, "state.graph.adjacency");
    numberArray(graph.cellCost, "state.graph.cellCost");
}

function assertTerrain(value: unknown): void {
    const terrain = object(value, "state.terrain");
    const keys = ["biome", "elevation", "moisture", "snowCover", "terrainCost", "passable"] as const;
    const counts = keys.map((key) => numberArray(terrain[key], `state.terrain.${key}`).length);
    if (counts.some((count) => count !== counts[0])) invalid("state.terrain 的数组长度不一致");
}

function assertArmies(value: unknown): void {
    const armies = array(value, "state.armies");
    for (let i = 0; i < armies.length; i++) {
        const entry = array(armies[i], `state.armies[${i}]`);
        if (entry.length !== 2) invalid(`state.armies[${i}] 不是编号与军队的配对`);
        number(entry[0], `state.armies[${i}][0]`);
        object(entry[1], `state.armies[${i}][1]`);
    }
}

function assertRng(value: unknown): void {
    const rng = object(value, "rng");
    assertRandomState(rng.core, "rng.core");
    const ai = array(rng.ai, "rng.ai");
    for (let i = 0; i < ai.length; i++) {
        const entry = object(ai[i], `rng.ai[${i}]`);
        number(entry.nationId, `rng.ai[${i}].nationId`);
        assertRandomState(entry.state, `rng.ai[${i}].state`);
    }
}

function assertPayload(parsed: Record<string, unknown>): void {
    if (parsed.format !== SAVE_FORMAT || parsed.version !== SAVE_VERSION) throw new Error("存档版本不兼容");
    number(parsed.savedAt, "savedAt");
    const meta = object(parsed.meta, "meta");
    number(meta.seed, "meta.seed");
    string(meta.mapSize, "meta.mapSize");
    number(meta.nationCount, "meta.nationCount");
    number(meta.day, "meta.day");
    if (meta.randomMode !== "seeded" && meta.randomMode !== "native") invalid("meta.randomMode 无效");
    if (meta.playerNation !== null) number(meta.playerNation, "meta.playerNation");

    const state = object(parsed.state, "state");
    assertSettings(state.settings);
    assertGraph(state.graph);
    assertTerrain(state.terrain);
    assertArmies(state.armies);
    for (const key of [
        "provinces", "states", "nations", "battles", "construction", "unitOrders", "log",
        "war", "warSince", "peaceOffers", "truce", "peaceCooldown", "claims",
        "diplomaticActions", "wars", "defensePacts", "diplomaticRequests", "tradeAgreements",
        "defensePactCooldown",
    ]) array(state[key], `state.${key}`);
    const cooldowns = object(state.requestCooldown, "state.requestCooldown");
    for (const [kind, matrix] of Object.entries(cooldowns)) array(matrix, `state.requestCooldown.${kind}`);
    if (state.supply !== null) invalid("state.supply 必须由存档重新计算");

    assertRng(parsed.rng);
}

/** Parse and structurally validate an exported save before it reaches the game domain. */
export function parseSaveFile(text: string): SaveFileV1 {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text) as unknown;
    } catch {
        throw new Error("存档文件不是有效的 JSON");
    }
    if (!isObject(parsed)) invalid("顶层结构不是对象");
    assertPayload(parsed);
    if (typeof parsed.checksum !== "string") invalid("缺少校验值");

    const payload: SavePayloadV1 = {
        version: SAVE_VERSION,
        format: SAVE_FORMAT,
        savedAt: parsed.savedAt as SavePayloadV1["savedAt"],
        meta: parsed.meta as SavePayloadV1["meta"],
        state: parsed.state as SavePayloadV1["state"],
        rng: parsed.rng as SavePayloadV1["rng"],
    };
    if (payloadChecksum(payload) !== parsed.checksum) throw new Error("存档校验失败，文件可能已损坏");
    return { ...payload, checksum: parsed.checksum };
}
