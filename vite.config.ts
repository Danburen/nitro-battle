import { defineConfig } from "vite";

const base = process.env.VITE_BASE?.trim() || "./";

export default defineConfig({
    base,
    server: {
        port: 5173,
        host: "127.0.0.1",
    },
});
