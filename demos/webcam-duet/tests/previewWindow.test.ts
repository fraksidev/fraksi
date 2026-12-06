import { afterEach, expect, it, vi } from "vitest";
import { PreviewWindow } from "../src/render/previewWindow";

function fakePopup() {
  const video = {
    srcObject: null as HTMLVideoElement["srcObject"],
    hidden: true,
    setAttribute: vi.fn(),
    play: vi.fn(async () => {})
  };
  const canvas = { hidden: true, setAttribute: vi.fn(), getContext: () => ({}) };
  const buttons: { textContent: string; onclick: () => void }[] = [];
  const createElement = vi.fn((tag: string) => {
    if (tag === "video") return video;
    if (tag === "canvas") return canvas;
    if (tag === "button") {
      const button = { textContent: "", onclick: () => {} };
      buttons.push(button);
      return button;
    }
    return { append: vi.fn() };
  });
  const popup = Object.assign(new EventTarget(), {
    document: {
      documentElement: { style: { setProperty: vi.fn() } },
      body: { append: vi.fn() },
      head: { append: vi.fn() },
      createElement
    },
    closed: false,
    close: vi.fn(),
    focus: vi.fn()
  });
  const open = vi.fn(() => popup);
  vi.stubGlobal("window", { open });
  return { open, popup, video, canvas, buttons, createElement };
}

afterEach(() => vi.unstubAllGlobals());

it("keeps the preview docked if the browser blocks the pop-out", () => {
  vi.stubGlobal("window", { open: () => null });
  const docked = vi.fn();
  const preview = new PreviewWindow(docked);
  expect(preview.open()).toBe(false);
  expect(preview.isOpen).toBe(false);
  expect(docked).not.toHaveBeenCalled();
});

it("reuses one window and detaches its video in hands mode or on dock", () => {
  const { open, popup, video, canvas } = fakePopup();
  const docked = vi.fn();
  const preview = new PreviewWindow(docked);
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  expect(preview.open()).toBe(true);
  expect(preview.open()).toBe(true);
  expect(open).toHaveBeenCalledTimes(1);
  expect(popup.focus).toHaveBeenCalledTimes(1);

  preview.show("camera", stream);
  expect(video.srcObject).toBe(stream);
  expect(video.hidden).toBe(false);
  expect(canvas.hidden).toBe(true);
  preview.show("all", stream);
  expect(video.srcObject).toBe(stream);
  expect(video.hidden).toBe(false);
  expect(canvas.hidden).toBe(false);
  preview.show("hands", stream);
  expect(video.srcObject).toBeNull();
  expect(video.hidden).toBe(true);
  expect(canvas.hidden).toBe(false);

  preview.show("camera", stream);
  preview.dock();
  expect(video.srcObject).toBeNull();
  expect(preview.isOpen).toBe(false);
  expect(popup.close).toHaveBeenCalledTimes(1);
  expect(docked).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
});

it("docks when the window is closed from its own title bar", () => {
  const { popup } = fakePopup();
  const docked = vi.fn();
  const preview = new PreviewWindow(docked);
  preview.open();
  popup.closed = true;
  preview.checkClosed();
  popup.dispatchEvent(new Event("pagehide"));
  expect(preview.isOpen).toBe(false);
  expect(docked).toHaveBeenCalledTimes(1);
});

it("opens an audience-only canvas and releases it when docked from the pop-out", () => {
  const { popup, canvas, buttons, createElement } = fakePopup();
  const docked = vi.fn();
  const preview = new PreviewWindow(docked, { kind: "audience", aspect: 1.5 });
  expect(preview.canvas).toBeUndefined();
  expect(preview.open()).toBe(true);
  expect(preview.canvas).toBe(canvas);
  expect(canvas.hidden).toBe(false);
  expect(createElement).not.toHaveBeenCalledWith("video");
  expect(popup.document.documentElement.style.setProperty).toHaveBeenCalledWith("--preview-aspect", "1.5");

  expect(buttons.map(button => button.textContent)).toEqual(["Dock audience"]);
  buttons[0].onclick();
  expect(preview.canvas).toBeUndefined();
  expect(popup.close).toHaveBeenCalledOnce();
  expect(docked).toHaveBeenCalledOnce();
});
