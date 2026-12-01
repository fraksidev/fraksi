import { expect, it } from "vitest";
import { puppetSilhouette } from "../src/render/silhouette";
import { PUPPET_IDS } from "../src/shared/protocol";

it.each(PUPPET_IDS)("%s mirrors only the face and shares one closed outline at the neck", id => {
  const inward = puppetSilhouette(id, false);
  const outward = puppetSilhouette(id, true);
  expect(outward.segments.slice(0, 2)).toEqual(inward.segments.slice(0, 2));
  expect(outward.segments.slice(-2)).toEqual(inward.segments.slice(-2));
  const near = inward.segments[1].to;
  const far = inward.segments.at(-2)!.from;
  expect(near[1]).toBe(far[1]);
  expect(outward.eye).toEqual([near[0] + far[0] - inward.eye[0], inward.eye[1]]);
  expect(Math.sign(inward.eye[0])).toBe(id === "ember" ? 1 : -1);
  expect(Math.sign(outward.eye[0])).toBe(-Math.sign(inward.eye[0]));

  for (const { segments } of [inward, outward]) {
    for (let i = 0; i < segments.length; i++) {
      const next = segments[(i + 1) % segments.length];
      expect(segments[i].to[0]).toBeCloseTo(next.from[0], 8);
      expect(segments[i].to[1]).toBe(next.from[1]);
    }
  }
});
