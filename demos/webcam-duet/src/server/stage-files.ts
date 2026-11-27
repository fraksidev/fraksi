import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { RequestListener } from "node:http";
import { extname } from "node:path";

const dist = new URL("../../dist/", import.meta.url);
const types: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2"
};

export function productionHandler(): RequestListener {
  // Fail on startup if the app was not built.
  const index = readFileSync(new URL("index.html", dist));
  return async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const path = request.url?.split("?", 1)[0] ?? "";
    const reply = (body: Buffer | string, type: string, cache: string) => {
      response.writeHead(200, { "Content-Type": type, "Cache-Control": cache, "Content-Length": Buffer.byteLength(body) });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    if (path === "/health") return reply("ok\n", "text/plain; charset=utf-8", "no-store");
    if (path === "/") return reply(index, "text/html; charset=utf-8", "no-cache");

    const type = types[extname(path)];
    if (!/^\/assets\/[\w.-]+$/.test(path) || !type) {
      response.writeHead(404).end();
      return;
    }
    try {
      const asset = await readFile(new URL(path.slice(1), dist));
      reply(asset, type, "public, max-age=31536000, immutable");
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      response.writeHead(missing ? 404 : 500).end();
    }
  };
}
