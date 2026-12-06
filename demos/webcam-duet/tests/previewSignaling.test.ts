import { expect, it, vi } from "vitest";
import { PreviewSignaling } from "../src/server/preview-signaling";
import { AuthoritativeRoom } from "../src/server/room";
import { isClientMessage, type PreviewClientMessage } from "../src/shared/protocol";

const on = { type: "preview.consent", enabled: true } as const;
const off = { type: "preview.consent", enabled: false } as const;
const sdp = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n";
function signal(pairId: string, kind: "offer" | "answer"): PreviewClientMessage {
  return { type: "preview.signal", pairId, signal: { kind, sdp } };
}

it("requires two distinct puppet owners and sends only to their mutually opted-in pair", () => {
  const send = vi.fn();
  const previews = new PreviewSignaling(send);
  const room = new AuthoritativeRoom();
  room.claimSolo("solo");
  previews.setPerformers(room.duetPerformers());
  previews.receive("solo", on);
  expect(send).not.toHaveBeenCalled();
  room.release("solo");
  room.claim("left", "ember");
  room.claim("right", "tide");
  previews.setPerformers(room.duetPerformers());
  previews.receive("viewer", on);
  previews.receive("left", on);
  expect(send).not.toHaveBeenCalled();
  previews.receive("right", on);
  expect(send.mock.calls.map(([id, message]) => [id, message.type, message.initiator])).toEqual([
    ["left", "preview.paired", true], ["right", "preview.paired", false]
  ]);
  const pairId = send.mock.calls[0][1].pairId;
  expect(send.mock.calls[1][1].pairId).toBe(pairId);
  send.mockClear();
  previews.receive("viewer", signal(pairId, "offer"));
  previews.receive("right", signal(pairId, "offer"));
  previews.receive("left", signal("other-pair", "offer"));
  expect(send).not.toHaveBeenCalled();
  previews.receive("left", signal(pairId, "offer"));
  previews.receive("right", signal(pairId, "answer"));
  const combined: PreviewClientMessage = { type: "preview.signal", pairId, signal: { kind: "mode", mode: "all" } };
  expect(isClientMessage(combined)).toBe(true);
  previews.receive("left", combined);
  expect(send.mock.calls).toEqual([
    ["right", signal(pairId, "offer")], ["left", signal(pairId, "answer")], ["right", combined]
  ]);
});

it("revokes both consents on stop and when the partner changes", () => {
  const send = vi.fn();
  const previews = new PreviewSignaling(send);
  previews.setPerformers(["left", "right"]);
  previews.receive("left", on);
  previews.receive("right", on);
  const first = send.mock.calls[0][1].pairId;
  send.mockClear();
  previews.receive("right", off);
  expect(send.mock.calls).toEqual([["left", { type: "preview.ended" }], ["right", { type: "preview.ended" }]]);
  send.mockClear();
  previews.receive("left", signal(first, "offer"));
  previews.receive("left", on);
  expect(send).not.toHaveBeenCalled();
  previews.setPerformers(["left", "new"]);
  expect(send.mock.calls).toEqual([["left", { type: "preview.ended" }]]);
  send.mockClear();
  previews.receive("new", on);
  previews.receive("left", signal(first, "offer"));
  expect(send).not.toHaveBeenCalled();
  previews.receive("left", on);
  expect(send.mock.calls[0][1].pairId).not.toBe(first);
});

it("rejects audio, data channels, additional media sections, and non-preview modes", () => {
  expect(isClientMessage(signal("pair", "offer"))).toBe(true);
  for (const kind of ["audio", "application", "video"]) {
    expect(isClientMessage({ type: "preview.signal", pairId: "pair", signal: { kind: "offer", sdp: sdp + `m=${kind} 9 RTP/AVP 0\r\n` } })).toBe(false);
  }
  expect(isClientMessage({ type: "preview.signal", pairId: "pair", signal: { kind: "mode", mode: "audio" } })).toBe(false);
});
