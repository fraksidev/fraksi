export interface StageRect { x: number; y: number; width: number; height: number }

// Logical stage units. The screen and wings have the same size on every client.
export const backstage: StageRect = { x: 0, y: 0, width: 1840, height: 720 };
const wingWidth = 374;
export const audienceOpening: StageRect = {
  x: wingWidth, y: 0, width: backstage.width - 2 * wingWidth, height: backstage.height
};

export function stageX(normalizedX: number) {
  const x = normalizedX * backstage.width;
  const right = audienceOpening.x + audienceOpening.width;
  // A little extra travel past either edge preserves space for outstretched
  // arms to clear the screen. Inside the opening the mapping is unchanged.
  const wingReach = 1.125;
  if (x < audienceOpening.x) return audienceOpening.x + (x - audienceOpening.x) * wingReach;
  if (x > right) return right + (x - right) * wingReach;
  return x;
}

export function fitView(source: StageRect, width: number, height: number) {
  const scale = Math.min(width / source.width, height / source.height);
  const viewWidth = source.width * scale;
  const viewHeight = source.height * scale;
  return { x: (width - viewWidth) / 2, y: (height - viewHeight) / 2, width: viewWidth, height: viewHeight, scale };
}
