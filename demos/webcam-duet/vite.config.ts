import { defineConfig } from "vite";
import { duetBase, duetSocket } from "./src/shared/paths.ts";

export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? duetBase : "/",
  server: { port: 5191, strictPort: true },
  preview: {
    proxy: { [duetSocket]: { target: "ws://127.0.0.1:8899", ws: true, rewrite: () => "/ws" } }
  }
}));
