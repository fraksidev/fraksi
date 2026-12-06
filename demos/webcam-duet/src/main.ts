import "./style.css";
import { RoomClient } from "./network/client";
import { PartnerPreview, type PartnerPreviewState } from "./network/partnerPreview";
import { HandTracker, type TrackedHand } from "./tracking/handTracker";
import { HandMapper, type TrackingLossMode } from "./control/handMapper";
import { StageRenderer, type StageView } from "./render/stage";
import { audienceOpening } from "./render/stageLayout";
import { HandPreview } from "./render/handPreview";
import { PreviewWindow } from "./render/previewWindow";
import { PartnerPreviewSource } from "./render/partnerPreviewSource";
import { PUPPET_IDS, type PreviewMode, type PuppetId, type ServerMessage } from "./shared/protocol";

const app = document.querySelector<HTMLDivElement>("#app")!;
const popoutIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M14 4h6v6m0-6-9 9m0-7H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>
</svg>`;
app.innerHTML = `
  <section class="stage" data-view="backstage">
    <div class="screen-light" aria-hidden="true"></div>
    <canvas aria-label="The shared shadow-puppet stage"></canvas>
    <header class="topbar">
      <span class="brand">Fraksi · Webcam Duet</span>
      <span class="status"><i></i><span>Connecting…</span></span>
    </header>
    <div class="audience-preview hidden">
      <canvas aria-label="Audience-side mirrored preview"></canvas><span>Audience side</span>
      <button type="button" class="preview-popout" data-action="popout-audience" aria-label="Pop out audience preview" title="Pop out audience preview">${popoutIcon}</button>
    </div>
    <div class="preview hidden" data-mode="camera">
      <video muted playsinline aria-label="Mirrored camera preview"></video>
      <canvas aria-label="Mirrored hand tracking preview"></canvas>
      <button type="button" class="preview-popout" data-action="popout" aria-label="Pop out camera or hand preview" title="Pop out camera or hand preview">${popoutIcon}</button>
    </div>
    <div class="partner-preview" data-performer hidden>
      <video autoplay muted playsinline aria-label="Your partner's silent preview" hidden></video>
      <span class="partner-label">Partner</span>
      <p class="partner-status" role="status"></p>
    </div>
    <div class="controls" id="stage-controls">
      <button data-performer data-action="camera">Start camera</button>
      <button data-performer data-action="calibrate">Recalibrate</button>
      <button data-performer data-action="tracking-loss">Tracking loss: Return home</button>
      <button data-performer data-action="rods">Rods: front</button>
      <button data-performer data-action="audience">Audience view</button>
      <button data-performer data-action="reveal">Reveal</button>
      <button data-performer data-action="preview">Preview: camera</button>
      <button data-performer data-action="share-preview" aria-pressed="false" hidden>Share preview</button>
      <button data-action="fullscreen">Fullscreen</button>
      <button data-action="hide" aria-controls="stage-controls" title="Hide UI (U)">Hide UI</button>
      <button data-action="leave">Leave</button>
    </div>
    <button class="restore-ui" data-action="show" aria-controls="stage-controls" title="Show UI (U)" hidden>Show UI</button>
    <div class="toast"></div>
    <div class="join">
      <div class="card">
        <span class="eyebrow">A shared lamp-lit stage</span>
        <h1>Choose your shadow.</h1>
        <p>Move together from separate webcams. The first two guests perform; everyone else has the best seat in the house.</p>
        <div class="choices">
          <button class="choice" data-id="ember"><strong>Ember</strong><span>Warm red · Performer 1</span></button>
          <button class="choice" data-id="tide"><strong>Tide</strong><span>Blue green · Performer 2</span></button>
        </div>
        <div class="mode-row">
          <button data-action="solo">Solo · both hands</button>
          <button data-action="viewer">Enter as viewer</button>
        </div>
        <div class="help">Solo maps your left hand to Ember and right hand to Tide. R toggles reveal · U toggles stage controls</div>
      </div>
    </div>
  </section>`;
const stage=app.querySelector<HTMLElement>(".stage")!, canvas=app.querySelector<HTMLCanvasElement>(".stage>canvas")!, audiencePreview=app.querySelector<HTMLElement>(".audience-preview")!,audienceCanvas=audiencePreview.querySelector<HTMLCanvasElement>("canvas")!, video=app.querySelector<HTMLVideoElement>("video")!, join=app.querySelector<HTMLElement>(".join")!, status=app.querySelector<HTMLElement>(".status")!, toast=app.querySelector<HTMLElement>(".toast")!;
const screenLight = app.querySelector<HTMLElement>(".screen-light")!;
const audienceAspect = audienceOpening.width / audienceOpening.height;
stage.style.setProperty("--audience-ratio", String(audienceAspect));
const audienceButton = app.querySelector<HTMLButtonElement>("[data-action=audience]")!;
const popoutAudienceButton = app.querySelector<HTMLButtonElement>("[data-action=popout-audience]")!;
const audienceWindow = new PreviewWindow(updateAudiencePreview, { kind: "audience", aspect: audienceAspect });
const preview = app.querySelector<HTMLElement>(".preview")!;
const previewButton = app.querySelector<HTMLButtonElement>("[data-action=preview]")!;
const popoutButton = app.querySelector<HTMLButtonElement>("[data-action=popout]")!;
const handPreview = new HandPreview(preview.querySelector<HTMLCanvasElement>("canvas")!);
const previewWindow = new PreviewWindow(updatePreview);
const room=new RoomClient(), renderer=new StageRenderer(canvas,screenLight), tracker=new HandTracker(), mappers:Record<PuppetId,HandMapper>={ember:new HandMapper(),tide:new HandMapper()};
const shareButton = app.querySelector<HTMLButtonElement>("[data-action=share-preview]")!;
const partnerPanel = app.querySelector<HTMLElement>(".partner-preview")!;
const partnerVideo = partnerPanel.querySelector("video")!;
const partnerLabel = partnerPanel.querySelector<HTMLElement>(".partner-label")!;
const partnerStatus = partnerPanel.querySelector<HTMLElement>(".partner-status")!;
const previewSource = new PartnerPreviewSource();
const partnerPreview = new PartnerPreview(previewSource, message => room.send(message), updatePartnerPanel);
let partnerPreviews = false;
const hideUi = app.querySelector<HTMLButtonElement>("[data-action=hide]")!;
const showUi = app.querySelector<HTMLButtonElement>("[data-action=show]")!;
const leave = app.querySelector<HTMLButtonElement>("[data-action=leave]")!;
let puppetId:PuppetId|undefined, soloMode=false, hands:TrackedHand[]=[], camera=false;
let trackingLoss: TrackingLossMode = "return-home";
let previewMode: PreviewMode = "camera";
let audienceVisible = false;
const lastSend:Record<PuppetId,number>={ember:0,tide:0};
const sentFrameTime: Record<PuppetId, number> = { ember: -1, tide: -1 };
const wsProtocol = location.protocol === "https:" ? "wss:" : "ws:";
const wsHost = import.meta.env.DEV ? `${location.hostname}:8899` : location.host;
room.connect(`${wsProtocol}//${wsHost}${import.meta.env.BASE_URL}ws`);
renderer.draw();
const say=(text:string)=>{toast.textContent=text;toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),1800)};
room.addEventListener("status", () => {
  status.classList.toggle("online", room.connected);
  status.querySelector("span")!.textContent = room.connected ? "Connected · viewer" : "Reconnecting…";
  if (!room.connected) partnerPreview.close();
  if (!room.connected && (puppetId || soloMode)) {
    dockPreviews();
    puppetId = undefined;
    soloMode = false;
    join.classList.remove("hidden");
    say("Connection lost. Choose a puppet again once reconnected.");
  }
});
function beginPerformance(id: PuppetId) {
  const turned = room.scene?.puppets[id].frame.gestures.headTurned === true;
  mappers[id].beginPerformance(turned);
}

