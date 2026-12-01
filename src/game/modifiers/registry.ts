/**
 * Modifier registry. Domain modules register factories once at load time;
 * consumers ask for one target's ordered trace. Registration is idempotent so
 * hot reloads and repeated imports cannot double-apply a bonus.
 */

import type { Modifier, ModifierContext, ModifierFactory, ModifierResult, ModifierSource, ModifierTarget } from "./types.ts";

const factories: ModifierFactory[] = [];

export function registerModifierFactory(factory: ModifierFactory): void {
    if (factories.some((entry) => entry.id === factory.id)) return;
    factories.push(factory);
}

export function modifierFactories(): readonly ModifierFactory[] {
    return factories;
}

export function allModifiers(ctx: ModifierContext): readonly Modifier[] {
    return factories.flatMap((factory) => factory.build(ctx));
}

export function modifiersFor(target: ModifierTarget, ctx: ModifierContext): readonly Modifier[] {
    const result: Modifier[] = [];
    for (const factory of factories) {
        if (!factory.targets.includes(target)) continue;
        for (const modifier of factory.build(ctx)) {
            if (modifier.target === target) result.push(modifier);
        }
    }
    return result;
}

export function modifiersFromSource(source: ModifierSource, ctx: ModifierContext): readonly Modifier[] {
    return allModifiers(ctx).filter((modifier) => modifier.source === source);
}

/**
 * Fold one stat's modifiers in a fixed order: all additions, then all
 * multiplications. The returned trace keeps registration order within each
 * group, which makes both the numbers and their display deterministic.
 */
export function applyModifiers(target: ModifierTarget, base: number, ctx: ModifierContext): ModifierResult {
    const modifiers = modifiersFor(target, ctx);
    let value = base;
    for (const modifier of modifiers) {
        if (modifier.op === "add") value += modifier.value;
    }
    for (const modifier of modifiers) {
        if (modifier.op === "multiply") value *= modifier.value;
    }
    return { base, modifiers, value };
}
