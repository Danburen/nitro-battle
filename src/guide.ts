import { CLAIM_COST } from "./game/diplomacy.ts";
import { DEFENSE_PACT_COOLDOWN, DEFENSE_PACT_COST } from "./game/defensePact.ts";
import { VICTORY_DAY_LIMIT } from "./game/victory.ts";
import { DAYS_PER_SEASON } from "./game/types/world.ts";
import { t } from "./i18n/index.ts";
import { html, setGameHtml } from "./common/text/text.ts";
import type { SafeHtml } from "./common/text/text.ts";
import { resolveTexts, trustedParts } from "./common/dom/view.ts";

export interface GuideHandle {
    open(): void;
    close(): void;
    isOpen(): boolean;
}

interface GuideSection {
    readonly id: string;
    readonly label: string;
    readonly lead: string;
    readonly items: readonly { title: string; body: string }[];
}

/** Built on every render so switching locale is reflected the next time the guide opens. */
function guideSections(): readonly GuideSection[] {
    return [
        {
            id: "basics",
            label: t("guide.section.basics.label"),
            lead: t("guide.section.basics.lead"),
            items: [
                { title: t("guide.step.mapSelection.title"), body: t("guide.step.mapSelection.body") },
                { title: t("guide.step.recruit.title"), body: t("guide.step.recruit.body") },
                { title: t("guide.step.assignment.title"), body: t("guide.step.assignment.body") },
                { title: t("guide.step.turn.title"), body: t("guide.step.turn.body") },
                { title: t("guide.step.shortcuts.title"), body: t("guide.step.shortcuts.body") },
            ],
        },
        {
            id: "combat",
            label: t("guide.section.combat.label"),
            lead: t("guide.section.combat.lead"),
            items: [
                { title: t("guide.step.troops.title"), body: t("guide.step.troops.body") },
                { title: t("guide.step.clash.title"), body: t("guide.step.clash.body") },
                { title: t("guide.step.garrison.title"), body: t("guide.step.garrison.body") },
                { title: t("guide.step.battle.title"), body: t("guide.step.battle.body") },
            ],
        },
        {
            id: "economy",
            label: t("guide.section.economy.label"),
            lead: t("guide.section.economy.lead"),
            items: [
                { title: t("guide.step.resources.title"), body: t("guide.step.resources.body") },
                { title: t("guide.step.construction.title"), body: t("guide.step.construction.body") },
                { title: t("guide.step.factories.title"), body: t("guide.step.factories.body") },
                { title: t("guide.step.occupation.title"), body: t("guide.step.occupation.body") },
            ],
        },
        {
            id: "diplomacy",
            label: t("guide.section.diplomacy.label"),
            lead: t("guide.section.diplomacy.lead"),
            items: [
                { title: t("guide.step.policies.title"), body: t("guide.step.policies.body") },
                { title: t("guide.step.claims.title"), body: t("guide.step.claims.body", { claimCost: CLAIM_COST }) },
                {
                    title: t("guide.step.defensePact.title"),
                    body: t("guide.step.defensePact.body", { pactCost: DEFENSE_PACT_COST, pactCooldown: DEFENSE_PACT_COOLDOWN }),
                },
                { title: t("guide.step.trade.title"), body: t("guide.step.trade.body") },
                { title: t("guide.step.ai.title"), body: t("guide.step.ai.body") },
            ],
        },
        {
            id: "world",
            label: t("guide.section.world.label"),
            lead: t("guide.section.world.lead"),
            items: [
                { title: t("guide.step.seasons.title"), body: t("guide.step.seasons.body", { days: DAYS_PER_SEASON }) },
                { title: t("guide.step.report.title"), body: t("guide.step.report.body") },
                { title: t("guide.step.victory.title"), body: t("guide.step.victory.body", { limit: VICTORY_DAY_LIMIT }) },
            ],
        },
    ];
}

function guideMarkup(): SafeHtml {
    const sections = guideSections();
    const text = resolveTexts({
        title: ["guide.title"],
        subtitle: ["guide.subtitle"],
        close: ["guide.close"],
        footNote: ["guide.footNote"],
        back: ["guide.back"],
    });

    const tabs = sections.map((section, index) =>
        html`<button class="guide-tab${index === 0 ? " active" : ""}" data-guide-tab="${section.id}">${section.label}</button>`).join("");

    const panels = sections.map((section, index) => {
        const items = section.items.map((item) => html`
            <article class="guide-item">
                <h3>${item.title}</h3>
                <p>${item.body}</p>
            </article>`).join("");
        const parts = trustedParts({ items });
        return html`
            <section class="guide-section${index === 0 ? "" : " hidden"}" data-guide-section="${section.id}">
                <p class="guide-lead">${section.lead}</p>
                <div class="guide-grid">${parts.items}</div>
            </section>`;
    }).join("");

    const parts = trustedParts({ tabs, panels });
    return html`
        <div class="guide-card">
            <div class="guide-head">
                <div>
                    <h2>${text.title}</h2>
                    <p>${text.subtitle}</p>
                </div>
                <button class="btn btn-icon guide-close" data-guide-close aria-label="${text.close}">✕</button>
            </div>
            <nav class="guide-tabs" id="guide-tabs">${parts.tabs}</nav>
            <div class="guide-body">${parts.panels}</div>
            <div class="guide-foot">
                <span>${text.footNote}</span>
                <button class="btn btn-primary" data-guide-close>${text.back}</button>
            </div>
        </div>`;
}

export function initGuide(): GuideHandle {
    const overlay = document.querySelector<HTMLElement>("#guide-overlay") as HTMLElement;

    const render = (): void => {
        setGameHtml(overlay, guideMarkup());
    };
    render();

    const select = (id: string): void => {
        for (const button of overlay.querySelectorAll<HTMLElement>("[data-guide-tab]")) {
            button.classList.toggle("active", button.dataset.guideTab === id);
        }
        for (const section of overlay.querySelectorAll<HTMLElement>("[data-guide-section]")) {
            section.classList.toggle("hidden", section.dataset.guideSection !== id);
        }
    };

    overlay.addEventListener("click", (event) => {
        const target = event.target as HTMLElement;
        if (target.closest("[data-guide-close]")) {
            close();
            return;
        }
        const tab = target.closest<HTMLElement>("[data-guide-tab]");
        if (tab?.dataset.guideTab) select(tab.dataset.guideTab);
    });

    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !overlay.classList.contains("open")) return;
        event.stopImmediatePropagation();
        close();
    });

    const open = (): void => {
        render();
        overlay.classList.remove("hidden");
        overlay.classList.add("open");
        select("basics");
    };
    const close = (): void => {
        overlay.classList.add("hidden");
        overlay.classList.remove("open");
    };

    return { open, close, isOpen: () => overlay.classList.contains("open") };
}
