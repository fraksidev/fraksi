import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { expect, it } from "vitest";
import { HandMapper } from "../src/control/handMapper";
import { pinkyRaised } from "../src/control/pinkyLift";

function hand(degrees: number, length = .15): NormalizedLandmark[] {
  const rad = degrees * Math.PI / 180;
  const points = Array.from({ length: 21 }, () => ({ x: .5, y: .5, z: 0, visibility: 1 }));
  Object.assign(points[0], { x: .5, y: .75 });
  Object.assign(points[5], { x: .4, y: .55 });
  Object.assign(points[9], { x: .5, y: .5 });
  Object.assign(points[17], { x: .6, y: .55 });
  Object.assign(points[20], { x: .6 + Math.cos(rad) * length, y: .55 - Math.sin(rad) * length });
  return points;
}

it("turns on a deliberate lift and holds through the band between raise and release", () => {
  expect(pinkyRaised(hand(50), false)).toBe(true);
  expect(pinkyRaised(hand(35), false)).toBe(false);
  expect(pinkyRaised(hand(35), true)).toBe(true);
  expect(pinkyRaised(hand(20), true)).toBe(false);
  expect(pinkyRaised(hand(80, .05), true)).toBe(false);
});

it("measures the same lift across hand roll and mirrored hands", () => {
  const tiltAndMirror = (points: NormalizedLandmark[]) =>
    points.map(p => ({ ...p, x: 1 - p.y, y: 1 - p.x }));
  expect(pinkyRaised(tiltAndMirror(hand(60)), false)).toBe(true);
  expect(pinkyRaised(tiltAndMirror(hand(15)), false)).toBe(false);
});

it("switches once per flick and keeps the body and arm outputs independent", () => {
  const defaultPose = new HandMapper().map(hand(15), "p", "ember", 100);
  const mapper = new HandMapper();
  const map = (angle: number, timestamp: number) => mapper.map(hand(angle), "p", "ember", timestamp);
  expect(map(55, 0).gestures.headTurned).toBe(false);
  map(15, 20);
  const turned = map(55, 100);
  expect(defaultPose.gestures.headTurned).toBe(false);
  expect(turned.gestures.headTurned).toBe(true);
  expect(turned.body).toEqual(defaultPose.body);
  expect(turned.handles).toEqual(defaultPose.handles);
  expect(map(55, 170).gestures.headTurned).toBe(true);
  expect(map(15, 200).gestures.headTurned).toBe(true);
  expect(map(55, 230).gestures.headTurned).toBe(true);
  expect(map(15, 260).gestures.headTurned).toBe(true);
  expect(map(55, 350).gestures.headTurned).toBe(false);
});

it("keeps the head turned through hand tracking loss and reacquisition with a raised pinky", () => {
  const mapper = new HandMapper();
  const map = (angle: number, timestamp: number) => mapper.map(hand(angle), "p", "ember", timestamp);
  map(15, 0);
  expect(map(55, 100).gestures.headTurned).toBe(true);
  expect(mapper.duringLoss(350)?.gestures.headTurned).toBe(true);
  expect(mapper.duringLoss(425)?.gestures.headTurned).toBe(true);
  expect(mapper.duringLoss(1600)).toBeNull();
  expect(map(55, 1630).gestures.headTurned).toBe(true);
  expect(map(15, 1660).gestures.headTurned).toBe(true);
  expect(map(55, 1740).gestures.headTurned).toBe(false);
});

it("treats clipped or missing pinky joints as unknown and preserves the facing", () => {
  const mapper = new HandMapper();
  mapper.map(hand(15), "p", "tide", 0);
  mapper.map(hand(55), "p", "tide", 100);
  const clipped = hand(15);
  clipped[20].x = .99;
  expect(pinkyRaised(clipped, true)).toBeUndefined();
  expect(pinkyRaised(hand(15).slice(0, 20), true)).toBeUndefined();
  expect(mapper.map(clipped, "p", "tide", 200).gestures.headTurned).toBe(true);
  expect(mapper.map(clipped, "p", "tide", 350).gestures.headTurned).toBe(true);
  expect(mapper.map(hand(55), "p", "tide", 450).gestures.headTurned).toBe(true);
});

it("keeps the room's facing when a new performer takes over or recalibrates", () => {
  const mapper = new HandMapper();
  mapper.beginPerformance(true);
  expect(mapper.map(hand(55), "p", "tide", 100).gestures.headTurned).toBe(true);
  mapper.recalibrate(hand(15));
  expect(mapper.map(hand(15), "p", "tide", 130).gestures.headTurned).toBe(true);
  expect(mapper.map(hand(55), "p", "tide", 210).gestures.headTurned).toBe(false);
});

it("holds the last offstage target indefinitely without minting new frame timestamps", () => {
  const mapper = new HandMapper();
  const wingHand = hand(15).map(point => ({ ...point, x: point.x + .37 }));
  const parked = mapper.map(wingHand, "p", "ember", 100);
  expect(parked.body.x).toBeLessThan(.2);
  expect(mapper.duringLoss(600, "hold-pose")).toBe(parked);
  expect(mapper.duringLoss(20_000, "hold-pose")).toBe(parked);
  expect(mapper.duringLoss(20_000)).toBeNull();
});

it("returns toward home by default and holds the latest return position if switched mid-loss", () => {
  const mapper = new HandMapper();
  const wingHand = hand(15).map(point => ({ ...point, x: point.x + .37 }));
  const parked = mapper.map(wingHand, "p", "ember", 100);
  const returning = mapper.duringLoss(950)!;
  expect(returning.body.x).toBeGreaterThan(parked.body.x);
  expect(returning.body.x).toBeLessThan(.34);
  expect(mapper.duringLoss(10_000, "hold-pose")).toBe(returning);
});
