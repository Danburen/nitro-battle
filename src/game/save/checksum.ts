/** Small corruption check for exported save files. Not a security signature. */
export function payloadChecksum(payload: unknown): string {
    const text = JSON.stringify(payload);
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
}