function dockPreviews() {
  previewWindow.dock();
  audienceWindow.dock();
}

function setView(view: StageView) {
  if (view === "audience") {
    partnerPreview.close();
    dockPreviews();
  }
  renderer.view = view;
  stage.dataset.view = view;
  canvas.setAttribute("aria-label", view === "audience" ? "Audience shadow screen" : "Backstage shadow-puppet stage");
  leave.textContent = view === "audience" ? "Back to lobby" : "Leave";
}

room.addEventListener("message", event => {
  const message = (event as CustomEvent<ServerMessage>).detail;
  switch (message.type) {
    case "session.welcome":
    case "scene.snapshot":
      if (message.type === "session.welcome") partnerPreviews = message.partnerPreviews === true;
      updatePartnerAvailability();
      renderer.update(message.scene);
      for (const id of PUPPET_IDS) {
        const button = join.querySelector<HTMLButtonElement>(`[data-id=${id}]`)!;
        const owner = message.scene.puppets[id].ownerId;
        button.disabled = !!owner && owner !== room.clientId;
        button.querySelector("span")!.textContent = owner ? "Currently performing" : "Available";
      }
      join.querySelector<HTMLButtonElement>("[data-action=solo]")!.disabled =
        PUPPET_IDS.some(id => !!message.scene.puppets[id].ownerId);
      status.querySelector("span")!.textContent =
        `${room.connected ? "Connected" : "Offline"} · ${soloMode ? "solo" : puppetId ?? "viewer"} · ${message.scene.audience} here`;
      break;
    case "puppet.claimed":
      puppetId = message.puppetId;
      soloMode = false;
      beginPerformance(puppetId);
      updatePartnerAvailability();
      setView("backstage");
      join.classList.add("hidden");
      say(`You are performing ${puppetId}.`);
      break;
    case "solo.claimed":
      soloMode = true;
      puppetId = undefined;
      updatePartnerAvailability();
      for (const id of PUPPET_IDS) beginPerformance(id);
      setView("backstage");
      join.classList.add("hidden");
      say("Solo mode: left hand Ember, right hand Tide.");
      break;
    case "claim.rejected":
      say(message.reason);
      break;
    case "preview.paired":
    case "preview.ended":
    case "preview.signal":
      partnerPreview.receive(message);
      break;
  }
});

