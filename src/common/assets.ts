/**
 * Absolute URL for a file in `public/assets/`.
 *
 * An `<img src>` or an inline style resolves relative URLs against the document, but a custom
 * property that an external stylesheet consumes (`--icon` / `--flag-emblem` -> `mask-image`) is
 * resolved against that stylesheet instead. With Vite's relative base (`./`) a sub-path deploy
 * like `/nitro-battle/` therefore requested `/nitro-battle/assets/assets/icons/…`, so every CSS
 * mask 404'd while the canvas (plain `<img>` sources) kept working. Resolving against
 * `document.baseURI` up front makes both paths identical, including `app://` inside Electron.
 *
 * Under Node (regression tests import the renderers directly) there is no document, so the
 * historical `./assets/…` literal is kept.
 */
export function assetUrl(path: string): string {
    const relative = `assets/${path.replace(/^\/+/, "")}`;
    if (typeof document === "undefined") return `./${relative}`;
    return new URL(relative, document.baseURI).href;
}
