import { expect, it, vi } from "vitest";
import { HandPreview } from "../src/render/handPreview";

it("draws mirrored landmarks and connectors, and clears them on tracking loss", () => {
  vi.stubGlobal("devicePixelRatio", 1);
  try {
    const context = {
      clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke: vi.fn(), arc: vi.fn(), fill: vi.fn()
    };
    const canvas = {
      width: 300,
      height: 225,
      getBoundingClientRect: () => ({ width: 300, height: 225 }),
      getContext: () => context
    } as unknown as HTMLCanvasElement;
    const preview = new HandPreview(canvas);
    const landmarks = Array.from({ length: 21 }, () => ({ x: .25, y: .5, z: 0, visibility: 1 }));
    preview.draw([{ handedness: "Left", landmarks }], 640, 480);

    expect(context.arc).toHaveBeenCalledTimes(21);
    expect(context.arc).toHaveBeenCalledWith(225, 112.5, 3.5, 0, Math.PI * 2);
    expect(context.lineTo).toHaveBeenCalledWith(225, 112.5);
    expect(context.stroke).toHaveBeenCalledTimes(1);

    context.arc.mockClear();
    preview.draw([], 640, 480);
    expect(context.clearRect).toHaveBeenLastCalledWith(0, 0, 300, 225);
    expect(context.arc).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
