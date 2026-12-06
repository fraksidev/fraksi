import { HandPreview } from "./handPreview";
import type { PreviewMode } from "../shared/protocol";
import type { TrackedHand } from "../tracking/handTracker";

const popupStyles = `
  :root { color-scheme: dark; background: #170d0b; color: #f9e9cd; font: 14px system-ui; }
  body { margin: 0; min-height: 100dvh; display: grid; grid-template-rows: minmax(0, 1fr) 42px; }
  .surface { position: relative; width: min(100vw, calc((100dvh - 42px) * var(--preview-aspect)));
    aspect-ratio: var(--preview-aspect); place-self: center; overflow: hidden; }
  .surface.audience { background: #d99a58; }
  .audience canvas { filter: grayscale(.8) sepia(.2) contrast(1.25); }
  video, canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  video { object-fit: cover; transform: scaleX(-1); }
  footer { display: flex; gap: 8px; align-items: center; justify-content: flex-end; padding: 0 8px; }
  button { font: inherit; padding: 4px 10px; cursor: pointer; }
`;

type PreviewOptions = { kind: "performer" } | { kind: "audience"; aspect: number };

interface PerformerPreview {
  video: HTMLVideoElement;
  hands: HandPreview;
  playButton: HTMLButtonElement;
}

interface PreviewPanel {
  window: Window;
  canvas: HTMLCanvasElement;
  performer?: PerformerPreview;
}

export class PreviewWindow {
  private panel?: PreviewPanel;

  constructor(private readonly onDock: () => void, private readonly options: PreviewOptions = { kind: "performer" }) {}

  get isOpen() {
    return !!this.panel && !this.panel.window.closed;
  }

  get canvas() {
    return this.isOpen ? this.panel?.canvas : undefined;
  }

  open(): boolean {
    if (this.panel && !this.panel.window.closed) {
      this.panel.window.focus();
      return true;
    }
    const audience = this.options.kind === "audience";
    const aspect = this.options.kind === "audience" ? this.options.aspect : 4 / 3;
    const popup = window.open("", "_blank", `popup,width=480,height=${Math.round(480 / aspect) + 42}`);
    if (!popup || popup.closed) return false;

    const doc = popup.document;
    doc.title = audience ? "Fraksi · Audience preview" : "Fraksi · Performer preview";
    doc.documentElement.lang = "en";
    doc.documentElement.style.setProperty("--preview-aspect", String(aspect));
    const style = doc.createElement("style");
    style.textContent = popupStyles;
    doc.head.append(style);

    const surface = doc.createElement("div");
    surface.className = audience ? "surface audience" : "surface";
    const canvas = doc.createElement("canvas");
    canvas.hidden = !audience;
    canvas.setAttribute("aria-label", audience ? "Audience-side mirrored preview" : "Mirrored hand tracking preview");
    const footer = doc.createElement("footer");
    const panel: PreviewPanel = { window: popup, canvas };
    if (!audience) {
      const video = doc.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.hidden = true;
      video.setAttribute("aria-label", "Mirrored camera preview");
      const playButton = doc.createElement("button");
      playButton.textContent = "Play preview";
      playButton.hidden = true;
      const performer = { video, hands: new HandPreview(canvas), playButton };
      panel.performer = performer;
      playButton.onclick = () => this.play(performer);
      surface.append(video);
      footer.append(playButton);
    }
    surface.append(canvas);
    const dockButton = doc.createElement("button");
    dockButton.textContent = audience ? "Dock audience" : "Dock preview";
    dockButton.onclick = () => this.dock();
    footer.append(dockButton);
    doc.body.append(surface, footer);

    this.panel = panel;
    popup.addEventListener("pagehide", () => {
      if (this.panel === panel) this.release(panel);
    }, { once: true });
    return true;
  }

  show(mode: Exclude<PreviewMode, "off">, stream: HTMLVideoElement["srcObject"]) {
    const panel = this.panel;
    if (!panel?.performer || panel.window.closed) return;
    const performer = panel.performer;
    panel.canvas.hidden = mode === "camera";
    performer.video.hidden = mode === "hands";
    performer.playButton.hidden = true;
    if (mode === "hands") {
      performer.video.srcObject = null;
    } else if (stream) {
      if (performer.video.srcObject !== stream) performer.video.srcObject = stream;
      this.play(performer);
    }
  }

  drawHands(hands: readonly TrackedHand[], videoWidth: number, videoHeight: number) {
    const panel = this.panel;
    if (panel && !panel.window.closed) panel.performer?.hands.draw(hands, videoWidth, videoHeight);
  }

  checkClosed() {
    if (this.panel?.window.closed) this.dock();
  }

  dock() {
    const panel = this.panel;
    if (!panel) return;
    this.release(panel);
    if (!panel.window.closed) panel.window.close();
  }

  private release(panel: PreviewPanel) {
    this.panel = undefined;
    // Detach only this display element. The stage still owns the stream.
    if (panel.performer) panel.performer.video.srcObject = null;
    this.onDock();
  }

  private play(performer: PerformerPreview) {
    performer.video.play().then(() => {
      performer.playButton.hidden = true;
    }, () => {
      if (this.panel?.performer === performer && !performer.video.hidden) performer.playButton.hidden = false;
    });
  }
}
