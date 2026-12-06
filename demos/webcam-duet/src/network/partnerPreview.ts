import type { PreviewClientMessage, PreviewMode, PreviewServerMessage } from "../shared/protocol";

interface VideoSource {
  setMode(mode: PreviewMode): MediaStreamTrack | null;
  stop(): void;
}

export interface PartnerPreviewState {
  available: boolean;
  enabled: boolean;
  message: string;
  problem: boolean;
  stream?: MediaStream;
  mode: PreviewMode;
}

interface Pair {
  id: string;
  pc: RTCPeerConnection;
  initiator: boolean;
  sender?: RTCRtpSender;
  remote?: MediaStream;
  mode: PreviewMode;
  descriptionReceived: boolean;
  publishVersion: number;
  deadline?: ReturnType<typeof setTimeout>;
}

/** One silent video media section, set up once per two-performer consent. */
export class PartnerPreview {
  private readonly supported = typeof RTCPeerConnection === "function" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function";
  private partner?: string;
  private enabled = false;
  private mode: PreviewMode = "off";
  private pair?: Pair;
  private problem = "";

  constructor(
    private readonly source: VideoSource,
    private readonly send: (message: PreviewClientMessage) => boolean,
    private readonly onChange: (state: PartnerPreviewState) => void
  ) {}

  setPartner(clientId?: string) {
    if (this.partner === clientId) return;
    this.stop(this.enabled);
    this.partner = clientId;
    this.problem = "";
    this.changed();
  }

  toggle() {
    if (this.enabled) {
      this.problem = "";
      this.stop(true);
    } else if (this.partner && this.supported) {
      this.problem = "";
      this.enabled = this.send({ type: "preview.consent", enabled: true });
    }
    this.changed();
  }

  setMode(mode: PreviewMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    const pair = this.pair;
    if (pair?.sender) this.publish(pair);
  }

  close() {
    this.stop(this.enabled);
    this.partner = undefined;
    this.problem = "";
    this.changed();
  }

  captureFailed() {
    if (this.pair) this.fail(this.pair);
  }

  receive(message: PreviewServerMessage) {
    if (message.type === "preview.ended") {
      this.stop(false);
      this.changed();
      return;
    }
    if (!this.enabled || !this.partner) return;
    if (message.type === "preview.paired") {
      if (!this.pair) this.open(message.pairId, message.initiator);
      return;
    }
    const pair = this.pair;
    if (!pair || pair.id !== message.pairId) return;
    const { signal } = message;
    if (signal.kind === "mode") {
      pair.mode = signal.mode;
      this.changed();
      return;
    }
    if (pair.descriptionReceived || (pair.initiator ? signal.kind !== "answer" : signal.kind !== "offer")) return;
    pair.descriptionReceived = true;
    this.accept(pair, signal).catch(() => this.fail(pair));
  }

  private open(id: string, initiator: boolean) {
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    } catch {
      this.problem = "Could not start a private video connection.";
      this.stop(true);
      this.changed();
      return;
    }
    const pair: Pair = this.pair = { id, pc, initiator, mode: "off", descriptionReceived: false, publishVersion: 0 };
    pair.deadline = setTimeout(() => this.fail(pair), 18_000);
    pc.ontrack = ({ track }) => {
      if (this.pair !== pair || track.kind !== "video") return;
      pair.remote = new MediaStream([track]);
      this.changed();
    };
    pc.onconnectionstatechange = () => {
      if (this.pair !== pair) return;
      if (pc.connectionState === "connected") clearTimeout(pair.deadline);
      if (pc.connectionState === "failed") this.fail(pair);
      else this.changed();
    };
    if (initiator) this.offer(pair).catch(() => this.fail(pair));
    this.changed();
  }

  private async offer(pair: Pair) {
    const { pc } = pair;
    pair.sender = pc.addTransceiver("video", {
      direction: "sendrecv", sendEncodings: [{ maxBitrate: 270_000 }]
    }).sender;
    this.publish(pair);
    await this.sendDescription(pair, await pc.createOffer(), "offer");
  }

  private async accept(pair: Pair, signal: { kind: "offer" | "answer"; sdp: string }) {
    const { pc } = pair;
    await pc.setRemoteDescription({ type: signal.kind, sdp: signal.sdp });
    if (this.pair !== pair || signal.kind === "answer") return;
    const transceiver = pc.getTransceivers()[0];
    if (!transceiver || pc.getTransceivers().length !== 1 || transceiver.receiver.track.kind !== "video") {
      throw new Error("Unexpected preview media");
    }
    transceiver.direction = "sendrecv";
    pair.sender = transceiver.sender;
    this.publish(pair);
    await this.sendDescription(pair, await pc.createAnswer(), "answer");
  }

  private async sendDescription(pair: Pair, description: RTCSessionDescriptionInit, kind: "offer" | "answer") {
    if (this.pair !== pair) return;
    await pair.pc.setLocalDescription(description);
    await waitForIce(pair.pc);
    if (this.pair !== pair) return;
    const sdp = pair.pc.localDescription?.sdp;
    if (!sdp || sdp.length > 12_000 || !this.send({ type: "preview.signal", pairId: pair.id, signal: { kind, sdp } })) {
      this.fail(pair);
    }
  }

  private publish(pair: Pair) {
    const mode = this.mode;
    const version = ++pair.publishVersion;
    let track: MediaStreamTrack | null;
    try {
      track = this.source.setMode(mode);
    } catch {
      this.fail(pair);
      return;
    }
    const notify = () => this.send({ type: "preview.signal", pairId: pair.id, signal: { kind: "mode", mode } });
    if (mode === "off") notify();
    const sender = pair.sender!;
    sender.replaceTrack(track).then(() => {
      if (this.pair !== pair || version !== pair.publishVersion || mode === "off") return;
      const params = sender.getParameters();
      if (params.encodings?.length && params.encodings[0].maxBitrate !== 270_000) {
        params.encodings[0].maxBitrate = 270_000;
        void sender.setParameters(params).catch(() => {}); // The canvas fps and resolution still cap capture.
      }
      notify();
    }).catch(() => {
      if (this.pair === pair && version === pair.publishVersion) this.fail(pair);
    });
  }

  private fail(pair: Pair) {
    if (this.pair !== pair) return;
    this.problem = "Partner preview could not connect. Puppet motion is still available.";
    this.stop(true);
    this.changed();
  }

  private stop(notify: boolean) {
    const pair = this.pair;
    this.pair = undefined;
    this.enabled = false;
    this.source.stop();
    if (pair) {
      clearTimeout(pair.deadline);
      pair.pc.onconnectionstatechange = pair.pc.ontrack = null;
      pair.pc.close();
    }
    if (notify) this.send({ type: "preview.consent", enabled: false });
  }

  private changed() {
    const pair = this.pair;
    const connected = pair?.pc.connectionState === "connected";
    this.onChange({
      available: !!this.partner && this.supported,
      enabled: this.enabled,
      problem: !!this.problem,
      message: this.problem || (!pair ? "Waiting for partner to opt in…" : !connected ? "Connecting private preview…"
        : pair.mode === "off" ? "Partner preview is off." : "Private preview · silent"),
      stream: connected && pair.mode !== "off" ? pair.remote : undefined,
      mode: pair?.mode ?? "off"
    });
  }
}

function waitForIce(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>(resolve => {
    const complete = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => { if (pc.iceGatheringState === "complete") complete(); };
    const timer = setTimeout(complete, 5_000);
    pc.addEventListener("icegatheringstatechange", check);
  });
}
