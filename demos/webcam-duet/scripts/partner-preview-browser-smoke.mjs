import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Run against disposable Vite and room servers, never the public room.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.DUET_QA_PLAYWRIGHT ?? "playwright-core");
const pageUrl = new URL(process.env.DUET_QA_URL ?? "http://127.0.0.1:15191/");
assert(["127.0.0.1", "localhost"].includes(pageUrl.hostname), "Use an isolated loopback room");
const roomPort = Number(process.env.DUET_QA_ROOM_PORT ?? 18899);
const roomPath = process.env.DUET_QA_ROOM_PATH ?? "/ws";
const browser = await chromium.launch({ channel: "chrome", headless: true });

const syntheticTracker = `
export class HandTracker {
  async start(video) {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext("2d");
    const draw = () => {
      ctx.fillStyle = "#fc007c"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#183328"; ctx.fillRect(Date.now() % 300 + 80, 40, 40, 180);
    };
    this.timer = setInterval(draw, 30);
    draw();
    this.stream = canvas.captureStream(25);
    video.srcObject = this.stream;
    await video.play();
  }
  detect() {
    return [{ handedness: "Left", landmarks: Array.from({length: 21}, (_, i) => ({
      x: .36 + (i % 5) * .055, y: .39 + Math.floor(i / 5) * .045,
      z: 0, visibility: 1
    })) }];
  }
  stop() { clearInterval(this.timer); this.stream?.getTracks().forEach(track => track.stop()); }
}`;

async function tab() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(({ port, path }) => {
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(url, ...rest) {
        const target = new URL(url);
        if (target.port === "8899") {
          target.port = String(port);
          target.pathname = path;
        }
        super(target, ...rest);
      }
    };
    const NativePeer = window.RTCPeerConnection;
    window.duetTestPeers = [];
    window.RTCPeerConnection = class extends NativePeer {
      constructor(...args) {
        super(...args);
        window.duetTestPeers.push(this);
      }
    };
  }, { port: roomPort, path: roomPath });
  // The app, gesture mapping, player and WebRTC are real; only camera and inference are synthetic.
  await context.route(/\/src\/tracking\/handTracker\.ts(?:\?|$)/, route => route.fulfill({
    contentType: "application/javascript", body: syntheticTracker
  }));
  const page = await context.newPage();
  let motionFrames = 0;
  page.on("websocket", socket => socket.on("framesent", ({ payload }) => {
    if (typeof payload === "string" && payload.includes('"type":"control.frame"')) motionFrames++;
  }));
  await page.goto(pageUrl.href);
  await page.locator(".status.online").waitFor();
  return Object.assign(page, { motionFrames: () => motionFrames });
}

const button = (page, action) => page.locator(`[data-action="${action}"]`);
const partnerVideo = ".partner-preview video";
async function pixels(page, mode) {
  await page.waitForFunction(({ selector, mode }) => {
    const video = document.querySelector(selector);
    if (!video || video.hidden || video.readyState < 2 ||
        video.videoWidth !== 320 || video.videoHeight !== 240 ||
        video.srcObject?.getAudioTracks().length !== 0) return false;
    const c = document.createElement("canvas");
    c.width = 320; c.height = 240;
    const ctx = c.getContext("2d");
    ctx.drawImage(video, 0, 0);
    const [r,g,b] = ctx.getImageData(3, 3, 1, 1).data;
    const cameraPixel = r > 170 && g < 65 && b > 55;
    if (mode === "hands" ? r > 65 || g > 65 || b > 65 : !cameraPixel) return false;
    const center = ctx.getImageData(85, 75, 145, 85).data;
    let hasOverlay = false;
    for (let i = 0; i < center.length; i += 4) {
      if (center[i] > 115 && center[i + 1] > 85) { hasOverlay = true; break; }
    }
    return hasOverlay === (mode !== "camera");
  }, { selector: partnerVideo, mode }, { timeout: 22_000 });
}

