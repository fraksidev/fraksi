import type { ClientMessage, PuppetId, RoomSnapshot, ServerMessage } from "../shared/protocol";

export class RoomClient extends EventTarget {
  socket?: WebSocket; clientId = ""; scene?: RoomSnapshot; connected = false;
  private retryCount = 0;
  connect(url: string) {
    const socket = this.socket = new WebSocket(url);
    socket.onclose = () => {
      this.connected = false;
      this.clientId = "";
      this.scene = undefined;
      this.emit("status");
      const delay = Math.min(15_000, 750 * 2 ** Math.min(this.retryCount++, 5));
      setTimeout(() => this.connect(url), delay + Math.random() * 250);
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === "session.welcome") {
        this.clientId = message.clientId;
        this.scene = message.scene;
        this.connected = true;
        this.retryCount = 0;
        this.emit("status");
      } else if (message.type === "scene.snapshot") {
        this.scene = message.scene;
      }
      this.dispatchEvent(new CustomEvent("message", { detail: message }));
    };
  }
  send(message: ClientMessage) {
    if (!this.connected || this.socket?.readyState !== WebSocket.OPEN) return false;
    if (message.type === "control.frame" && this.socket.bufferedAmount > 32 * 1024) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }
  claim(id: PuppetId) { this.send({ type: "puppet.claim", puppetId: id }); }
  claimSolo(){this.send({type:"puppets.claim-solo"});}
  leave() { this.send({ type: "scene.leave" }); }
  private emit(type: string) { this.dispatchEvent(new Event(type)); }
}
