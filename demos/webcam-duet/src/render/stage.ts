import { PUPPETS } from "../rig/puppetManifest";
import { solveTwoBone, SpringPoint, type ArmPose } from "../rig/solver";
import { restFrame } from "../control/normalize";
import { PUPPET_IDS, type ControlFrame, type Point, type PuppetId, type RoomSnapshot } from "../shared/protocol";
import { puppetSilhouette } from "./silhouette";
import { audienceOpening, backstage, fitView, stageX, type StageRect } from "./stageLayout";

export type StageView = "backstage" | "audience";

interface LiveRig {
  current: ControlFrame;
  previous: Point;
  velocity: Point;
  arms: [SpringPoint, SpringPoint];
}

interface RodLine { from: Point; to: Point; width: number }
interface PuppetDrawing {
  id: PuppetId;
  center: Point;
  scale: number;
  rotation: number;
  depth: number;
  headTurned: boolean;
  poses: ArmPose[];
  rods: RodLine[];
  screenHands: Point[];
}

export class StageRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private audiencePreview?: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
  private readonly rigs = new Map<PuppetId, LiveRig>();
  private scene?: RoomSnapshot;
  private last = performance.now();
  private lightLayout?: { view: StageView; width: number; height: number };
  reveal = false;
  showGuides = true;
  view: StageView = "backstage";
  rodLayer: "front" | "back" = "front";

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly screenLight?: HTMLElement
  ) {
    this.ctx = canvas.getContext("2d")!;
    for (const id of PUPPET_IDS) {
      const frame = restFrame(id);
      this.rigs.set(id, {
        current: frame,
        previous: { x: frame.body.x, y: frame.body.y },
        velocity: { x: 0, y: 0 },
        arms: [
          new SpringPoint({ x: frame.handles.leftArm.x * 72, y: frame.handles.leftArm.y * 72 }),
          new SpringPoint({ x: frame.handles.rightArm.x * 72, y: frame.handles.rightArm.y * 72 })
        ]
      });
    }
  }

  update(scene?: RoomSnapshot) {
    if (scene) this.scene = scene;
  }

  setAudienceCanvas(canvas?: HTMLCanvasElement) {
    if (this.audiencePreview?.canvas === canvas) return;
    const ctx = canvas?.getContext("2d");
    this.audiencePreview = canvas && ctx ? { canvas, ctx } : undefined;
  }

  draw(scene?: RoomSnapshot) {
    const loop = () => {
      this.frame(this.scene ?? scene);
      requestAnimationFrame(loop);
    };
    loop();
  }

  private frame(scene?: RoomSnapshot) {
    const now = performance.now();
    const dt = Math.min(.033, (now - this.last) / 1000);
    this.last = now;
    this.resize();
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);

    // Both views paint the same solved pose. Presentation never updates a rig.
    const puppets = PUPPET_IDS.map(id =>
      this.posePuppet(id, scene?.puppets[id].frame ?? restFrame(id), dt, width, height));
    this.positionScreenLight(width, height);
    if (this.view === "audience") {
      this.drawAudience(this.ctx, puppets, width, height);
      return;
    }

    const projectionScale = this.openView(this.ctx, backstage, width, height);
    if (this.rodLayer === "back") for (const puppet of puppets) this.drawRods(puppet);
    for (const puppet of puppets) this.drawPuppet(this.ctx, puppet, projectionScale);
    if (this.rodLayer === "front") for (const puppet of puppets) this.drawRods(puppet);
    if (this.reveal) for (const puppet of puppets) this.drawReveal(puppet, backstage.width);
    if (this.showGuides) this.drawGuides(projectionScale);
    this.ctx.restore();
    this.drawAudiencePreview(puppets);
  }

  private posePuppet(id: PuppetId, target: ControlFrame, dt: number, width: number, height: number): PuppetDrawing {
    const rig = this.rigs.get(id)!;
    const previousDepth = rig.current.body.depth;
    const lerp = Math.min(1, dt * 10);
    rig.current = {
      ...target,
      body: {
        x: target.body.x,
        y: target.body.y,
        rotation: target.body.rotation,
        depth: previousDepth + (target.body.depth - previousDepth) * lerp
      },
      handles: target.handles
    };
    const body = rig.current.body;
    const center = { x: stageX(body.x), y: body.y * backstage.height };
    const scale = (.75 + body.depth * .55) * backstage.height / 760;
    const vx = (body.x - rig.previous.x) / Math.max(dt, .001);
    const vy = (body.y - rig.previous.y) / Math.max(dt, .001);
    const acceleration = { x: (vx - rig.velocity.x) * width, y: (vy - rig.velocity.y) * height };
    rig.velocity = { x: vx, y: vy };
    rig.previous = { x: body.x, y: body.y };

    const handles = [rig.current.handles.leftArm, rig.current.handles.rightArm];
    const poses: ArmPose[] = [];
    const screenHands: Point[] = [];
    const rods: RodLine[] = [{ from: { x: 0, y: Math.max(235, (backstage.height - center.y) / scale + 35) }, to: { x: 0, y: 18 }, width: 4 }];
    const cos = Math.cos(body.rotation);
    const sin = Math.sin(body.rotation);
    for (let i = 0; i < 2; i++) {
      const arm = PUPPETS[id].arms[i];
      const shoulder = { x: arm.shoulder[0], y: arm.shoulder[1] };
      const localTarget = { x: handles[i].x * 72, y: handles[i].y * 72 };
      const spring = rig.arms[i].step(localTarget, dt, acceleration);
      const pose = solveTwoBone(shoulder, spring, arm.upper, arm.fore, i === 0 ? -1 : 1);
      poses.push(pose);

      const handScreen = {
        x: center.x + (pose.hand.x * cos - pose.hand.y * sin) * scale,
        y: center.y + (pose.hand.x * sin + pose.hand.y * cos) * scale
      };
      screenHands.push(handScreen);
      const bottomScreen = { x: handScreen.x + (i === 0 ? -28 : 28) * scale, y: backstage.height + 45 };
      const dx = (bottomScreen.x - center.x) / scale;
      const dy = (bottomScreen.y - center.y) / scale;
      rods.push({ from: { x: dx * cos + dy * sin, y: -dx * sin + dy * cos }, to: pose.hand, width: 3 });
    }
    const headTurned = target.gestures.headTurned === true;
    return { id, center, scale, rotation: body.rotation, depth: body.depth, headTurned, poses, rods, screenHands };
  }

  private transformPuppet(c: CanvasRenderingContext2D, puppet: PuppetDrawing) {
    c.save();
    c.translate(puppet.center.x, puppet.center.y);
    c.rotate(puppet.rotation);
    c.scale(puppet.scale, puppet.scale);
  }

  private drawPuppet(c: CanvasRenderingContext2D, puppet: PuppetDrawing, projectionScale: number) {
    const manifest = PUPPETS[puppet.id];
    this.transformPuppet(c, puppet);
    c.shadowColor = "rgba(44,15,8,.3)";
    c.shadowBlur = (8 + puppet.depth * 24) * projectionScale;
    c.shadowOffsetY = (7 + puppet.depth * 12) * projectionScale;
    for (let i = 0; i < puppet.poses.length; i++) {
      const arm = manifest.arms[i];
      const pose = puppet.poses[i];
      c.strokeStyle = manifest.identity;
      c.lineWidth = arm.width;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(...arm.shoulder);
      c.lineTo(pose.elbow.x, pose.elbow.y);
      c.lineTo(pose.hand.x, pose.hand.y);
      c.stroke();
      c.fillStyle = manifest.accent;
      c.beginPath();
      c.arc(pose.elbow.x, pose.elbow.y, arm.width * .32, 0, Math.PI * 2);
      c.fill();
    }

    const { segments, eye, cheek, cheekRadius } = puppetSilhouette(puppet.id, puppet.headTurned);
    c.fillStyle = manifest.identity;
    c.beginPath();
    c.moveTo(...segments[0].from);
    for (const { to, control } of segments) {
      if (control) c.quadraticCurveTo(...control, ...to);
      else c.lineTo(...to);
    }
    c.closePath();
    c.fill();
    c.shadowColor = "transparent";
    c.fillStyle = manifest.accent;
    c.beginPath();
    c.arc(...cheek, cheekRadius, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#24120e";
    c.beginPath();
    c.arc(...eye, 3, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  private drawRods(puppet: PuppetDrawing) {
    const c = this.ctx;
    this.transformPuppet(c, puppet);
    c.strokeStyle = "rgba(49,31,24,.82)";
    c.fillStyle = PUPPETS[puppet.id].accent;
    c.lineCap = "round";
    for (const { from, to, width } of puppet.rods) {
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(from.x, from.y);
      c.lineTo(to.x, to.y);
      c.stroke();
      c.beginPath();
      c.arc(to.x, to.y, width + 1, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  private drawReveal(puppet: PuppetDrawing, width: number) {
    const c = this.ctx;
    const { center } = puppet;
    c.save();
    c.setLineDash([6, 8]);
    c.strokeStyle = PUPPETS[puppet.id].identity;
    c.globalAlpha = .65;
    c.lineWidth = 2;
    for (const point of puppet.screenHands) {
      c.beginPath();
      c.moveTo(point.x, point.y);
      c.lineTo(center.x, center.y);
      c.stroke();
    }
    c.setLineDash([]);
    c.globalAlpha = 1;
    c.fillStyle = PUPPETS[puppet.id].identity;
    c.font = `600 ${Math.max(13, width * .012)}px system-ui`;
    c.fillText(puppet.id === "ember" ? "PERFORMER 1" : "PERFORMER 2", center.x - 45, center.y + 125 * puppet.scale);
    c.restore();
  }

  private resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private openView(c: CanvasRenderingContext2D, source: StageRect, width: number, height: number, mirrored = false) {
    const view = fitView(source, width, height);
    c.save();
    c.beginPath();
    c.rect(view.x, view.y, view.width, view.height);
    c.clip();
    c.translate(view.x + (mirrored ? view.width : 0), view.y);
    c.scale(mirrored ? -view.scale : view.scale, view.scale);
    c.translate(-source.x, -source.y);
    return view.scale;
  }

  private drawGuides(projectionScale: number) {
    const c = this.ctx;
    const { x, y, width, height } = audienceOpening;
    const right = x + width;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const textSize = Math.max(20, 11 * dpr / projectionScale);
    c.save();
    c.strokeStyle = "#ffe9b8aa";
    c.lineWidth = Math.max(2, dpr / projectionScale);
    c.strokeRect(x, y + 1, width, height - 2);
    c.fillStyle = "#f9e9cdbb";
    c.font = `${textSize}px system-ui`;
    c.textAlign = "center";
    c.fillText("Stage Left", x / 2, textSize * 1.8, x - 20);
    c.fillText("Stage Right", (right + backstage.width) / 2, textSize * 1.8, x - 20);
    c.restore();
  }

  private positionScreenLight(width: number, height: number) {
    if (!this.screenLight) return;
    if (this.lightLayout?.width === width && this.lightLayout.height === height &&
        this.lightLayout.view === this.view) return;
    this.lightLayout = { width, height, view: this.view };
    const view = fitView(this.view === "audience" ? audienceOpening : backstage, width, height);
    const lightX = view.x + (this.view === "backstage" ? audienceOpening.x * view.scale : 0);
    Object.assign(this.screenLight.style, {
      left: `${100 * lightX / width}%`,
      top: `${100 * view.y / height}%`,
      width: `${100 * audienceOpening.width * view.scale / width}%`,
      height: `${100 * audienceOpening.height * view.scale / height}%`
    });
  }

  private drawAudience(c: CanvasRenderingContext2D, puppets: PuppetDrawing[], width: number, height: number) {
    const projectionScale = this.openView(c, audienceOpening, width, height, true);
    for (const puppet of puppets) this.drawPuppet(c, puppet, projectionScale);
    c.restore();
  }

  private drawAudiencePreview(puppets: PuppetDrawing[]) {
    if (!this.audiencePreview) return;
    const { canvas, ctx } = this.audiencePreview;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = canvas.ownerDocument?.defaultView?.devicePixelRatio || devicePixelRatio || 1;
    const density = Math.min(2, dpr, 1280 / rect.width, 960 / rect.height);
    const width = Math.max(1, Math.round(rect.width * density));
    const height = Math.max(1, Math.round(rect.height * density));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.clearRect(0, 0, width, height);
    this.drawAudience(ctx, puppets, width, height);
  }
}