async function visibleComposite(page, surface) {
  await page.waitForFunction(surface => {
    const video = document.querySelector(`${surface} > video`);
    const canvas = document.querySelector(`${surface} > canvas`);
    if (!video || !canvas || video.readyState < 2 ||
        ![video, canvas].every(layer => getComputedStyle(layer).visibility === "visible" && !layer.hidden)) return false;
    return canvas.getContext("2d").getImageData(Math.floor(canvas.width * .69), Math.floor(canvas.height * .39), 1, 1).data[3] > 0;
  }, surface);
  const screenshot = await page.locator(surface).screenshot();
  const [camera, wrist] = await page.evaluate(async src => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const rgba = (x, y) => Array.from(ctx.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data);
    return [rgba(.10, .10), rgba(.69, .39)];
  }, screenshot.toString("base64"));
  assert(camera[0] > 180 && camera[1] < 65 && camera[2] > 65, "visible camera behind overlay");
  assert(wrist[0] > 180 && wrist[1] > 105 && wrist[2] > 80, "visible wrist dot over the camera");
}

try {
  const [one, two, viewer] = await Promise.all([tab(), tab(), tab()]);
  await one.locator('[data-id="ember"]').click();
  await two.locator('[data-id="tide"]').click();
  await button(viewer, "viewer").click();
  await Promise.all([button(one, "camera").click(), button(two, "camera").click()]);
  await Promise.all([one.locator(".preview:not(.hidden)").waitFor(), two.locator(".preview:not(.hidden)").waitFor()]);
  await button(one, "share-preview").click();
  await one.getByText("Waiting for partner to opt in…", { exact: true }).waitFor();
  assert.equal(await viewer.locator(partnerVideo).evaluate(video => video.srcObject), null);
  assert.equal(await button(viewer, "share-preview").isVisible(), false);
  await button(two, "share-preview").click();
  await Promise.all([pixels(one, "camera"), pixels(two, "camera")]);
  assert.equal(await viewer.evaluate(() => window.duetTestPeers.length), 0);
  const before = one.motionFrames();
  await button(one, "preview").click();
  await pixels(two, "hands");
  await pixels(one, "camera");
  await button(one, "preview").click();
  assert.equal(await button(one, "preview").textContent(), "Preview: All");
  await pixels(two, "all");
  await visibleComposite(one, ".preview");
  const [popup] = await Promise.all([one.waitForEvent("popup"), button(one, "popout").click()]);
  await visibleComposite(popup, ".surface");
  await popup.getByRole("button", { name: "Dock preview" }).click();
  await one.locator(".preview:not(.hidden)").waitFor();
  await button(one, "preview").click();
  await two.getByText("Partner preview is off.", { exact: true }).waitFor();
  assert.equal(await two.locator(partnerVideo).evaluate(video => video.srcObject), null);
  await one.waitForFunction(() => window.duetTestPeers[0]?.getSenders().every(sender => !sender.track));
  await pixels(one, "camera");
  await button(one, "preview").click();
  await pixels(two, "camera");
  assert(one.motionFrames() > before, "Puppet motion must keep sending during preview sharing");

  await button(one, "leave").click();
  await two.locator(".partner-preview").waitFor({ state: "hidden" });
  assert.equal(await two.locator(partnerVideo).evaluate(video => video.srcObject), null);
  await button(viewer, "leave").click();
  await viewer.locator('[data-id="ember"]').click();
  await button(viewer, "share-preview").waitFor();
  assert.equal(await button(two, "share-preview").getAttribute("aria-pressed"), "false");
  await button(viewer, "share-preview").click();
  await viewer.getByText("Waiting for partner to opt in…", { exact: true }).waitFor();
  assert.equal(await viewer.locator(partnerVideo).evaluate(video => video.srcObject), null);
  console.log("Partner preview browser smoke passed: mutual opt-in, silent 320×240 video both ways, Hands without camera pixels, All (inline, pop-out, and remote), Off, restart, viewer isolation, and handoff.");
} finally {
  await browser.close();
}
