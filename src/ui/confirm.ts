import { html } from "../common/text/text.ts";
import { renderUiView, resolveTexts, trustedParts } from "../common/dom/view.ts";

export interface ConfirmChoice {
    readonly value: string;
    readonly label: string;
    /** Optional short description; game-text tokens are supported. */
    readonly hint?: string;
}

export interface ConfirmSpec {
    readonly title: string;
    /** Body text; game-text tokens are supported. */
    readonly body: string;
    readonly confirmLabel?: string;
    readonly cancelLabel?: string;
    readonly danger?: boolean;
    /** Optional single-choice list; the selected value is passed to onConfirm. */
    readonly choices?: readonly ConfirmChoice[];
    /** Value selected initially, when choices are present. */
    readonly choice?: string;
    onConfirm(value?: string): void;
    /** Optional explicit decline/scrim handler; Escape closes without answering. */
    onCancel?(): void;
}

/** Modal confirm/cancel card shared by every state-changing action that needs an explicit go-ahead. */
export class ConfirmDialog {
    private readonly host: HTMLElement;
    private scrim: HTMLElement | null = null;
    private previousFocus: HTMLElement | null = null;
    private readonly onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === "Escape" && this.scrim) {
            event.stopPropagation();
            this.close();
        }
    };

    constructor(host: HTMLElement) {
        this.host = host;
    }

    get isOpen(): boolean {
        return this.scrim !== null;
    }

    show(spec: ConfirmSpec): void {
        this.close();
        this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const choices = spec.choices ?? [];
        const text = resolveTexts({
            cancel: ["misc.common.cancel"],
            confirm: ["misc.common.confirm"],
        });
        const choiceRows = choices.map((choice) => {
            const hint = choice.hint
                ? trustedParts({ hint: html`<span class="confirm-choice-hint">${choice.hint}</span>` }).hint
                : "";
            return html`<label class="confirm-choice">
                <input type="radio" name="confirm-choice" value="${choice.value}" ${choice.value === spec.choice ? "checked" : ""} />
                <span class="confirm-choice-text">
                    <span class="confirm-choice-label">${choice.label}</span>
                    ${hint}
                </span>
            </label>`;
        }).join("");
        const choiceParts = trustedParts({ rows: choiceRows });
        const choicesHtml = choices.length
            ? html`<div class="confirm-choices" role="radiogroup" aria-label="${spec.title}">${choiceParts.rows}</div>`
            : "";
        const parts = trustedParts({ body: spec.body, choices: choicesHtml });
        const scrim = document.createElement("div");
        scrim.className = "confirm-scrim";
        renderUiView(scrim, {
            html: html`<div class="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
                <div class="confirm-head"><span id="confirm-title">${spec.title}</span></div>
                <div class="confirm-body">${parts.body}</div>
                ${parts.choices}
                <div class="confirm-actions">
                    <button type="button" class="btn" data-confirm-cancel>${spec.cancelLabel ?? text.cancel}</button>
                    <button type="button" class="btn ${spec.danger ? "btn-danger" : "btn-primary"}" data-confirm-ok>${spec.confirmLabel ?? text.confirm}</button>
                </div>
            </div>`,
        });
        scrim.addEventListener("click", (event) => {
            const target = event.target as HTMLElement;
            if (target === scrim || target.closest("[data-confirm-cancel]")) {
                if (this.close()) spec.onCancel?.();
            }
            else if (target.closest("[data-confirm-ok]")) {
                const selected = scrim.querySelector<HTMLInputElement>("input[name='confirm-choice']:checked")?.value;
                this.close();
                spec.onConfirm(selected);
            }
        });
        this.host.appendChild(scrim);
        this.scrim = scrim;
        document.addEventListener("keydown", this.onKeyDown);
        scrim.querySelector<HTMLButtonElement>("[data-confirm-ok]")?.focus({ preventScroll: true });
    }

    close(): boolean {
        if (!this.scrim) return false;
        document.removeEventListener("keydown", this.onKeyDown);
        this.scrim.remove();
        this.scrim = null;
        const focus = this.previousFocus;
        this.previousFocus = null;
        if (focus?.isConnected) focus.focus({ preventScroll: true });
        return true;
    }
}