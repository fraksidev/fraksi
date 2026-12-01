import type { Point } from "../shared/protocol";

const liftThreshold = Math.sin(45 * Math.PI / 180);
const releaseThreshold = Math.sin(25 * Math.PI / 180);
const rearmMs = 60;
const edgeMargin = .02;

function inFrame(point: Point | undefined): point is Point {
  return !!point && point.x > edgeMargin && point.x < 1 - edgeMargin
    && point.y > edgeMargin && point.y < 1 - edgeMargin;
}

/** Measure "up" along the palm so rolling either hand does not turn the head. */
export function pinkyRaised(landmarks: readonly Point[], alreadyRaised: boolean): boolean | undefined {
  const wrist = landmarks[0];
  const indexBase = landmarks[5];
  const middleBase = landmarks[9];
  const pinkyBase = landmarks[17];
  const pinkyTip = landmarks[20];
  if (!wrist || !indexBase || !middleBase || !inFrame(pinkyBase) ||
      !inFrame(landmarks[18]) || !inFrame(landmarks[19]) || !inFrame(pinkyTip)) {
    return undefined;
  }

  const palmX = middleBase.x - wrist.x;
  const palmY = middleBase.y - wrist.y;
  const pinkyX = pinkyTip.x - pinkyBase.x;
  const pinkyY = pinkyTip.y - pinkyBase.y;
  const palmLength = Math.hypot(palmX, palmY);
  const palmWidth = Math.hypot(indexBase.x - pinkyBase.x, indexBase.y - pinkyBase.y);
  const pinkyLength = Math.hypot(pinkyX, pinkyY);
  // A curled or foreshortened finger can have a steep angle without being lifted.
  if (!(palmLength >= .015 && palmWidth >= .015)) return undefined;
  if (pinkyLength < palmWidth * (alreadyRaised ? .4 : .55)) return false;

  const upward = (pinkyX * palmX + pinkyY * palmY) / (pinkyLength * palmLength);
  return upward >= (alreadyRaised ? releaseThreshold : liftThreshold);
}

export class PinkyHeadTurn {
  private turned = false;
  private lifted = false;
  private loweredAt?: number;

  update(landmarks: readonly Point[], now: number): boolean {
    const lifted = pinkyRaised(landmarks, this.lifted);
    if (lifted === undefined) {
      this.interrupt();
      return this.turned;
    }
    this.lifted = lifted;
    if (lifted) {
      if (this.loweredAt !== undefined && now - this.loweredAt >= rearmMs) {
        this.turned = !this.turned;
      }
      this.loweredAt = undefined;
    } else {
      this.loweredAt ??= now;
    }
    return this.turned;
  }

  interrupt() {
    this.lifted = false;
    this.loweredAt = undefined;
  }

  seed(turned: boolean) {
    this.turned = turned;
    this.interrupt();
  }
}
