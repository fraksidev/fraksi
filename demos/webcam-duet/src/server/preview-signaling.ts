import { randomUUID } from "node:crypto";
import type { PreviewClientMessage, PreviewServerMessage } from "../shared/protocol.ts";

export class PreviewSignaling {
  private performers?: [string, string];
  private readonly consent = new Set<string>();
  private pairId?: string;
  private readonly send: (clientId: string, message: PreviewServerMessage) => void;

  constructor(send: (clientId: string, message: PreviewServerMessage) => void) {
    this.send = send;
  }

  setPerformers(performers?: [string, string]) {
    if (performers?.[0] === this.performers?.[0] && performers?.[1] === this.performers?.[1]) return;
    this.end();
    this.performers = performers;
  }

  receive(clientId: string, message: PreviewClientMessage) {
    const performers = this.performers;
    if (!performers?.includes(clientId)) return;
    if (message.type === "preview.consent") {
      if (!message.enabled) {
        if (this.pairId) this.end();
        else this.consent.delete(clientId);
      } else {
        this.consent.add(clientId);
        if (!this.pairId && performers.every(id => this.consent.has(id))) {
          const pairId = this.pairId = randomUUID();
          this.send(performers[0], { type: "preview.paired", pairId, initiator: true });
          this.send(performers[1], { type: "preview.paired", pairId, initiator: false });
        }
      }
      return;
    }
    if (!this.pairId || message.pairId !== this.pairId) return;
    const initiator = clientId === performers[0];
    if ((message.signal.kind === "offer" && !initiator) || (message.signal.kind === "answer" && initiator)) return;
    const { signal } = message;
    this.send(performers[initiator ? 1 : 0], {
      type: "preview.signal", pairId: this.pairId,
      signal: signal.kind === "mode" ? { kind: "mode", mode: signal.mode } : { kind: signal.kind, sdp: signal.sdp }
    });
  }

  private end() {
    for (const id of this.consent) this.send(id, { type: "preview.ended" });
    this.consent.clear();
    this.pairId = undefined;
  }
}
