import { afterEach, expect, it, vi } from "vitest";
import { StageRenderer, type StageView } from "../src/render/stage";
import { audienceOpening, backstage, fitView, stageX } from "../src/render/stageLayout";
import { AuthoritativeRoom } from "../src/server/room";
import { normalizeFrame, restFrame } from "../src/control/normalize";
import { PUPPETS } from "../src/rig/puppetManifest";

function recordCanvas() {
  const strokes: { color: string; points: number[][] }[] = [];
  const clips: number[][] = [];
  const guides: number[][] = [];
  const translations: number[][] = [];
  const scales: number[][] = [];
  const labels: string[] = [];
  let points: number[][] = [];
  const ctx = {
    strokeStyle: "",
    beginPath() { points = []; },
    moveTo(x: number, y: number) { points.push([x, y]); },
    lineTo(x: number, y: number) { points.push([x, y]); },
    stroke() { strokes.push({ color: this.strokeStyle, points }); },
    rect(...values: number[]) { points.push(values); },
    clip() { clips.push(...points); },
    strokeRect(...values: number[]) { guides.push(values); },
    translate(...values: number[]) { translations.push(values); },
    scale(...values: number[]) { scales.push(values); },
    clearRect() {}, save() {}, rotate() {}, arc() {},
    fill() {}, quadraticCurveTo() {}, closePath() {}, restore() {},
    fillText(label: string) { labels.push(label); }
  };
  const canvas = {
    width: 960,
    height: 640,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 960, height: 640 })
  } as unknown as HTMLCanvasElement;
  return { canvas, strokes, clips, guides, scales, translations, labels };
}

function recordFrame(layer: "front" | "back", view: StageView = "backstage") {
  const drawing = recordCanvas();
  let now = 0;
  vi.stubGlobal("performance", { now: () => now });
  const renderer = new StageRenderer(drawing.canvas);
  renderer.rodLayer = layer;
  renderer.view = view;

  const room = new AuthoritativeRoom();
  room.join("performer");
  room.claim("performer", "ember");
  const frame = restFrame("ember", "performer");
  frame.body.x += .12;
  frame.handles.leftArm.y -= .6;
  room.apply("performer", frame);
  now = 16;
  renderer.draw(room.snapshot());
  return drawing;
}

afterEach(() => vi.unstubAllGlobals());

it("moves all six rods behind or in front of both puppets without changing the solved strokes", () => {
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  const { strokes: front } = recordFrame("front");
  const { strokes: back } = recordFrame("back");
  const [ember, tide] = [PUPPETS.ember.identity, PUPPETS.tide.identity];
  expect(front.slice(0, 4).map(stroke => stroke.color)).toEqual([ember, ember, tide, tide]);
  expect(front.slice(4)).toHaveLength(6);
  expect(front.slice(4).every(stroke => stroke.color === "rgba(49,31,24,.82)")).toBe(true);
  expect(back).toEqual([...front.slice(4), ...front.slice(0, 4)]);
});

it("fits and mirrors just the audience opening, omitting backstage rods and guides", () => {
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  const performer = recordFrame("front");
  const viewer = recordFrame("front", "audience");
  const fit = fitView(audienceOpening, 960, 640);
  expect(viewer.clips).toEqual([[fit.x, fit.y, fit.width, fit.height]]);
  expect(viewer.translations[1][0]).toBe(-audienceOpening.x);
  expect(viewer.scales[0]).toEqual([-fit.scale, fit.scale]);
  expect(performer.guides).toHaveLength(1);
  expect(performer.labels).toEqual(["Stage Left", "Stage Right"]);
  expect(viewer.guides).toEqual([]);
  expect(viewer.labels).toEqual([]);
  expect(viewer.strokes).toEqual(performer.strokes.slice(0, 4));
});

it("moves audience preview rendering between destinations without painting both", () => {
  vi.stubGlobal("devicePixelRatio", 1);
  let nextFrame: FrameRequestCallback = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { nextFrame = callback; });
  const inline = recordCanvas();
  const popup = recordCanvas();
  const renderer = new StageRenderer(recordCanvas().canvas);
  renderer.setAudienceCanvas(inline.canvas);
  renderer.draw();
  expect(inline.clips).toHaveLength(1);
  expect(popup.clips).toHaveLength(0);

  renderer.setAudienceCanvas(popup.canvas);
  nextFrame(16);
  expect(inline.clips).toHaveLength(1);
  expect(popup.clips).toEqual(inline.clips);

  renderer.setAudienceCanvas(inline.canvas);
  nextFrame(32);
  expect(inline.clips).toHaveLength(2);
  expect(popup.clips).toHaveLength(1);

  renderer.setAudienceCanvas(undefined);
  nextFrame(48);
  expect(inline.clips).toHaveLength(2);
  expect(popup.clips).toHaveLength(1);
});

it("can park a full-size puppet beyond either screen edge at the allowed travel limits", () => {
  const left = restFrame("ember");
  const right = restFrame("tide");
  left.body.x = -1;
  right.body.x = 2;
  const leftLimit = stageX(normalizeFrame(left).body.x);
  const rightLimit = stageX(normalizeFrame(right).body.x);
  const reach = Math.max(...Object.values(PUPPETS).flatMap(puppet => puppet.arms.map(arm =>
    Math.hypot(...arm.shoulder) + arm.upper + arm.fore + arm.width / 2)));
  const radius = reach * (1.3 * backstage.height / 760) + 32;
  expect(leftLimit + radius).toBeLessThan(audienceOpening.x);
  expect(rightLimit - radius).toBeGreaterThan(audienceOpening.x + audienceOpening.width);
});

it("keeps the in-frame position mapping and meets the wing mapping at both edges", () => {
  const rightEdge = audienceOpening.x + audienceOpening.width;
  expect(stageX(.4)).toBe(.4 * backstage.width);
  expect(stageX(audienceOpening.x / backstage.width)).toBeCloseTo(audienceOpening.x);
  expect(stageX(rightEdge / backstage.width)).toBeCloseTo(rightEdge);
});
