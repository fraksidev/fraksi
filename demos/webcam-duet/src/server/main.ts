import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { duetSocket } from "../shared/paths.ts";
import { isClientMessage, type ServerMessage } from "../shared/protocol.ts";
import { AuthoritativeRoom } from "./room.ts";
import { PreviewSignaling } from "./preview-signaling.ts";
import { productionHandler } from "./stage-files.ts";

const production = process.argv.includes("--production");
const port = Number((production ? process.env.PORT : process.env.WEBCAM_DUET_WS_PORT) ?? (production ? 8080 : 8899));
const host = production ? "0.0.0.0" : (process.env.WEBCAM_DUET_WS_HOST ?? "0.0.0.0");
const origins = new Set((process.env.WEBCAM_DUET_ORIGINS ??
  `http://localhost:${port},http://127.0.0.1:${port}`).split(",").map(value => value.trim()));
const room = new AuthoritativeRoom();
const http = createServer(production ? productionHandler() : (_request, response) => {
  response.writeHead(404).end();
});
const sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
const partnerPreviews = process.env.WEBCAM_DUET_PARTNER_PREVIEWS !== "off";
const maxClients = 64;
const maxBufferedBytes = 256 * 1024;
const burst = 120;
const messagesPerSecond = 90;
const clients = new Map<WebSocket, { alive: boolean; tokens: number; refillAt: number }>();
const connectedById = new Map<string, WebSocket>();
const previews = new PreviewSignaling((id, message) => {
  const ws = connectedById.get(id);
  if (ws) respond(ws, message);
});

http.on("upgrade", (request, socket, head) => {
  const validPath = production ? request.url === duetSocket : request.url === "/ws" || request.url === "/";
  const reply = !validPath ? "404 Not Found"
    : production && !origins.has(request.headers.origin ?? "") ? "403 Forbidden"
    : clients.size >= maxClients ? "503 Service Unavailable"
    : undefined;
  if (reply) {
    socket.end(`HTTP/1.1 ${reply}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    return;
  }
  sockets.handleUpgrade(request, socket, head, ws => sockets.emit("connection", ws));
});

function send(ws: WebSocket, message: string) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > maxBufferedBytes) {
    ws.terminate();
    return;
  }
  ws.send(message);
}

function respond(ws: WebSocket, message: ServerMessage) {
  send(ws, JSON.stringify(message));
}

function broadcast() {
  const snapshot = JSON.stringify({ type: "scene.snapshot", scene: room.snapshot() } satisfies ServerMessage);
  for (const ws of clients.keys()) send(ws, snapshot);
}

sockets.on("connection", (ws) => {
  const clientId = randomUUID();
  const session = { alive: true, tokens: burst, refillAt: performance.now() };
  clients.set(ws, session);
  connectedById.set(clientId, ws);
  room.join(clientId);
  respond(ws, { type: "session.welcome", clientId, scene: room.snapshot(), partnerPreviews });
  broadcast();

  ws.on("error", () => ws.terminate());
  ws.on("pong", () => { session.alive = true; });
  ws.on("close", () => {
    clients.delete(ws);
    connectedById.delete(clientId);
    room.leave(clientId);
    previews.setPerformers(room.duetPerformers());
    broadcast();
  });
  ws.on("message", (data, binary) => {
    const now = performance.now();
    session.tokens = Math.min(burst, session.tokens + (now - session.refillAt) * messagesPerSecond / 1000);
    session.refillAt = now;
    if (session.tokens < 1) return void ws.close(1008, "Message rate exceeded");
    session.tokens--;
    if (binary) return void ws.close(1003, "Text required");

    const encoded = data.toString();
    let message: unknown;
    try { message = JSON.parse(encoded); } catch { message = null; }
    if (!isClientMessage(message)) return respond(ws, { type: "error", message: "Invalid message." });
    if (Buffer.byteLength(encoded) > 4096 && message.type !== "preview.signal") {
      return respond(ws, { type: "error", message: "Message too large." });
    }

    switch (message.type) {
      case "puppet.claim":
        if (room.claim(clientId, message.puppetId)) {
          respond(ws, { type: "puppet.claimed", puppetId: message.puppetId });
          previews.setPerformers(room.duetPerformers());
          broadcast();
        } else {
          respond(ws, { type: "claim.rejected", puppetId: message.puppetId, reason: "That puppet is already performing." });
        }
        break;
      case "puppets.claim-solo":
        if (room.claimSolo(clientId)) {
          respond(ws, { type: "solo.claimed" });
          previews.setPerformers(room.duetPerformers());
          broadcast();
        } else {
          respond(ws, { type: "claim.rejected", puppetId: "ember", reason: "Solo mode needs both puppets to be available." });
        }
        break;
      case "control.frame":
        if (room.apply(clientId, message.frame)) broadcast();
        break;
      case "scene.leave":
        room.release(clientId);
        previews.setPerformers(room.duetPerformers());
        respond(ws, { type: "scene.left" });
        broadcast();
        break;
      case "preview.consent":
      case "preview.signal":
        if (partnerPreviews) previews.receive(clientId, message);
        break;
    }
  });
});

const heartbeat = setInterval(() => {
  for (const [ws, session] of clients) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (!session.alive) {
      ws.terminate();
      continue;
    }
    session.alive = false;
    ws.ping();
  }
}, 25_000);
heartbeat.unref();

function shutdown() {
  clearInterval(heartbeat);
  for (const ws of clients.keys()) ws.close(1001, "Server restarting");
  http.close();
  setTimeout(() => {
    for (const ws of clients.keys()) ws.terminate();
  }, 1_000).unref();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

http.listen(port, host, () => {
  console.log(production
    ? `Webcam Duet stage and room listening on http://${host}:${port}`
    : `Webcam Duet room listening on ws://${host}:${port}`);
});
