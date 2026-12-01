/**
 * Audit the zh-CN i18n catalog against the source.
 *
 * Checks:
 *   - literal/scoped keys referenced by the code exist in the catalog
 *   - no key maps to an empty or whitespace-only string
 *   - no key is defined twice across namespace files (spreads would silently win)
 *   - unused keys: defined but never referenced (reported, opt-in failure)
 *
 * English is intentionally not maintained yet; regenerate it at release time.
 *
 * Usage:
 *   node scripts/check-locale-keys.mjs [src] [--list-unused] [--strict]
 *
 * `--list-unused` prints every unused key; `--strict` turns unused keys into a
 * failure. Exit code is 1 whenever a hard check fails.
 */
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((arg) => arg.startsWith("--")));
const rootArg = argv.find((arg) => !arg.startsWith("--")) ?? "src";
const root = path.resolve(rootArg);
const listUnused = flags.has("--list-unused");
const strict = flags.has("--strict");

/** @param {string} dir @returns {string[]} */
function walk(dir) {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(file));
        else if (entry.name.endsWith(".ts")) files.push(file);
    }
    return files;
}

const files = walk(root);
const sources = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));

/** @type {Map<string, { file: string, value: string }[]>} */
const zh = new Map();
const localeDir = path.join(root, "i18n/locales/zh-CN");
for (const name of fs.readdirSync(localeDir).filter((file) => file.endsWith(".json"))) {
    const json = JSON.parse(fs.readFileSync(path.join(localeDir, name), "utf8"));
    for (const [key, value] of Object.entries(json)) {
        const list = zh.get(key) ?? [];
        list.push({ file: name, value: String(value) });
        zh.set(key, list);
    }
}

if (zh.size === 0) {
    console.error(`No zh-CN catalog found under ${path.relative(process.cwd(), root)}`);
    process.exit(1);
}

/** Keys the source visibly references, plus the file for the report. */
const referenced = new Map();

/** @param {string} key @param {string} file */
function mark(key, file) {
    const list = referenced.get(key) ?? [];
    list.push(path.relative(process.cwd(), file));
    referenced.set(key, list);
}

// A quoted literal that is itself a catalog key (resolveTexts / label maps).
for (const [file, source] of sources) {
    for (const match of source.matchAll(/(["'`])([a-zA-Z0-9_.-]+)\1/g)) {
        if (zh.has(match[2])) mark(match[2], file);
    }
}

// Explicit t("...") / tHtml("...") / hasMessage("...") lookups, even when the
// key is missing, so the missing-key report can name it.
const callPattern = /\b(?:t|tHtml|hasMessage)\(\s*["'`]([a-zA-Z0-9_.-]+)["'`]/g;
for (const [file, source] of sources) {
    for (const match of source.matchAll(callPattern)) mark(match[1], file);
}

// scopedTexts("prefix.", { a: ["suffix"], ... }) -> prefix + suffix.
for (const [file, source] of sources) {
    for (const match of source.matchAll(/scopedTexts\(\s*["']([^"']+)["']\s*,\s*\{/g)) {
        const prefix = match[1];
        const start = match.index + match[0].length;
        let depth = 1;
        let index = start;
        while (index < source.length && depth > 0) {
            if (source[index] === "{") depth++;
            else if (source[index] === "}") depth--;
            index++;
        }
        const block = source.slice(start, index);
        for (const entry of block.matchAll(/\[\s*["']([^"']+)["']/g)) mark(prefix + entry[1], file);
    }
}

// Template keys such as `modifier.${id}` or `terms.${id}`: the prefix itself is
// dynamic, so its keys cannot be reported as unused.
const namespaces = new Set([...zh.keys()].map((key) => key.split(".")[0]));
const dynamicPrefixes = new Set();
for (const source of sources.values()) {
    for (const match of source.matchAll(/`([^`$]{1,80}?)\$\{/g)) {
        const prefix = match[1];
        if (prefix.endsWith(".") && namespaces.has(prefix.split(".")[0])) dynamicPrefixes.add(prefix);
    }
}

/** @type {string[]} */
const errors = [];

for (const key of referenced.keys()) {
    if (!zh.has(key)) errors.push(`missing: ${key} (${referenced.get(key)[0]})`);
}

for (const [key, entries] of zh) {
    for (const entry of entries) {
        if (entry.value.trim() === "") errors.push(`empty: ${key} (${entry.file})`);
    }
    if (entries.length > 1) {
        errors.push(`duplicate: ${key} (${entries.map((entry) => entry.file).join(", ")})`);
    }
}

const unused = [];
for (const key of zh.keys()) {
    if (referenced.has(key)) continue;
    if ([...dynamicPrefixes].some((prefix) => key.startsWith(prefix))) continue;
    unused.push(key);
}

if (errors.length > 0) {
    console.error(`i18n check failed with ${errors.length} issue(s):`);
    for (const error of errors) console.error(`  ${error}`);
} else {
    console.log(`i18n check passed: ${zh.size} keys, ${referenced.size} referenced.`);
}

if (listUnused) {
    console.log(`\nUnused keys (${unused.length}):`);
    for (const key of unused) console.log(`  ${key}`);
} else {
    console.log(`Unused keys: ${unused.length}${unused.length > 0 ? " (run with --list-unused to list)" : ""}`);
}

if (errors.length > 0 || (strict && unused.length > 0)) process.exitCode = 1;
