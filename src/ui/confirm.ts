import { t } from "../i18n/index.ts";
import { escapeHtml, setGameHtml } from "./text.ts";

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
        const choicesHtml = choices.length
            ? `<div class="confirm-choices" role="radiogroup" aria-label="${escapeHtml(spec.title)}">
                ${choices.map((choice) => `<label class="confirm-choice">
                    <input type="radio" name="confirm-choice" value="${escapeHtml(choice.value)}" ${choice.value === spec.choice ? "checked" : ""} />
                    <span class="confirm-choice-text">
                        <span class="confirm-choice-label">${escapeHtml(choice.label)}</span>
                        ${choice.hint ? `<span class="confirm-choice-hint">${choice.hint}</span>` : ""}
                    </span>
                </label>`).join("")}
            </div>`
            : "";
        const scrim = document.createElement("div");
        scrim.className = "confirm-scrim";
        setGameHtml(scrim, `<div class="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
            <div class="confirm-head"><span id="confirm-title">${escapeHtml(spec.title)}</span></div>
            <div class="confirm-body">${spec.body}</div>
            ${choicesHtml}
            <div class="confirm-actions">
                <button type="button" class="btn" data-confirm-cancel>${escapeHtml(spec.cancelLabel ?? t("misc.common.cancel"))}</button>
                <button type="button" class="btn ${spec.danger ? "btn-danger" : "btn-primary"}" data-confirm-ok>${escapeHtml(spec.confirmLabel ?? t("misc.common.confirm"))}</button>
            </div>
        </div>`);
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