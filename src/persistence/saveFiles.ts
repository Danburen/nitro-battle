import { parseSaveFile } from "../game/save/validate.ts";
import type { SaveFileV1 } from "../game/save/types.ts";

/** Browser-side JSON file transport. The game domain never sees DOM APIs. */
export function saveFileName(file: SaveFileV1): string {
    return `nitro-battle-day${file.meta.day}-${file.meta.seed}.json`;
}

export function downloadSaveFile(file: SaveFileV1): void {
    const text = JSON.stringify(file, null, 2);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = saveFileName(file);
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function readSaveFile(file: File): Promise<SaveFileV1> {
    return parseSaveFile(await file.text());
}
