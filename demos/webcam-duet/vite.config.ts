import { defineConfig } from "vite";

export default defineConfig({
  server: { port: 5191, strictPort: true },
  preview: { proxy: { "/ws": { target: "ws://127.0.0.1:8899", ws: true } } }
});
