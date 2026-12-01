import type { PuppetId } from "../shared/protocol";

type Vertex = readonly [x: number, y: number];
type Quadratic = readonly [start: Vertex, control: Vertex, end: Vertex];

interface Segment {
  from: Vertex;
  to: Vertex;
  control?: Vertex;
}

interface Artwork {
  nearBody: Quadratic;
  crown: Quadratic;
  profile: readonly Vertex[];
  farSide: Quadratic;
  hem: Vertex;
  cheek: Vertex;
  cheekRadius: number;
  eye: Vertex;
}

const artwork: Record<PuppetId, Artwork> = {
  ember: {
    nearBody: [[-48, 72], [-63, 6], [-42, -48]],
    crown: [[-42, -48], [-24, -87], [8, -94]],
    profile: [[42, -84], [61, -70], [38, -62]],
    farSide: [[38, -62], [48, -6], [48, 72]],
    hem: [0, 88], cheek: [18, -76], cheekRadius: 10, eye: [31, -78]
  },
  tide: {
    nearBody: [[50, 72], [64, 4], [42, -45]],
    crown: [[42, -45], [25, -87], [-7, -94]],
    profile: [[-39, -84], [-61, -69], [-38, -61]],
    farSide: [[-38, -61], [-49, -5], [-50, 72]],
    hem: [0, 90], cheek: [-18, -76], cheekRadius: 12, eye: [-31, -78]
  }
};

const neckY = -52;
const lerp = (a: Vertex, b: Vertex, t: number): Vertex =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const arc = ([from, control, to]: Quadratic): Segment => ({ from, control, to });

/** Split a monotone quadratic at the horizontal neck, once at module load. */
function cutAtNeck([start, control, end]: Quadratic): [Quadratic, Quadratic] {
  const rising = end[1] < start[1];
  let low = 0;
  let high = 1;
  for (let i = 0; i < 40; i++) {
    const t = (low + high) / 2;
    const y = lerp(lerp(start, control, t), lerp(control, end, t), t)[1];
    if ((y > neckY) === rising) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  const left = lerp(start, control, t);
  const right = lerp(control, end, t);
  const neck: Vertex = [lerp(left, right, t)[0], neckY];
  return [[start, left, neck], [neck, right, end]];
}

function prepare(shape: Artwork) {
  const [shoulder, backOfHead] = cutAtNeck(shape.crown);
  const [chin, farBody] = cutAtNeck(shape.farSide);
  const nearNeck = shoulder[2];
  const farNeck = farBody[0];
  const mirror = ([x, y]: Vertex): Vertex => [nearNeck[0] + farNeck[0] - x, y];
  const head = [
    arc(backOfHead),
    ...shape.profile.map((to, index): Segment => ({
      from: index === 0 ? backOfHead[2] : shape.profile[index - 1],
      to
    })),
    arc(chin)
  ];
  const turnedHead = head.slice().reverse().map(({ from, to, control }): Segment => ({
    from: mirror(to),
    to: mirror(from),
    control: control && mirror(control)
  }));
  turnedHead[0].from = nearNeck;
  turnedHead[turnedHead.length - 1].to = farNeck;

  const first = [arc(shape.nearBody), arc(shoulder)];
  const last = [arc(farBody), arc([farBody[2], shape.hem, shape.nearBody[0]])];
  // Both facings are one closed, filled contour with the same neck endpoints.
  return {
    inward: { segments: [...first, ...head, ...last], cheek: shape.cheek, eye: shape.eye, cheekRadius: shape.cheekRadius },
    outward: { segments: [...first, ...turnedHead, ...last], cheek: mirror(shape.cheek), eye: mirror(shape.eye), cheekRadius: shape.cheekRadius }
  };
}

const silhouettes = { ember: prepare(artwork.ember), tide: prepare(artwork.tide) };

export function puppetSilhouette(id: PuppetId, headTurned: boolean) {
  return silhouettes[id][headTurned ? "outward" : "inward"];
}
