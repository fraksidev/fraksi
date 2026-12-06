import { HandLandmarker } from "@mediapipe/tasks-vision";
import type { TrackedHand } from "../tracking/handTracker";

const fingertips = new Set([4, 8, 12, 16, 20]);

export class HandPreview {
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  draw(hands: readonly TrackedHand[], videoWidth: number, videoHeight: number) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = this.canvas.ownerDocument?.defaultView?.devicePixelRatio || devicePixelRatio || 1;
    const density = Math.min(2, dpr, 1280 / rect.width, 960 / rect.height);
    const width = Math.max(1, Math.round(rect.width * density));
    const height = Math.max(1, Math.round(rect.height * density));
    if (width !== this.canvas.width || height !== this.canvas.height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.ctx.clearRect(0, 0, width, height);
    paintHandPreview(this.ctx, hands, videoWidth, videoHeight, width, height, density);
  }
}

/** The drawable is shared by inline, pop-out, and the optional silent preview. */
export function paintHandPreview(
  c: CanvasRenderingContext2D, hands: readonly TrackedHand[],
  videoWidth: number, videoHeight: number, width: number, height: number, density = 1
) {
  if (videoWidth <= 0 || videoHeight <= 0) return;

  // Match the mirrored video preview's object-fit: cover framing.
  const scale = Math.max(width / videoWidth, height / videoHeight);
  const imageWidth = videoWidth * scale;
  const imageHeight = videoHeight * scale;
  const left = (width - imageWidth) / 2;
  const top = (height - imageHeight) / 2;
  c.lineCap = "round";
  c.lineWidth = 1.5 * density;

  for (const hand of hands) {
    const points = hand.landmarks.map(({ x, y }) =>
      Number.isFinite(x) && Number.isFinite(y)
        ? { x: left + (1 - x) * imageWidth, y: top + y * imageHeight }
        : undefined);
    const color = hand.handedness.toLowerCase() === "left" ? "#f4ab75" : "#8ed7c2";
    c.strokeStyle = color;
    c.fillStyle = color;
    c.beginPath();
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      const from = points[start];
      const to = points[end];
      if (!from || !to) continue;
      c.moveTo(from.x, from.y);
      c.lineTo(to.x, to.y);
    }
    c.stroke();

    points.forEach((point, index) => {
      if (!point) return;
      c.beginPath();
      c.arc(point.x, point.y, (fingertips.has(index) ? 3.5 : 2.3) * density, 0, Math.PI * 2);
      c.fill();
    });
  }
}
