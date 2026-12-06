import type { PreviewMode } from "../shared/protocol";
import type { TrackedHand } from "../tracking/handTracker";
import { paintHandPreview } from "./handPreview";

export const previewVideoWidth = 320;
export const previewVideoHeight = 240;
export const previewVideoFps = 15;
const background = "#170d0b";

export class PartnerPreviewSource {
  private canvas?: HTMLCanvasElement;
  private track?: MediaStreamTrack;
  private mode: PreviewMode = "off";
  private lastPaint = -Infinity;

  setMode(mode: PreviewMode): MediaStreamTrack | null {
    if (mode === "off") {
      this.stop();
      return null;
    }
    const changed = this.mode !== mode;
    this.mode = mode;
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.width = previewVideoWidth;
      this.canvas.height = previewVideoHeight;
    }
    if (changed || !this.track) this.blank();
    this.track ??= this.canvas.captureStream(previewVideoFps).getVideoTracks()[0];
    if (!this.track) throw new Error("Preview capture unavailable");
    return this.track;
  }

  draw(video: HTMLVideoElement, hands: readonly TrackedHand[], now: number) {
    if (!this.canvas || !this.track || this.mode === "off" || now - this.lastPaint < 1000 / previewVideoFps - 4) return;
    this.lastPaint = now;
    const c = this.canvas.getContext("2d")!;
    const { width, height } = this.canvas;
    c.fillStyle = background;
    c.fillRect(0, 0, width, height);
    const { videoWidth, videoHeight } = video;
    if (this.mode !== "hands" && video.readyState >= 2 && videoWidth > 0 && videoHeight > 0) {
      const scale = Math.max(width / videoWidth, height / videoHeight);
      const w = videoWidth * scale, h = videoHeight * scale;
      c.save();
      c.translate(width, 0);
      c.scale(-1, 1);
      c.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
      c.restore();
    }
    if (this.mode !== "camera") {
      paintHandPreview(c, hands, videoWidth, videoHeight, width, height);
    }
  }

  stop() {
    this.blank();
    this.track?.stop();
    this.track = undefined;
    this.mode = "off";
  }

  private blank() {
    this.lastPaint = -Infinity;
    const c = this.canvas?.getContext("2d");
    if (!c) return;
    c.fillStyle = background;
    c.fillRect(0, 0, previewVideoWidth, previewVideoHeight);
  }
}