function updatePartnerAvailability() {
  const scene = room.scene;
  const allowed = partnerPreviews && !soloMode && puppetId && scene?.puppets[puppetId].ownerId === room.clientId;
  const other = puppetId === "ember" ? "tide" : "ember";
  partnerPreview.setPartner(allowed ? scene?.puppets[other].ownerId ?? undefined : undefined);
}

function updatePartnerPanel(state: PartnerPreviewState) {
  shareButton.hidden = !state.available;
  shareButton.setAttribute("aria-pressed", String(state.enabled));
  shareButton.textContent = state.enabled ? "Stop sharing" : "Share preview";
  const stream = state.stream ?? null;
  if (partnerVideo.srcObject !== stream) {
    partnerVideo.srcObject = stream;
    if (stream) void partnerVideo.play().catch(() => {});
  }
  partnerPanel.hidden = !state.enabled && !state.problem;
  partnerVideo.hidden = !stream;
  partnerLabel.textContent = state.mode === "off" ? "Partner" : `Partner · ${state.mode}`;
  partnerStatus.textContent = stream ? "" : state.message;
  partnerStatus.hidden = !!stream;
}
shareButton.onclick = () => partnerPreview.toggle();
join.querySelectorAll<HTMLButtonElement>(".choice").forEach((b)=>b.onclick=()=>room.claim(b.dataset.id as PuppetId));
app.querySelector<HTMLButtonElement>("[data-action=viewer]")!.onclick = () => {
  setView("audience");
  join.classList.add("hidden");
};
app.querySelector<HTMLButtonElement>("[data-action=solo]")!.onclick=()=>room.claimSolo();
app.querySelector<HTMLButtonElement>("[data-action=camera]")!.onclick=async()=>{try{await tracker.start(video);camera=true;updatePreview();say("Camera ready. Hold one or two hands in view.");}catch{say("Camera unavailable. Check your browser camera permissions and try again.");}};
app.querySelector<HTMLButtonElement>("[data-action=calibrate]")!.onclick=()=>{if(soloMode){mappers.ember.recalibrate(handFor("Left")?.landmarks);mappers.tide.recalibrate(handFor("Right")?.landmarks);}else if(puppetId)mappers[puppetId].recalibrate(hands[0]?.landmarks);say("Depth and lean recalibrated")};
app.querySelector<HTMLButtonElement>("[data-action=tracking-loss]")!.onclick = event => {
  trackingLoss = trackingLoss === "return-home" ? "hold-pose" : "return-home";
  (event.currentTarget as HTMLButtonElement).textContent =
    trackingLoss === "hold-pose" ? "Tracking loss: Hold pose" : "Tracking loss: Return home";
};
app.querySelector<HTMLButtonElement>("[data-action=rods]")!.onclick = event => {
  renderer.rodLayer = renderer.rodLayer === "front" ? "back" : "front";
  (event.currentTarget as HTMLButtonElement).textContent = `Rods: ${renderer.rodLayer}`;
};
function updateAudiencePreview() {
  const popupCanvas = audienceWindow.canvas;
  audiencePreview.classList.toggle("hidden", !audienceVisible || !!popupCanvas);
  renderer.setAudienceCanvas(audienceVisible ? (popupCanvas ?? audienceCanvas) : undefined);
  audienceButton.textContent = audienceVisible ? "Hide audience" : "Audience view";
}
audienceButton.onclick = () => {
  audienceVisible = !audienceVisible;
  if (!audienceVisible && audienceWindow.isOpen) audienceWindow.dock();
  else updateAudiencePreview();
};
popoutAudienceButton.onclick = () => {
  if (audienceWindow.open()) {
    updateAudiencePreview();
  } else {
    say("Allow pop-ups for this page to open the audience preview in a separate window.");
  }
};
app.querySelector<HTMLButtonElement>("[data-action=reveal]")!.onclick=()=>renderer.reveal=!renderer.reveal;
function updatePreview() {
  const poppedOut = previewWindow.isOpen;
  preview.dataset.mode = previewMode;
  preview.classList.toggle("hidden", !camera || previewMode === "off" || poppedOut);
  previewButton.textContent = previewMode === "all" ? "Preview: All" : `Preview: ${previewMode}`;
  if (poppedOut && previewMode !== "off") previewWindow.show(previewMode, video.srcObject);
  partnerPreview.setMode(camera ? previewMode : "off");
}
previewButton.onclick = () => {
  const next: Record<PreviewMode, PreviewMode> = { camera: "hands", hands: "all", all: "off", off: "camera" };
  previewMode = next[previewMode];
  if (previewMode === "off" && previewWindow.isOpen) previewWindow.dock();
  else updatePreview();
};
popoutButton.onclick = () => {
  if (previewWindow.open()) {
    updatePreview();
  } else {
    say("Allow pop-ups for this page to open the camera or hand preview in a separate window.");
  }
};
app.querySelector<HTMLButtonElement>("[data-action=fullscreen]")!.onclick=()=>document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen();
function setUiHidden(hidden: boolean) {
  stage.classList.toggle("ui-hidden", hidden);
  renderer.showGuides = !hidden;
  showUi.hidden = !hidden;
}
hideUi.onclick = () => {
  setUiHidden(true);
  showUi.focus();
};
showUi.onclick = () => {
  setUiHidden(false);
  hideUi.focus();
};
leave.onclick = () => {
  partnerPreview.close();
  if (soloMode || puppetId) room.leave();
  dockPreviews();
  puppetId = undefined;
  soloMode = false;
  setView("backstage");
  join.classList.remove("hidden");
};
addEventListener("keydown", event => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key.toLowerCase() === "r") renderer.reveal = !renderer.reveal;
  if (event.key.toLowerCase() === "u") {
    const hidden = !stage.classList.contains("ui-hidden");
    const focused = document.activeElement;
    setUiHidden(hidden);
    if (hidden && focused?.closest(".controls")) showUi.focus();
    if (!hidden && focused === showUi) hideUi.focus();
  }
});
function handFor(label:"Left"|"Right"){return hands.find(hand=>hand.handedness.toLowerCase()===label.toLowerCase())}
function perform(id: PuppetId, hand: TrackedHand | undefined, now: number) {
  const mapper = mappers[id];
  const frame = hand ? mapper.map(hand.landmarks, room.clientId, id, now) : mapper.duringLoss(now, trackingLoss);
  if (!frame) return;
  if (room.scene) {
    room.scene.puppets[id].frame = frame;
    renderer.update(room.scene);
  }
  // Flush the last tracked frame if needed, then leave the held pose on the server.
  if (frame.timestamp > sentFrameTime[id] && now - lastSend[id] >= 33) {
    if (room.send({ type: "control.frame", frame })) sentFrameTime[id] = frame.timestamp;
    lastSend[id] = now;
  }
}
function tick(now: number) {
  previewWindow.checkClosed();
  audienceWindow.checkClosed();
  if (room.clientId && camera && (soloMode || puppetId)) {
    hands = tracker.detect(video, now);
    if (soloMode) {
      perform("ember", handFor("Left"), now);
      perform("tide", handFor("Right"), now);
    } else if (puppetId) {
      perform(puppetId, hands[0], now);
    }
    if (previewMode === "hands" || previewMode === "all") {
      if (previewWindow.isOpen) previewWindow.drawHands(hands, video.videoWidth, video.videoHeight);
      else handPreview.draw(hands, video.videoWidth, video.videoHeight);
    }
    // Tracking and control frames take precedence over the optional video copy.
    try { previewSource.draw(video, hands, now); } catch { partnerPreview.captureFailed(); }
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
addEventListener("beforeunload", () => {
  partnerPreview.close();
  dockPreviews();
  tracker.stop();
});
addEventListener("pagehide", () => partnerPreview.close());
