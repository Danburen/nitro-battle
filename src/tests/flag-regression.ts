import assert from "node:assert/strict";
import test from "node:test";
import { nationFlagHtml, nationFlagSpec } from "../ui/flags.ts";

test("a flag is always the display colour plus one stable emblem", () => {
    const nation = { color: "#1f6feb", name: "卡尔联邦" };
    const first = nationFlagSpec(nation);
    const second = nationFlagSpec({ ...nation });
    assert.equal(first.color, "#1f6feb");
    assert.match(first.emblem, /^[a-z]+$/);
    assert.deepEqual(first, second);
    assert.match(first.accent, /^#[0-9a-f]{6}$/i);

    const html = nationFlagHtml(nation, 24);
    assert.match(html, /class="nation-flag"/);
    assert.match(html, /--flag-bg:#1f6feb/);
    assert.match(html, /--flag-emblem:url\('\.\/assets\/flags\/emblem-[a-z]+\.svg'\)/);
    assert.match(html, /<i><\/i>/);
});

test("malformed colours fall back instead of rendering a blank flag", () => {
    const spec = nationFlagSpec({ color: "not-a-colour", name: "" });
    assert.match(spec.color, /^#[0-9a-f]{6}$/i);
    assert.match(spec.emblem, /^[a-z]+$/);
    assert.match(nationFlagHtml({ color: "bad", name: "无名" }), /--flag-bg:#5b6b7c/);
});
