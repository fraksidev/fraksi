import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";

const url = new URL(process.env.WEBCAM_DUET_TEST_WS_URL ?? "ws://127.0.0.1:8899");
const origin = url.origin.replace(/^ws/, "http");
const sessions = [];

async function waitFor(session, predicate, label) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const match = session.messages.find(predicate);
    if (match) return match;
    if (session.error) throw session.error;
    await delay(15);
  }
  throw new Error(`Timed out: ${label}`);
}

async function connect() {
  const ws = new WebSocket(url, { origin, handshakeTimeout: 5_000 });
  const session = { ws, clientId: "", messages: [] };
  sessions.push(session);
  ws.on("error", error => { session.error = error; });
  ws.on("message", data => session.messages.push(JSON.parse(data.toString())));
  const welcome = await waitFor(session, m => m.type === "session.welcome", "session welcome");
  session.clientId = welcome.clientId;
  return session;
}

const send = (session, message) => session.ws.send(JSON.stringify(message));
function scene(session, predicate, label) {
  return waitFor(session, m => m.type === "scene.snapshot" && predicate(m.scene), label);
}
function control(session, puppetId, x, headTurned = false) {
  send(session, {
    type: "control.frame",
    frame: {
      performerId: session.clientId, puppetId, timestamp: performance.now(),
      body: { x, y: .44, rotation: .2, depth: .7 },
      handles: { leftArm: { x: .55, y: .42 }, rightArm: { x: .81, y: .38 } },
      gestures: { headTurned }
    }
  });
}

try {
  const [one, two, viewer, otherViewer] = await Promise.all([connect(), connect(), connect(), connect()]);
  await scene(viewer, s => s.audience === 4, "all four sessions");
  send(one, { type: "puppets.claim-solo" });
  await waitFor(one, m => m.type === "solo.claimed", "solo claim");
  control(one, "ember", .07, true);
  control(one, "tide", .41);
  await scene(viewer, s => s.puppets.ember.frame.body.x === .07 &&
    s.puppets.tide.frame.body.x === .41 && s.puppets.ember.frame.gestures.headTurned === true &&
    s.puppets.tide.frame.gestures.headTurned === false, "viewer sees both solo puppets and independent head turns");
  send(one, { type: "scene.leave" });
  await scene(viewer, s => s.audience === 4 && s.puppets.ember.ownerId === null &&
    s.puppets.tide.ownerId === null && s.puppets.ember.frame.body.x === .07, "solo release retains the offstage pose and audience");

  send(one, { type: "puppet.claim", puppetId: "ember" });
  await waitFor(one, m => m.type === "puppet.claimed" && m.puppetId === "ember", "performer 1 claim");
  send(two, { type: "puppet.claim", puppetId: "tide" });
  await waitFor(two, m => m.type === "puppet.claimed" && m.puppetId === "tide", "performer 2 claim");
  send(viewer, { type: "puppet.claim", puppetId: "ember" });
  await waitFor(viewer, m => m.type === "claim.rejected", "occupied puppet claim rejected");
  control(one, "ember", .77, true);
  control(two, "tide", .52, true);
  for (const session of [viewer, otherViewer]) {
    await scene(session, s => s.puppets.ember.frame.body.x === .77 &&
      s.puppets.tide.frame.body.x === .52, "both viewers receive both poses");
  }

  const late = await connect();
  const welcome = late.messages.find(m => m.type === "session.welcome");
  assert.equal(welcome.scene.puppets.ember.frame.body.x, .77);
  assert.equal(welcome.scene.puppets.tide.frame.body.x, .52);
  assert.equal(welcome.scene.puppets.tide.frame.gestures.headTurned, true);
  one.ws.terminate();
  await scene(viewer, s => s.puppets.ember.ownerId === null && s.puppets.tide.ownerId === two.clientId &&
    s.puppets.ember.frame.body.x === .77, "disconnect releases only its puppet");
  send(viewer, { type: "puppet.claim", puppetId: "ember" });
  await scene(otherViewer, s => s.puppets.ember.ownerId === viewer.clientId &&
    s.puppets.ember.frame.body.x === .77 && s.puppets.ember.frame.gestures.headTurned === true,
    "handoff retains pose and head facing");
  console.log("Room smoke passed: solo, duet, two viewers, late join, disconnect, and handoff.");
} finally {
  await Promise.all(sessions.map(({ ws }) => {
    if (ws.readyState === WebSocket.CLOSED) return;
    const closed = once(ws, "close").catch(() => {});
    ws.terminate();
    return closed;
  }));
}
