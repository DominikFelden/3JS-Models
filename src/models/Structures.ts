import {
  Quaternion, Vector3, Vector2, Euler, Color, BoxGeometry, CylinderGeometry, ConeGeometry, TorusGeometry, SphereGeometry, ExtrudeGeometry, Shape,
  LatheGeometry, PlaneGeometry, CircleGeometry, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, AdditiveBlending, DoubleSide,
} from 'three';
import { WorldModel, MergeBuilder, shared, material } from '../WorldModel.ts';
import { trianglesGeometry, rockBlob, BLOB_VARIANTS, noise3, noiseSeed, withBackFaces, shardGeometry, flameGeometry } from './terrain.ts';

type RGB = [number, number, number];
type XYZ = [number, number, number];

const boxG = () => shared('struct:box', () => new BoxGeometry(1, 1, 1));
const cylG = () => shared('struct:cyl', () => new CylinderGeometry(1, 1, 1, 10));
const coneG = () => shared('struct:cone', () => new ConeGeometry(1, 1, 10));
const pyrG = () => shared('struct:pyr', () => {
  const g = new ConeGeometry(1, 1, 4, 1);
  g.rotateY(Math.PI / 4); // square base, half-side 0.707
  return g;
});
const sphG = () => shared('struct:sphere', () => new SphereGeometry(1, 8, 6));
const torusG = () => shared('struct:torus', () => new TorusGeometry(1, 0.12, 6, 20));
/** Fluted column shaft (16 flutes' worth of ridges, slight entasis), height 1 centred on the origin. */
const flutedG = () => shared('struct:fluted', () => {
  const g = new CylinderGeometry(0.88, 1, 1, 16, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r < 0.01) continue;
    const k = 1 - 0.07 * (1 - Math.cos(8 * Math.atan2(z, x))) / 2;
    p.setXYZ(i, x * k, p.getY(i), z * k);
  }
  g.computeVertexNormals();
  return g;
});
/** Extruded shape (XY outline, depth along Z centred on z = 0) with a small bevel. */
const extrude = (key: string, shape: () => Shape, depth = 1, bevel = 0, curveSegments = 6) => shared(`struct:ex:${key}`, () =>
  new ExtrudeGeometry(shape(), { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments }).translate(0, 0, -depth / 2));
/** Triangular prism: base width 1 on y = 0, apex at (0, 1), depth 1 along Z. */
const prismG = () => extrude('prism', () => { const t = new Shape(); t.moveTo(-0.5, 0); t.lineTo(0.5, 0); t.lineTo(0, 1); t.lineTo(-0.5, 0); return t; });
const yawQ = (a: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a);

// ---------------------------------------------------------------------------
// Shared detail helpers. Everything below only adds geometry; none of it draws
// from a model's base random stream, so existing seeds keep their shapes.
// ---------------------------------------------------------------------------

const axisX = new Vector3(1, 0, 0), axisY = new Vector3(0, 1, 0), axisZ = new Vector3(0, 0, 1);
const turnX = (a: number) => new Quaternion().setFromAxisAngle(axisX, a);
const turnZ = (a: number) => new Quaternion().setFromAxisAngle(axisZ, a);
/** Rotation that turns the +z axis to point along `normal` (for decals lying on a slanted face). */
const facing = (normal: Vector3) => new Quaternion().setFromUnitVectors(axisZ, normal.clone().normalize());

/** Plain colours shared by the painted bits (iron, gold, wood, wax, ...). */
const IRON = 0x2e2c30, GOLD = 0xd9a93a, DARK_WOOD = 0x3e2c1f, BRASS = 0xc08a38, CARVING = 0x3a3836, WAX = 0xf0e6cc;

/**
 * One plain, flat-shaded, vertex-coloured material for all the small painted
 * parts of a model: each part bakes its own colour into the vertex colours with
 * `tint: paint(hex)`, so iron, gold, paper and petals merge into one draw call
 * instead of one material (and mesh) per colour.
 */
const paintMaterial = () => material(0xffffff, true, true);
/**
 * Vertex-colour tint that paints a `paintMaterial()` part in `hex`, optionally
 * shaded by `k` (number or [r, g, b]). Vertex colours are linear, and `Color`
 * converts the hex value to linear too, so the result matches `material(hex)`.
 */
function paint(hex: number, k: number | RGB = 1): RGB {
  const c = new Color(hex), m = typeof k === 'number' ? [k, k, k] : k;
  return [c.r * m[0], c.g * m[1], c.b * m[2]];
}
/**
 * Plain materials keep their UVs, and parts can only be merged when they all
 * have the same attributes: give a hand-built geometry an empty UV set so it
 * merges with the three.js primitives.
 */
function withUV(g: BufferGeometry) {
  if (!g.attributes.uv) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
/** Flat geometry facing +z from triangle corner coordinates (counter-clockwise seen from +z). */
function flatGeometry(positions: number[]) {
  const g = new BufferGeometry(), count = positions.length / 3, normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) normals[i * 3 + 2] = 1;
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return withUV(g);
}

const quadG = () => shared('struct:quad', () => new PlaneGeometry(1, 1));
/** Disc of radius 1 facing +z. */
const roundG = () => shared('struct:round', () => new CircleGeometry(1, 10));
/** Low-poly ring (round window frames, wreaths, orbit rings), radius 1 in the XY plane. */
const ringG = () => shared('struct:ring', () => new TorusGeometry(1, 0.2, 3, 10));
/** Cylinder of radius 1 and length 1 lying along Z (discs, coins, scrolls). */
const discG = () => shared('struct:disc', () => new CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2));
/** Turned (lathe) shape from [radius, y] pairs, bottom to top: urns, bowls, vases, bells. */
const latheG = (key: string, profile: number[][], segments = 8) => shared(`struct:lathe:${key}:${segments}`, () =>
  new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments));
/** Five-pointed star of radius 1 facing +z, extruded 0.22 deep (finials). */
const starG = () => extrude('star', () => {
  const s = new Shape();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 0.45 : 1;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}, 0.22, 0.03);
/** Flat five-pointed star decal of radius 1 facing +z (painted stars). */
const flatStarG = () => shared('struct:flatStar', () => {
  const point = (k: number) => {
    const a = Math.PI / 2 + (k / 10) * Math.PI * 2, r = k % 2 ? 0.45 : 1;
    return [Math.cos(a) * r, Math.sin(a) * r, 0];
  };
  const positions: number[] = [];
  for (let k = 0; k < 10; k++) positions.push(0, 0, 0, ...point(k), ...point(k + 1));
  return flatGeometry(positions);
});
/**
 * Crescent moon of radius 1 facing +z, horns towards +x: the outer circle
 * minus an offset inner circle (they meet at 50 degrees on the outer one).
 */
const moonG = () => extrude('moon', () => {
  const s = new Shape();
  s.absarc(0, 0, 1, 0.879, Math.PI * 2 - 0.879, false);
  s.absarc(0.42, 0, 0.8, Math.PI * 2 - 1.295, 1.295, true);
  return s;
}, 0.2, 0.03, 3);
/** Arch frame: half ring of outer radius 1 and inner radius `inner` around the origin (standing on y = 0), depth 1 along Z. */
const archBandG = (inner: number) => extrude(`archBand:${inner}`, () => {
  const s = new Shape();
  s.absarc(0, 0, 1, 0, Math.PI, false);
  s.absarc(0, 0, inner, Math.PI, 0, true);
  return s;
}, 1, 0, 3);
/**
 * Round-headed panel (doors, tablets): width 1, straight sides up to y = `straight`,
 * then a half circle up to `straight + 0.5`; depth 1 along Z. Scale it uniformly in
 * x and y to keep the arch round.
 */
const archedPanelG = (straight = 0.6) => extrude(`archedPanel:${straight}`, () => {
  const s = new Shape();
  s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0.5, straight); s.absarc(0, straight, 0.5, 0, Math.PI, false); s.lineTo(-0.5, 0);
  return s;
}, 1, 0, 3);
/** Corbel: top edge along +x on y = 0 (length 1), wall side down to y = -1, curving in between; depth 1 along Z. */
const corbelG = () => extrude('corbel', () => {
  const s = new Shape();
  s.moveTo(0, 0); s.lineTo(1, 0); s.lineTo(1, -0.18); s.lineTo(0.45, -0.45); s.lineTo(0.14, -1); s.lineTo(0, -1); s.lineTo(0, 0);
  return s;
});
/** Buttress profile: foot along +x on the ground (length 1), wall side up to y = 1, sloping face between; depth 1 along Z. */
const BUTTRESS_PROFILE = [[0, 0], [1, 0], [1, 0.12], [0.22, 1], [0, 1]];
const buttressG = () => extrude('buttress', () => {
  const s = new Shape();
  BUTTRESS_PROFILE.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  return s;
});

/**
 * Rune glyphs (made-up, not any real script) as strokes [x0, y0, x1, y1] in a
 * unit square. Carved or glowing on obelisks, portals and gravestones.
 */
const RUNES = [
  [[0, -0.5, 0, 0.5], [0, 0.1, 0.32, 0.38], [0, -0.16, 0.32, 0.12]],
  [[0, -0.5, 0, 0.5], [0, 0.5, -0.3, 0.2], [0, 0.5, 0.3, 0.2]],
  [[0, -0.5, 0, 0.5], [0, 0, -0.34, 0.4], [0, 0, 0.34, 0.4]],
  [[0, -0.46, 0.34, 0], [0.34, 0, 0, 0.46], [0, 0.46, -0.34, 0], [-0.34, 0, 0, -0.46]],
  [[-0.32, -0.46, -0.32, 0.46], [0.32, -0.46, 0.32, 0.46], [-0.32, 0.46, 0.32, -0.46], [-0.32, -0.46, 0.32, 0.46]],
  [[-0.24, 0.46, 0.2, 0.16], [0.2, 0.16, -0.2, -0.16], [-0.2, -0.16, 0.24, -0.46]],
  [[0.3, 0.46, -0.3, 0], [-0.3, 0, 0.3, -0.46], [-0.3, 0, -0.3, 0.46]],
  [[-0.3, -0.5, -0.3, 0.5], [0.3, -0.5, 0.3, 0.5], [-0.3, 0.2, 0.3, -0.2]],
  [[0, -0.46, 0, 0.46], [-0.4, -0.22, 0.4, 0.22], [-0.4, 0.22, 0.4, -0.22]],
];
/** Flat rune decal facing +z (unit square, strokes 0.13 wide), one shared geometry per glyph. */
const runeG = (index: number) => {
  const glyph = ((index % RUNES.length) + RUNES.length) % RUNES.length;
  return shared(`struct:rune:${glyph}`, () => {
    const positions: number[] = [];
    for (const [x0, y0, x1, y1] of RUNES[glyph]) {
      const length = Math.hypot(x1 - x0, y1 - y0), half = 0.065;
      const ux = ((x1 - x0) / length) * half, uy = ((y1 - y0) / length) * half;
      // Each stroke is a quad, lengthened by half its width so the strokes join cleanly.
      const a = [x0 - ux - uy, y0 - uy + ux, 0], b = [x0 - ux + uy, y0 - uy - ux, 0];
      const c = [x1 + ux + uy, y1 + uy - ux, 0], d = [x1 + ux - uy, y1 + uy + ux, 0];
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    return flatGeometry(positions);
  });
};

/** Box from `from` to `to` (posts, rails, legs, chains, spokes), `thickness` across. */
function beam(b: MergeBuilder, mat: any, from: number[], to: number[], thickness: number, tint: any = 1) {
  const axis = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const length = axis.length();
  b.add(boxG(), mat, {
    position: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    scale: [thickness, length, thickness], quaternion: new Quaternion().setFromUnitVectors(axisY, axis.normalize()), tint,
  });
}

/** Small iron lantern hanging from `top` on a chain: cap, glowing body and base plate (about 50 triangles). */
function hangingLantern(b: MergeBuilder, painted: any, glow: any, top: number[], chain: number, size = 1) {
  const [x, y, z] = top, s = size, y0 = y - chain;
  b.add(boxG(), painted, { position: [x, y - chain / 2, z], scale: [0.02, chain, 0.02], tint: paint(IRON) });
  b.add(pyrG(), painted, { position: [x, y0 - 0.05 * s, z], scale: [0.13 * s, 0.1 * s, 0.13 * s], tint: paint(IRON) });
  b.add(boxG(), glow, { position: [x, y0 - 0.2 * s, z], scale: [0.12 * s, 0.2 * s, 0.12 * s] });
  b.add(boxG(), painted, { position: [x, y0 - 0.31 * s, z], scale: [0.15 * s, 0.03 * s, 0.15 * s], tint: paint(IRON) });
}

/** Cloth banner hanging from y = 0 down to y = -1, width 1, facing +z, with a swallowtail end (two-sided). */
const bannerG = () => shared('struct:banner', () => {
  const rows = [[0, 0.5], [-0.3, 0.5], [-0.62, 0.5]], tail = -1, notch = -0.74;
  const p = (x: number, y: number) => [x, y, 0.03 * Math.sin(y * 7 + x * 2)]; // a gentle ripple
  const positions: number[] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const [y0, w0] = rows[i], [y1, w1] = rows[i + 1];
    positions.push(...p(-w0, y0), ...p(-w1, y1), ...p(w1, y1), ...p(-w0, y0), ...p(w1, y1), ...p(w0, y0));
  }
  // Swallowtail: two points hanging below a notch in the middle.
  const y = rows[rows.length - 1][0];
  positions.push(...p(-0.5, y), ...p(-0.5, tail), ...p(0, notch), ...p(-0.5, y), ...p(0, notch), ...p(0, y));
  positions.push(...p(0, y), ...p(0, notch), ...p(0.5, tail), ...p(0, y), ...p(0.5, tail), ...p(0.5, y));
  const g = flatGeometry(positions);
  g.computeVertexNormals();
  return withBackFaces(g);
});

/** Smallest absolute difference between two angles. */
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/**
 * Point at angle `theta` around the Y axis (three.js cylinder convention:
 * x = sin, z = cos), `radial` from the axis, at height `y`, shifted `side`
 * along the tangent. A part with yaw `theta` then has its local +z pointing
 * straight out and its local +x along `side`.
 */
const around = (theta: number, radial: number, y: number, side = 0): XYZ =>
  [Math.sin(theta) * radial + Math.cos(theta) * side, y, Math.cos(theta) * radial - Math.sin(theta) * side];

/**
 * East-Asian hip roof with concave slopes and upturned corners, `w` x `d` at the
 * eaves (y = 0) rising `h`. Returns the shingled top and the wooden underside.
 */
function curvedRoof(w: number, d: number, h: number, lift: number) {
  const n = 8;
  const at = (i: number, j: number, under: boolean) => {
    const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
    // Hip roof: height falls off with the larger of the two (aspect-corrected) distances.
    const e = Math.min(w / 2 - Math.abs(u * w / 2), d / 2 - Math.abs(v * d / 2));
    const ridge = 1 - Math.min(1, e / (Math.min(w, d) / 2));
    const y = h * Math.pow(1 - ridge, 1.7) + lift * Math.pow(Math.abs(u * v), 3) - (under ? 0.06 + 0.1 * (1 - ridge) : 0);
    return [u * w / 2, y, v * d / 2];
  };
  const tris = (under: boolean) => {
    const out = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = at(i, j, under), b = at(i + 1, j, under), c = at(i + 1, j + 1, under), e = at(i, j + 1, under);
      // Split each cell along the hip diagonal running through it.
      if ((i < n / 2) === (j < n / 2)) out.push([a, e, c], [a, c, b]); else out.push([a, e, b], [b, e, c]);
    }
    return out;
  };
  const top = tris(false), under = tris(true);
  // One thin hull per grid cell keeps the curved eaves without filling the air below.
  const cells = [];
  for (let i = 0; i < top.length; i += 2) cells.push([...top[i], ...top[i + 1], ...under[i], ...under[i + 1]]);
  return { top: trianglesGeometry(top), under: trianglesGeometry(under, true), cells };
}

// ---------------------------------------------------------------------------
// Wizard tower
// ---------------------------------------------------------------------------

/** Hat (roof) colours of the wizard tower: a small palette, so a world shares only a few materials. */
const WIZARD_HAT_COLOURS = [0x4a3a8a, 0x2c3f7a, 0x2f6a66, 0x7a2a44, 0x3c3c52];
const HAT_BAND_COLOURS = [GOLD, 0xc8b070, 0x5a2a6a, 0x2a2a3a];
const IVY_GREENS = [0x4f7a32, 0x5d8a3a, 0x3f6a2c];
/** Towers are 10-sided cylinders (`cylG`): one flat wall facet spans 36 degrees, with corners at multiples of it. */
const FACET = (Math.PI * 2) / 10;
/** Direction (as in `around`) of the wizard tower's door block, which sits at x = 0.6R, z = 0.98R. */
const DOOR_ANGLE = Math.atan2(0.6, 0.98);

/** Something on a round wall (window, door, buttress, balcony floor): direction, height range and angular half-width. */
type Opening = { theta: number; y0: number; y1: number; spread: number };
/** True if a detail at `theta` from `y0` to `y1` (angular half-width `spread`) keeps clear of all `openings`. */
const isFree = (openings: Opening[], theta: number, y0: number, y1: number, spread: number) =>
  openings.every((o) => y1 < o.y0 || y0 > o.y1 || angleGap(theta, o.theta) > spread + o.spread);
/** Distance from the axis to the flat-faceted wall of a 10-sided cylinder of radius `R`, in direction `theta`. */
function wallDistance(R: number, theta: number) {
  const offset = (((theta % FACET) + FACET) % FACET) - FACET / 2;
  return (R * Math.cos(FACET / 2)) / Math.cos(offset);
}

/**
 * Flat slab over a wall sector from angle `from` to `to` (as in `around`),
 * reaching from inside the wall (`inner`) out to `outer`, `thickness` thick and
 * centred on y = 0. It depends on the tower's size, so it is built per model
 * (dispose it after adding). Also returns its corners for a convex collider.
 */
function sectorSlab(inner: number, outer: number, from: number, to: number, thickness: number) {
  const steps = Math.max(2, Math.round((to - from) / (FACET / 2)));
  const outline: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    outline.push([Math.sin(a) * outer, Math.cos(a) * outer]);
  }
  outline.push([Math.sin(to) * inner, Math.cos(to) * inner], [Math.sin(from) * inner, Math.cos(from) * inner]);
  // Drawn with shape y = -z: laying the extrusion flat (rotateX(-90°)) maps shape (x, y) to world (x, -y).
  const shape = new Shape();
  outline.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
  const geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false })
    .translate(0, 0, -thickness / 2).rotateX(-Math.PI / 2);
  const points = outline.flatMap(([x, z]) => [[x, -thickness / 2, z], [x, thickness / 2, z]]);
  return { geometry, points };
}

type HatShape = { flare: number; twist: number; direction: number; bend: number; sway: number; droop: number; tipShift: number };

/**
 * Crooked wizard-hat roof standing on y = 0: a 10-sided cone of `radius` and
 * `height` built ring by ring, so it can flare (concave sides), twist, bend to
 * one side halfway up (`bend` towards `direction`) and sway / droop at the tip,
 * while its brim stays centred on the cornice. `tipShift` moves the tip along x.
 * Returns the hat, a slightly wider hat band, the rings (for decals) and the tip.
 */
function crookedHat(radius: number, height: number, shape: HatShape) {
  const sides = 10, rings = 8;
  const { flare, twist, direction, bend, sway, droop, tipShift } = shape;
  const centre = (t: number): XYZ => {
    const side = bend * Math.sin(Math.PI * t) + sway * t ** 3;
    return [tipShift * t ** 1.5 + Math.cos(direction) * side, height * (t - droop * t ** 4), Math.sin(direction) * side];
  };
  const ring = (t: number, grow = 1) => {
    const [cx, cy, cz] = centre(t), r = radius * (1 - t) ** flare * grow;
    return Array.from({ length: sides }, (_, k): XYZ => {
      const a = (k / sides) * Math.PI * 2 + twist * t;
      return [cx + Math.sin(a) * r, cy, cz + Math.cos(a) * r];
    });
  };
  // Quads between two rings: facing outwards for a lower and an upper ring, down or up for flat annuli.
  const band = (lower: XYZ[], upper: XYZ[]) => lower.flatMap((_, k) => {
    const next = (k + 1) % sides;
    return [[lower[k], lower[next], upper[next]], [lower[k], upper[next], upper[k]]];
  });
  const levels = Array.from({ length: rings }, (_, j) => ring(j / rings));
  const tip = centre(1), middle = centre(0), top = levels[rings - 1];
  const roof = [
    ...levels[0].map((_, k) => [middle, levels[0][(k + 1) % sides], levels[0][k]]), // underside of the brim
    ...levels.slice(1).flatMap((upper, j) => band(levels[j], upper)),
    ...top.map((p, k) => [p, top[(k + 1) % sides], tip]),
  ];
  // The band stands 5% proud of the hat and is closed at its top and bottom edges.
  const bandLow = ring(0.07, 1.05), bandHigh = ring(0.15, 1.05);
  const hatBand = [...band(bandLow, bandHigh), ...band(ring(0.07, 0.96), bandLow), ...band(bandHigh, ring(0.15, 0.96))];
  return { roof: trianglesGeometry(roof), band: withUV(trianglesGeometry(hatBand)), levels, tip };
}

/** Brass telescope on a wooden tripod standing at `foot`, looking out along `theta` and up at the sky (about 160 triangles). */
function telescope(b: MergeBuilder, painted: any, foot: XYZ, theta: number) {
  const hub: XYZ = [foot[0], foot[1] + 0.6, foot[2]];
  // One leg back towards the wall and two splayed forwards, so none pokes through the railing.
  for (const turn of [Math.PI / 3, Math.PI, -Math.PI / 3]) {
    const a = theta + turn;
    beam(b, painted, hub, [foot[0] + Math.sin(a) * 0.25, foot[1], foot[2] + Math.cos(a) * 0.25], 0.03, paint(DARK_WOOD));
  }
  const elevation = 0.5;
  const look = new Vector3(Math.sin(theta) * Math.cos(elevation), Math.sin(elevation), Math.cos(theta) * Math.cos(elevation));
  const along = (d: number): XYZ => [hub[0] + look.x * d, hub[1] + look.y * d, hub[2] + look.z * d];
  const quaternion = new Quaternion().setFromUnitVectors(axisY, look);
  b.add(cylG(), painted, { position: along(0.08), scale: [0.055, 0.6, 0.055], quaternion, tint: paint(BRASS) });
  b.add(cylG(), painted, { position: along(0.36), scale: [0.075, 0.08, 0.075], quaternion, tint: paint(BRASS, 0.75) });
  b.add(cylG(), painted, { position: along(-0.26), scale: [0.03, 0.12, 0.03], quaternion, tint: paint(IRON) });
}

/** What the wizard tower's detail methods share. */
type TowerParts = {
  b: MergeBuilder; R: number; H: number; roofH: number; lean: number; glow: boolean;
  /** Storey windows, bottom up: height and direction (as in `around`). Each storey's balcony floor is 1.2 above its window. */
  storeys: { y: number; theta: number }[];
  stone: any; roof: any; lamp: any; wood: any; painted: any;
  /** Windows, doors, buttresses and floors placed so far, which later details keep clear of. */
  openings: Opening[];
};

/**
 * Wizard tower: a tall stone tower on a plinth with lit windows, a balcony per
 * storey and a crooked, flared hat roof under a glowing orb.
 *
 * Seeded details: hat colour, flare, twist and bend, a hat band and painted
 * stars; a star, moon or spire finial (without the orb the hat droops and the
 * ornament dangles from its tip); a porch with an arched door, gable and lantern;
 * framed windows, round windows and a corbel table under the cornice; per storey
 * a railed walkway all around, a railed perch with a door or a plain ledge on
 * corbels; hanging lanterns, a telescope, buttress "roots" and ivy.
 *
 * Options: seed, height (default 9, 5..16), radius (default 1.6), glow (orb, default true),
 * finial ('star' | 'moon' | 'spire' with the orb, 'star' | 'moon' | 'bell' without it; default: seeded).
 * Colliders: plinth, balcony rings, cornice, orb, tower and roof, then the finial,
 * porch, balcony floors (walkway or perch) and buttresses.
 */
export class WizardTower extends WorldModel {
  declare height: any;
  declare radius: any;
  /** The ornament on the hat (see the options). */
  declare finial: string;
  /** Balcony per storey, bottom up: 'ring' (railed walkway all around), 'perch' (railed platform with a door) or 'ledge'. */
  declare balconies: string[];
  constructor(options: any = {}) {
    super('WizardTower', options);
    const { height = 9, radius = 1.6, glow = true } = options;
    this.height = Math.min(16, Math.max(5, height));
    this.radius = radius;
    const H = this.height, R = radius;
    const stone = this.surface('stone');
    this.skip(1);
    const roof = this.surface('shingle', this.detailPick(WIZARD_HAT_COLOURS));
    const lamp = this.ownSurface('plaster', 0xffd27a, { glow: 0.9 });
    const b = new MergeBuilder();
    const lean = this.rand(-0.12, 0.12);
    b.add(cylG(), stone, { position: [0, H / 2, 0], scale: [R, H, R], grime: true, tint: this.rand(0.9, 1.05) });
    b.add(cylG(), stone, { position: [0, 0.25, 0], scale: [R * 1.2, 0.5, R * 1.2], tint: 0.9 });
    this.addShape('cylinder', { radius: R * 1.2, height: 0.5 }, [0, 0.25, 0], null, 'plinth');
    const floors = Math.max(2, Math.floor(H / 3));
    const storeys: TowerParts['storeys'] = [];
    for (let i = 1; i <= floors; i++) {
      const y = (H * i) / (floors + 1);
      const a = this.rand(0, Math.PI * 2);
      b.add(boxG(), lamp, { position: [Math.cos(a) * R * 0.98, y, Math.sin(a) * R * 0.98], scale: [0.3, 0.55, 0.3], yaw: -a });
      b.add(cylG(), stone, { position: [0, y + 1.2, 0], scale: [R * 1.1, 0.15, R * 1.1], tint: 0.85 });
      this.addShape('cylinder', { radius: R * 1.1, height: 0.15 }, [0, y + 1.2, 0], null, 'balcony-floor');
      // The window at angle `a` from +x points along π/2 - a in the x = sin, z = cos convention of `around`.
      storeys.push({ y, theta: Math.PI / 2 - a });
    }
    b.add(cylG(), stone, { position: [0, H + 0.1, 0], scale: [R * 1.35, 0.3, R * 1.35] });
    this.addShape('cylinder', { radius: R * 1.35, height: 0.3 }, [0, H + 0.1, 0], null, 'cornice');
    const roofH = H * 0.45;
    b.add(boxG(), stone, { position: [R * 0.6, 0.8, R * 0.98], scale: [0.7, 1.6, 0.3], tint: 0.7 });
    if (glow) {
      const position = [lean * 2, H + 0.25 + roofH + 0.15, 0];
      b.add(sphG(), lamp, { position, scale: [0.22, 0.22, 0.22] });
      this.addShape('sphere', { radius: 0.22 }, position, null, 'orb');
    }
    this.addShape('cylinder', { radius: R, height: H }, [0, H / 2, 0], null, 'tower');
    this.addShape('cone', { radius: R * 1.3, height: roofH }, [lean * 2, H + 0.25 + roofH / 2, 0], null, 'roof');

    // Everything below draws from the detail stream only, so each seed keeps the tower above.
    const tower: TowerParts = {
      b, R, H, roofH, lean, glow, storeys, stone, roof, lamp,
      wood: this.ownSurface('planks', 0x6b4a30), painted: paintMaterial(), openings: [],
    };
    this.addHat(tower, options.finial);
    this.addEntrance(tower);
    this.addWindowTrims(tower);
    this.addBalconies(tower);
    this.addCorbelTable(tower);
    this.addButtresses(tower);
    this.addRoundWindows(tower);
    this.addIvy(tower);
    b.build(this);
  }

  /**
   * Crooked hat roof with a band, painted stars and a finial. With the orb the
   * hat only flares, twists and bends (its tip has to stay under the orb);
   * without it the tip also sways and droops, and the ornament dangles from it.
   */
  private addHat(t: TowerParts, finialOption: string) {
    const { b, R, H, roofH, lean, glow, painted } = t;
    const styles = glow ? ['star', 'moon', 'spire'] : ['star', 'moon', 'bell'];
    const seeded = this.detailPick(styles); // always drawn, so choosing a finial moves no other detail
    this.finial = styles.includes(finialOption) ? finialOption : seeded;
    const hat = crookedHat(R * 1.404, roofH - 0.01, {
      flare: this.detailRand(1.25, 1.8), twist: this.detailRand(-0.5, 0.5), direction: this.detailRand(0, Math.PI * 2),
      bend: R * this.detailRand(0.1, 0.28), sway: glow ? 0 : R * this.detailRand(0.4, 0.7), droop: glow ? 0 : this.detailRand(0.1, 0.22),
      tipShift: lean * 2,
    });
    // The brim rests on the cornice (top at H + 0.25) and overhangs it a little.
    const base: XYZ = [0, H + 0.26, 0];
    b.add(hat.roof, t.roof, { position: base });
    b.add(hat.band, painted, { position: base, tint: paint(this.detailPick(HAT_BAND_COLOURS)) });
    hat.roof.dispose();
    hat.band.dispose();
    if (this.detailChance(0.55)) this.addHatStars(t, hat.levels, base);
    if (glow) this.addOrbFinial(t);
    else this.addDanglingFinial(t, [base[0] + hat.tip[0], base[1] + hat.tip[1], base[2] + hat.tip[2]]);
  }

  /** 3-6 painted stars on the hat's facets: flat decals 2 cm off the slope (too close for outlines). */
  private addHatStars(t: TowerParts, levels: XYZ[][], base: XYZ) {
    const colour = this.detailPick([GOLD, 0xf0e6a0, 0xe8e8f0]);
    const count = this.detailInt(3, 6), first = this.detailInt(0, 9);
    for (let i = 0; i < count; i++) {
      // Every third facet around the hat, so no two stars share a facet.
      const j = this.detailInt(2, 5), k = (first + i * 3) % 10, next = (k + 1) % 10;
      const corners = [levels[j][k], levels[j][next], levels[j + 1][next], levels[j + 1][k]].map((p) => new Vector3(...p));
      const centre = corners.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(0.25);
      const normal = new Vector3().subVectors(corners[1], corners[0]).cross(new Vector3().subVectors(corners[2], corners[0])).normalize();
      const size = Math.min(0.2, 0.15 * (corners[0].distanceTo(corners[1]) + corners[3].distanceTo(corners[2])));
      centre.addScaledVector(normal, 0.02).add(new Vector3(...base));
      t.b.add(flatStarG(), t.painted, { position: centre.toArray(), scale: [size, size, size], quaternion: facing(normal), tint: paint(colour) });
    }
  }

  /** Gold rod on the orb carrying a star, crescent moon or spire; sometimes a gold ring orbits the orb. */
  private addOrbFinial(t: TowerParts) {
    const { b, H, roofH, lean, painted } = t;
    const x = lean * 2, orbY = H + 0.25 + roofH + 0.15, ornamentY = orbY + 0.64, gold = paint(GOLD);
    let rodTop = ornamentY;
    if (this.finial === 'star') {
      // Two crossed stars read as a star from every side.
      for (const yaw of [0, Math.PI / 2]) b.add(starG(), painted, { position: [x, ornamentY, 0], scale: [0.2, 0.2, 0.2], yaw, tint: gold });
    } else if (this.finial === 'moon') {
      // Horns up (tilted a little); the crescent's solid middle (0.69 from its centre) sits on the rod.
      const tilt = Math.PI / 2 + this.detailRand(-0.45, 0.45), yaw = this.detailRand(0, Math.PI), size = 0.26;
      const horns = new Vector3(Math.cos(tilt), Math.sin(tilt), 0).applyQuaternion(yawQ(yaw));
      b.add(moonG(), painted, {
        position: [x + horns.x * 0.69 * size, ornamentY + horns.y * 0.69 * size, horns.z * 0.69 * size],
        scale: [size, size, size], quaternion: yawQ(yaw).multiply(turnZ(tilt)), tint: paint(0xf0e6a0),
      });
    } else {
      b.add(sphG(), painted, { position: [x, ornamentY - 0.1, 0], scale: [0.07, 0.07, 0.07], tint: gold });
      b.add(coneG(), painted, { position: [x, ornamentY + 0.16, 0], scale: [0.06, 0.5, 0.06], tint: gold });
      rodTop = ornamentY - 0.1;
    }
    // From just inside the orb up into the ornament.
    const rodBottom = orbY + 0.19;
    b.add(cylG(), painted, { position: [x, (rodBottom + rodTop) / 2, 0], scale: [0.03, rodTop - rodBottom, 0.03], tint: gold });
    if (this.detailChance(0.5)) {
      const quaternion = yawQ(this.detailRand(0, Math.PI)).multiply(turnX(Math.PI / 2 + this.detailRand(-0.5, 0.5)));
      b.add(ringG(), painted, { position: [x, orbY, 0], scale: [0.36, 0.36, 0.15], quaternion, tint: gold });
    }
    this.addShape('sphere', { radius: 0.25 }, [x, ornamentY, 0], null, 'finial');
  }

  /** Without the orb the drooping tip ends in a gold knob with a star, moon or bell dangling on a short chain. */
  private addDanglingFinial(t: TowerParts, tip: XYZ) {
    const { b, painted } = t;
    const gold = paint(GOLD), chain = this.detailRand(0.12, 0.22), size = 0.15;
    b.add(sphG(), painted, { position: tip, scale: [0.06, 0.06, 0.06], tint: gold });
    b.add(boxG(), painted, { position: [tip[0], tip[1] - chain / 2, tip[2]], scale: [0.015, chain, 0.015], tint: paint(IRON) });
    const hook = tip[1] - chain, yaw = this.detailRand(0, Math.PI * 2);
    let centreY = hook - size;
    if (this.finial === 'bell') {
      const bell = latheG('bell', [[0, 0], [0.9, 0.02], [0.85, 0.2], [0.55, 0.6], [0.45, 0.9], [0.2, 1], [0, 1.05]]);
      b.add(bell, painted, { position: [tip[0], hook - 1.05 * size, tip[2]], scale: [size, size, size], yaw, tint: gold });
      centreY = hook - 0.5 * size;
    } else if (this.finial === 'moon') {
      // A "C" hung from the top of its back (the outer circle's top point is part of the crescent).
      b.add(moonG(), painted, {
        position: [tip[0], hook - 0.98 * size, tip[2]], scale: [size, size, size],
        quaternion: yawQ(yaw).multiply(turnZ(this.detailRand(-0.25, 0.25))), tint: paint(0xf0e6a0),
      });
    } else {
      b.add(starG(), painted, { position: [tip[0], hook - size, tip[2]], scale: [size, size, size], yaw, tint: gold });
    }
    this.addShape('sphere', { radius: size * 1.2 }, [tip[0], centreY, tip[2]], null, 'finial');
  }

  /**
   * Porch around the old door block. The block alone stood off the round wall
   * with a gap behind its outer half, so a stone vestibule now fills that gap,
   * under a small shingled gable. On the front: an arched plank door in a stone
   * frame with iron hinges, a step, and a lantern on an iron arm at the side.
   */
  private addEntrance(t: TowerParts) {
    const { b, R, stone, wood, painted, lamp } = t;
    const x = R * 0.6, front = R * 0.98 + 0.15, back = R * 0.98 - 0.15;
    // Wall depth at the block's outer side (a little inside the 10-gon's inscribed circle).
    const wallZ = Math.sqrt(Math.max(0, (R * 0.95) ** 2 - (x + 0.35) ** 2)) - 0.05;
    b.add(boxG(), stone, { position: [x, 0.79, (wallZ + back + 0.02) / 2], scale: [0.68, 1.58, back + 0.02 - wallZ], tint: 0.75, grime: true });
    this.addShape('box', { size: [0.7, 1.6, front - wallZ] }, [x, 0.8, (front + wallZ) / 2], null, 'porch');
    const windowAbove = t.storeys.some((s) => angleGap(s.theta, DOOR_ANGLE) < 0.4 && s.y - 0.35 < 2.0);
    if (!windowAbove) {
      const gableBack = wallZ - 0.15, gableFront = front + 0.1;
      b.add(prismG(), t.roof, { position: [x, 1.6, (gableBack + gableFront) / 2], scale: [0.86, 0.36, gableFront - gableBack] });
    }
    // Round-headed plank door (0.55 wide, 1.375 high) in a dressed-stone arch.
    b.add(archedPanelG(2), wood, { position: [x, 0, front + 0.02], scale: [0.55, 0.55, 0.06], tint: 0.75 });
    b.add(archBandG(0.8), stone, { position: [x, 1.1, front + 0.03], scale: [0.34, 0.34, 0.1], tint: 1.05 });
    for (const side of [-0.306, 0.306]) b.add(boxG(), stone, { position: [x + side, 0.55, front + 0.03], scale: [0.068, 1.1, 0.1], tint: 1.05 });
    for (const y of [0.35, 0.95]) b.add(boxG(), painted, { position: [x - 0.1, y, front + 0.056], scale: [0.3, 0.035, 0.012], tint: paint(IRON) });
    b.add(sphG(), painted, { position: [x + 0.17, 0.7, front + 0.065], scale: [0.03, 0.03, 0.03], tint: paint(BRASS) });
    b.add(boxG(), stone, { position: [x, 0.04, front + 0.18], scale: [0.9, 0.08, 0.36], tint: 0.85 });
    const armY = 1.35, armZ = front - 0.12;
    beam(b, painted, [x + 0.34, armY, armZ], [x + 0.62, armY, armZ], 0.035, paint(IRON));
    hangingLantern(b, painted, lamp, [x + 0.6, armY, armZ], 0.06, 0.9);
    t.openings.push({ theta: DOOR_ANGLE, y0: 0, y1: 2.1, spread: 0.45 });
  }

  /** Stone sill, jambs and a pointed hood around each storey window, with dark mullions over the glow. */
  private addWindowTrims(t: TowerParts) {
    const { b, R, stone, painted, storeys, openings } = t;
    const r = R * 0.98; // the window boxes sit at 0.98R, 0.3 deep
    for (const { y, theta } of storeys) {
      // A low window beside the door would push its trims into the porch (about 0.43 + 0.26 wide on a wall of radius R).
      const hidden = y - 0.4 < 2.0 && angleGap(theta, DOOR_ANGLE) < 0.75 / R;
      openings.push({ theta, y0: y - 0.4, y1: y + 0.5, spread: 0.2 });
      if (hidden) continue;
      const at = (radial: number, height: number, side = 0) => around(theta, radial, height, side);
      b.add(boxG(), stone, { position: at(r + 0.02, y - 0.31), scale: [0.5, 0.07, 0.38], yaw: theta, tint: 1.05 });
      b.add(prismG(), stone, { position: at(r + 0.02, y + 0.27), scale: [0.52, 0.2, 0.34], yaw: theta, tint: 1.05 });
      for (const side of [-0.19, 0.19]) b.add(boxG(), stone, { position: at(r + 0.02, y, side), scale: [0.08, 0.58, 0.34], yaw: theta });
      b.add(boxG(), painted, { position: at(r + 0.165, y), scale: [0.035, 0.55, 0.02], yaw: theta, tint: paint(DARK_WOOD) });
      b.add(boxG(), painted, { position: at(r + 0.165, y + 0.04), scale: [0.3, 0.035, 0.02], yaw: theta, tint: paint(DARK_WOOD) });
    }
  }

  /**
   * One balcony per storey ring, above its window: a railed walkway all around
   * ('ring', top storey only), a railed perch over two or three wall facets with a
   * small door ('perch') or the plain stone ring on corbels ('ledge'). New floors
   * are thicker than the old ring and enclose it, so the two never z-fight.
   */
  private addBalconies(t: TowerParts) {
    const { R, H, storeys, openings } = t;
    const deck = this.detailChance(0.5) ? t.wood : t.stone, out = this.detailRand(0.55, 0.8), last = storeys.length - 1;
    // Free height above each floor: up to the next balcony's corbels, or the corbel table under the cornice.
    const room = (i: number) => (i === last ? H - 0.38 : storeys[i + 1].y + 0.66) - (storeys[i].y + 1.29);
    let lowerPerches = 0;
    const kinds = storeys.map((_, i) => {
      const roll = this.detailRand();
      let kind: string = i === last ? (roll < 0.55 ? 'ring' : roll < 0.85 ? 'perch' : 'ledge') : roll < 0.45 ? 'perch' : 'ledge';
      if (room(i) - 0.05 < 0.3) kind = 'ledge'; // no room for a railing under the cornice
      if (kind === 'perch' && i !== last && ++lowerPerches > 2) kind = 'ledge'; // keeps tall towers within budget
      return kind;
    });
    // At least one proper balcony; the lower storeys always have room.
    if (!kinds.some((kind) => kind !== 'ledge')) kinds[this.detailInt(0, last - 1)] = 'perch';
    this.balconies = kinds;
    kinds.forEach((kind, i) => {
      const floorY = storeys[i].y + 1.2, railH = Math.min(0.6, room(i) - 0.05);
      let span: number[] = null; // [from, to] of the floor, for the lantern and telescope
      if (kind === 'ledge') this.addCorbels(t, [0, 2, 4, 6, 8].map((k) => (k + 0.5) * FACET), floorY - 0.075, R * 1.02, 0.22, 0.12);
      else if (kind === 'ring') span = this.addRingBalcony(t, floorY, R + out, railH, deck);
      else span = this.addPerch(t, floorY, R + out, railH, room(i) >= 1.0, deck);
      openings.push(kind === 'perch'
        ? { theta: (span[0] + span[1]) / 2, y0: floorY - 0.15, y1: floorY + 0.15, spread: (span[1] - span[0]) / 2 }
        : { theta: 0, y0: floorY - 0.15, y1: floorY + 0.15, spread: Math.PI });
      if (!span) return;
      // Corner angles strictly inside the floor's span (all ten for a ring).
      const corners = kind === 'ring' ? [...Array(10).keys()].map((k) => k * FACET)
        : Array.from({ length: Math.round((span[1] - span[0]) / FACET) - 1 }, (_, k) => span[0] + (k + 1) * FACET);
      if (this.detailChance(0.5)) hangingLantern(t.b, t.painted, t.lamp, around(this.detailPick(corners), R + out - 0.18, floorY - 0.09), 0.12, 0.9);
      if (i === last && railH >= 0.4 && this.detailChance(0.5)) {
        const theta = this.detailPick(corners);
        telescope(t.b, t.painted, around(theta, R + out * 0.5, floorY + 0.09), theta);
      }
    });
  }

  /** Railed walkway all around the tower on curved corbels. Returns its angular span. */
  private addRingBalcony(t: TowerParts, floorY: number, outer: number, railH: number, deck: any) {
    t.b.add(cylG(), deck, { position: [0, floorY, 0], scale: [outer, 0.18, outer], tint: 0.9 });
    this.addShape('cylinder', { radius: outer, height: 0.18 }, [0, floorY, 0], null, 'balcony');
    const posts = Array.from({ length: 10 }, (_, k) => around(k * FACET, outer - 0.06, floorY + 0.09));
    this.addRailing(t, posts, railH, deck, true);
    const offset = this.detailInt(0, 1);
    this.addCorbels(t, [0, 2, 4, 6, 8].map((k) => (k + offset + 0.5) * FACET), floorY - 0.09, outer * 0.94 - 0.05, 0.45, 0.14);
    return [0, Math.PI * 2];
  }

  /**
   * Railed platform over two or three wall facets, on one corbel per facet, with
   * a small arched door onto it when there is head room. The door goes on a
   * facet clear of the windows above and below. Returns the platform's span.
   */
  private addPerch(t: TowerParts, floorY: number, outer: number, railH: number, withDoor: boolean, deck: any) {
    const { b, R, openings } = t;
    const facets = this.detailInt(2, 3), first = this.detailInt(0, 9), doorFacet = Math.floor(facets / 2);
    const floorTop = floorY + 0.09;
    let start = first, doorTheta = null;
    for (let step = 0; step < 10 && withDoor && doorTheta === null; step++) {
      const theta = ((first + step + doorFacet) % 10 + 0.5) * FACET;
      if (isFree(openings, theta, floorTop, floorTop + 1, 0.35)) { start = (first + step) % 10; doorTheta = theta; }
    }
    const from = start * FACET, to = (start + facets) * FACET;
    const slab = sectorSlab(R * 0.85, outer, from, to, 0.18);
    b.add(slab.geometry, deck, { position: [0, floorY, 0], tint: 0.9 });
    slab.geometry.dispose();
    this.addShape('convex', { points: slab.points.map(([x, y, z]) => [x, y + floorY, z]) }, [0, 0, 0], null, 'balcony');
    // Posts on the outer edge every half facet, and rails back into the wall at both ends.
    const posts = Array.from({ length: facets * 2 + 1 }, (_, k) => around(from + (k * FACET) / 2, outer - 0.06, floorTop));
    this.addRailing(t, posts, railH, deck, false);
    for (const [end, post] of [[from, posts[0]], [to, posts[posts.length - 1]]] as [number, XYZ][]) {
      for (const [height, thickness] of [[railH - 0.03, 0.06], [railH * 0.45, 0.04]]) {
        beam(b, deck, [post[0], floorTop + height, post[2]], around(end, R - 0.03, floorTop + height), thickness, 0.9);
      }
    }
    this.addCorbels(t, Array.from({ length: facets }, (_, k) => from + (k + 0.5) * FACET), floorY - 0.09, outer - 0.1, 0.45, 0.14);
    if (doorTheta !== null) {
      const r = R * Math.cos(FACET / 2); // the flat facet's distance from the axis
      b.add(archedPanelG(1.2), t.wood, { position: around(doorTheta, r + 0.01, floorTop), scale: [0.5, 0.5, 0.06], yaw: doorTheta, tint: 0.6 });
      b.add(archBandG(0.8), t.stone, { position: around(doorTheta, r + 0.03, floorTop + 0.6), scale: [0.31, 0.31, 0.08], yaw: doorTheta, tint: 1.05 });
      for (const side of [-0.279, 0.279]) {
        b.add(boxG(), t.stone, { position: around(doorTheta, r + 0.03, floorTop + 0.3, side), scale: [0.062, 0.6, 0.08], yaw: doorTheta, tint: 1.05 });
      }
      openings.push({ theta: doorTheta, y0: floorTop, y1: floorTop + 1, spread: 0.35 });
    }
    return [from, to];
  }

  /** Posts standing at `posts` (floor level) joined by a top rail, plus a middle rail on open (perch) railings. */
  private addRailing(t: TowerParts, posts: XYZ[], railH: number, deck: any, loop: boolean) {
    const tint = this.detailRand(0.85, 1.05);
    for (const [x, y, z] of posts) t.b.add(boxG(), deck, { position: [x, y + railH / 2, z], scale: [0.07, railH, 0.07], tint });
    const spans = loop ? posts.length : posts.length - 1;
    for (let i = 0; i < spans; i++) {
      const [x0, y0, z0] = posts[i], [x1, y1, z1] = posts[(i + 1) % posts.length];
      beam(t.b, deck, [x0, y0 + railH - 0.03, z0], [x1, y1 + railH - 0.03, z1], 0.06, tint);
      if (!loop) beam(t.b, deck, [x0, y0 + railH * 0.45, z0], [x1, y1 + railH * 0.45, z1], 0.04, tint);
    }
  }

  /** Curved stone corbels on the flat wall facets at `thetas`, top at `top`, from inside the wall out to `reach`. */
  private addCorbels(t: TowerParts, thetas: number[], top: number, reach: number, drop: number, thickness: number) {
    const start = t.R * 0.92;
    for (const theta of thetas) {
      t.b.add(corbelG(), t.stone, { position: around(theta, start, top), scale: [reach - start, drop, thickness], yaw: theta - Math.PI / 2, tint: 0.8 });
    }
  }

  /** A ring of corbels under the cornice, so it reads as a corbelled parapet rather than a flat disc. */
  private addCorbelTable(t: TowerParts) {
    const drop = this.detailRand(0.25, 0.35);
    this.addCorbels(t, [...Array(10).keys()].map((k) => (k + 0.5) * FACET), t.H - 0.05, t.R * 1.25, drop, 0.16);
  }

  /** 3-5 sloped stone buttresses ("roots") around the foot of the tower, clear of the porch and the windows. */
  private addButtresses(t: TowerParts) {
    const { b, R, stone, storeys, openings } = t;
    const count = this.detailInt(3, 5), first = this.detailInt(0, 9);
    for (let i = 0; i < count; i++) {
      const theta = ((first + Math.round((i * 10) / count)) % 10 + 0.5) * FACET;
      const height = Math.min(storeys[0].y + 0.5, this.detailRand(1.4, 2.4)), out = this.detailRand(0.55, 0.85), thickness = this.detailRand(0.3, 0.42);
      if (angleGap(theta, DOOR_ANGLE) < 0.7 || !isFree(openings, theta, 0, height, 0.25)) continue;
      const foot = around(theta, R * 0.9, 0);
      b.add(buttressG(), stone, { position: foot, scale: [out, height, thickness], yaw: theta - Math.PI / 2, tint: 0.85, grime: true });
      // Same profile as a convex hull: x out from the wall, y up, z along the wall.
      const outward = [Math.sin(theta), 0, Math.cos(theta)], along = [-Math.cos(theta), 0, Math.sin(theta)];
      const points = BUTTRESS_PROFILE.flatMap(([px, py]) => [-0.5, 0.5].map((pz) => [0, 1, 2].map((axis) =>
        foot[axis] + px * out * outward[axis] + (axis === 1 ? py * height : 0) + pz * thickness * along[axis])));
      this.addShape('convex', { points }, [0, 0, 0], null, 'buttress');
      openings.push({ theta, y0: 0, y1: height, spread: 0.25 });
    }
  }

  /** 0-2 small lit round windows with a cross, on free wall facets near storey height. */
  private addRoundWindows(t: TowerParts) {
    const { b, R, stone, lamp, painted, storeys, openings } = t;
    const count = this.detailInt(0, 2), r = R * Math.cos(FACET / 2);
    for (let i = 0; i < count; i++) {
      const storey = this.detailPick(storeys), theta = (this.detailInt(0, 9) + 0.5) * FACET, y = storey.y + this.detailRand(-0.1, 0.2);
      if (!isFree(openings, theta, y - 0.3, y + 0.3, 0.2)) continue;
      b.add(ringG(), stone, { position: around(theta, r + 0.03, y), scale: [0.22, 0.22, 0.3], yaw: theta, tint: 1.05 });
      b.add(roundG(), lamp, { position: around(theta, r + 0.012, y), scale: [0.2, 0.2, 1], yaw: theta });
      b.add(boxG(), painted, { position: around(theta, r + 0.03, y), scale: [0.03, 0.38, 0.02], yaw: theta, tint: paint(DARK_WOOD) });
      b.add(boxG(), painted, { position: around(theta, r + 0.03, y), scale: [0.38, 0.03, 0.02], yaw: theta, tint: paint(DARK_WOOD) });
      openings.push({ theta, y0: y - 0.3, y1: y + 0.3, spread: 0.2 });
    }
  }

  /** Ivy climbing from the plinth up one side of the tower (on some seeds), wider at the bottom, around openings. */
  private addIvy(t: TowerParts) {
    if (!this.detailChance(0.45)) return;
    const { b, R, H, painted, openings } = t;
    const green = this.detailPick(IVY_GREENS), top = Math.min(0.7 * H, this.detailRand(2.5, 5.5));
    let theta = this.detailRand(0, Math.PI * 2);
    if (angleGap(theta, DOOR_ANGLE) < 0.8) theta += Math.PI;
    for (let y = 0.55; y < top; y += 0.34) {
      theta += this.detailRand(-0.08, 0.08);
      const clumps = Math.max(1, Math.round((1 - y / top) * 2.4));
      for (let j = 0; j < clumps; j++) {
        const a = theta + (j - (clumps - 1) / 2) * 0.22 + this.detailRand(-0.05, 0.05);
        const size = this.detailRand(0.22, 0.34) * (1 - (y / top) * 0.4), shade = this.detailRand(0.8, 1.15), variant = this.detailInt(0, 5);
        if (!isFree(openings, a, y - size, y + size, 0.12)) continue;
        // Flattened against the facet it grows on.
        const facetCentre = (Math.floor(a / FACET) + 0.5) * FACET;
        b.add(rockBlob(variant, 0, false), painted, {
          position: around(a, wallDistance(R, a) + 0.02, y), scale: [size * 1.3, size, 0.07], yaw: facetCentre, tint: paint(green, shade),
        });
      }
    }
  }
}

/**
 * Greek-style temple: three-stepped base, fluted columns with capitals on all
 * sides, a solid cella with a door, an entablature with triglyphs and a gabled
 * tiled roof with pediments front and back.
 *
 * Options: seed, columns (per long side, default 6, 3..10), width (default 6), depth (default 9).
 * Colliders follow each base tier, column, and roof component.
 */
export class Temple extends WorldModel {
  declare columns: any;
  constructor(options: any = {}) {
    super('Temple', options);
    const { width = 6, depth = 9 } = options;
    const n = WorldModel.clampInt(options.columns, 3, 10, 6);
    this.columns = n;
    const marble = this.surface('stone', 0xe8e2d4);
    this.skip(1);
    const roofMat = this.surface('shingle', 0xb5651d);
    const b = new MergeBuilder();
    const colH = 3.2, colR = 0.28, baseH = 0.6;
    for (let i = 0; i < 3; i++) {
      const g = 1.2 - i * 0.4;
      const position = [0, 0.1 + i * 0.2, 0], size = [width + g, 0.2, depth + g];
      b.add(boxG(), marble, { position, scale: size, tint: 0.86 + i * 0.05, grime: i === 0 });
      this.addShape('box', { size }, position, null, 'base');
    }
    const pts: number[][] = [];
    const front = Math.max(3, Math.round(width / 1.6));
    for (let i = 0; i < n; i++) {
      const z = -depth / 2 + 0.3 + ((depth - 0.6) * i) / (n - 1);
      pts.push([-width / 2 + 0.3, z], [width / 2 - 0.3, z]);
    }
    for (let i = 1; i < front - 1; i++) {
      const x = -width / 2 + 0.3 + ((width - 0.6) * i) / (front - 1);
      pts.push([x, -depth / 2 + 0.3], [x, depth / 2 - 0.3]);
    }
    for (const [x, z] of pts) {
      const t = this.rand(0.92, 1.05);
      b.add(flutedG(), marble, { position: [x, baseH + 0.12 + (colH - 0.34) / 2, z], scale: [colR, colH - 0.34, colR], tint: t, uv: 'cyl' });
      b.add(cylG(), marble, { position: [x, baseH + 0.06, z], scale: [colR * 1.3, 0.12, colR * 1.3], tint: t * 0.95 });
      b.add(coneG(), marble, { position: [x, baseH + colH - 0.17, z], scale: [colR * 1.25, -0.14, colR * 1.25], tint: t });
      b.add(boxG(), marble, { position: [x, baseH + colH - 0.05, z], scale: [colR * 2.5, 0.1, colR * 2.5], tint: t * 1.03 });
      this.addShape('cylinder', { radius: colR, height: colH - 0.34 }, [x, baseH + 0.12 + (colH - 0.34) / 2, z], null, 'column');
      this.addShape('cylinder', { radius: colR * 1.3, height: 0.12 }, [x, baseH + 0.06, z], null, 'column-base');
      this.addShape('cone', { radius: colR * 1.25, height: 0.14 }, [x, baseH + colH - 0.17, z],
        new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI), 'capital');
      this.addShape('box', { size: [colR * 2.5, 0.1, colR * 2.5] }, [x, baseH + colH - 0.05, z], null, 'capital');
    }
    const cw = width - 1.8, cd = depth - 1.8;
    b.add(boxG(), marble, { position: [0, baseH + colH / 2, -0.2], scale: [cw, colH, cd - 0.4], tint: 0.95 });
    const door = material(0x2a2018, true, true);
    b.add(boxG(), door, { position: [0, baseH + 1.1, -0.2 + (cd - 0.4) / 2 + 0.01], scale: [1.1, 2.2, 0.04] });
    b.add(boxG(), marble, { position: [0, baseH + 2.3, -0.2 + (cd - 0.4) / 2 + 0.04], scale: [1.5, 0.2, 0.08], tint: 1.05 });
    // Entablature: architrave, frieze with triglyphs, cornice.
    const ey = baseH + colH;
    this.addShape('box', { size: [width, 0.6, depth] }, [0, ey + 0.3, 0], null, 'entablature');
    this.addShape('box', { size: [width + 0.4, 0.12, depth + 0.4] }, [0, ey + 0.66, 0], null, 'cornice');
    b.add(boxG(), marble, { position: [0, ey + 0.15, 0], scale: [width, 0.3, depth], tint: 1.02 });
    b.add(boxG(), marble, { position: [0, ey + 0.45, 0], scale: [width - 0.04, 0.3, depth - 0.04], tint: 0.92 });
    const tri = material(0x8a8a90, true, true);
    for (const sz of [-1, 1]) for (let i = 0; i <= front * 2 - 2; i++) {
      const x = -width / 2 + 0.3 + ((width - 0.6) * i) / (front * 2 - 2);
      b.add(boxG(), tri, { position: [x, ey + 0.45, sz * (depth / 2 - 0.01)], scale: [0.16, 0.26, 0.04] });
    }
    for (const sx of [-1, 1]) for (let i = 0; i <= n * 2 - 2; i++) {
      const z = -depth / 2 + 0.3 + ((depth - 0.6) * i) / (n * 2 - 2);
      b.add(boxG(), tri, { position: [sx * (width / 2 - 0.01), ey + 0.45, z], scale: [0.04, 0.26, 0.16] });
    }
    b.add(boxG(), marble, { position: [0, ey + 0.66, 0], scale: [width + 0.4, 0.12, depth + 0.4], tint: 1.08 });
    // Gable roof: pediment prism (marble, recessed tympanum) and two tiled slopes along Z.
    const pedH = 1.1, ry = ey + 0.72, W = width + 0.4, half = W / 2;
    const gx = (W - 0.1) / 2, gz = (depth + 0.3) / 2;
    this.addShape('convex', { points: [
      [-gx, ry, -gz], [gx, ry, -gz], [-gx, ry, gz], [gx, ry, gz],
      [0, ry + pedH, -gz], [0, ry + pedH, gz],
    ] }, [0, 0, 0], null, 'roof');
    b.add(prismG(), marble, { position: [0, ry, 0], scale: [W - 0.1, pedH, depth + 0.3], tint: 1.04 });
    for (const sz of [-1, 1]) {
      b.add(prismG(), material(0xc8c0b0, true, true), { position: [0, ry + 0.12, sz * (depth / 2 + 0.16)], scale: [W - 0.9, pedH - 0.32, 0.04] });
      b.add(cylG(), material(0xc9a24a, true, true), { position: [0, ry + pedH * 0.4, sz * (depth / 2 + 0.19)], scale: [0.25, 0.04, 0.25], quaternion: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2) });
      b.add(boxG(), marble, { position: [0, ry + pedH + 0.12, sz * (depth / 2 + 0.2)], scale: [0.25, 0.3, 0.1] });
      this.addShape('box', { size: [0.25, 0.3, 0.1] }, [0, ry + pedH + 0.12, sz * (depth / 2 + 0.2)], null, 'finial');
    }
    const slope = Math.atan2(pedH, half), len = Math.hypot(pedH, half) + 0.25;
    for (const sx of [-1, 1]) {
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -sx * slope);
      const position = [sx * (half / 2 + 0.08), ry + pedH / 2 + 0.08, 0], size = [len, 0.12, depth + 0.7];
      b.add(boxG(), roofMat, { position, scale: size, quaternion: q });
      this.addShape('box', { size }, position, q, 'roof');
    }
    const ridge = [0, ry + pedH + 0.06, 0], ridgeRotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    b.add(cylG(), roofMat, { position: ridge, scale: [0.12, depth + 0.7, 0.12], quaternion: ridgeRotation, tint: 0.8 });
    this.addShape('cylinder', { radius: 0.12, height: depth + 0.7 }, ridge, ridgeRotation, 'roof');
    b.build(this);
    this.addShape('box', { size: [cw, colH, cd - 0.4] }, [0, baseH + colH / 2, -0.2], null, 'cella');
  }
}

/**
 * Obelisk: a tall four-sided tapering monolith on a stepped plinth with a
 * pyramidion tip, optionally with a glowing band.
 *
 * Options: seed, height (default 7), glow (glowing band, default false).
 * Colliders: 'plinth' box, 'shaft' box.
 */
export class Obelisk extends WorldModel {
  declare height: any;
  constructor(options: any = {}) {
    super('Obelisk', options);
    const { height = 7, glow = false } = options;
    this.height = height;
    const stone = this.surface('stone');
    const b = new MergeBuilder();
    const w = height * 0.11, tip = w * 1.6;
    b.add(boxG(), stone, { position: [0, 0.2, 0], scale: [w * 3.2, 0.4, w * 3.2], tint: 0.85, grime: true });
    b.add(boxG(), stone, { position: [0, 0.55, 0], scale: [w * 2.4, 0.3, w * 2.4], tint: 0.9 });
    const sh = height - 0.7 - tip;
    const taper = shared('struct:obelisk', () => {
      const g = new CylinderGeometry(0.7, 1, 1, 4, 1);
      g.rotateY(Math.PI / 4);
      return g;
    });
    b.add(taper, stone, { position: [0, 0.7 + sh / 2, 0], scale: [w * 0.9, sh, w * 0.9], tint: this.rand(0.95, 1.1), uv: 'cyl' });
    b.add(pyrG(), stone, { position: [0, 0.7 + sh + tip / 2, 0], scale: [w * 0.63, tip, w * 0.63], tint: 1.1 });
    if (glow) {
      const lamp = this.ownSurface('plaster', 0x7affd2, { glow: 1 });
      b.add(taper, lamp, { position: [0, 0.7 + sh * 0.6, 0], scale: [w * 0.82, 0.25, w * 0.82] });
    }
    b.build(this);
    this.addShape('box', { size: [w * 3.2, 0.4, w * 3.2] }, [0, 0.2, 0], null, 'plinth');
    this.addShape('box', { size: [w * 2.4, 0.3, w * 2.4] }, [0, 0.55, 0], null, 'plinth');
    const foot = w * 0.9 * Math.SQRT1_2, head = foot * 0.7, shoulder = height - tip;
    const ring = (r: number, y: number) => [[-r, y, -r], [-r, y, r], [r, y, -r], [r, y, r]];
    this.addShape('convex', { points: [...ring(foot, 0.7), ...ring(head, shoulder), [0, height, 0]] }, [0, 0, 0], null, 'shaft');
  }
}

/**
 * Portal: an arch of carved stone voussoirs with glowing runes and a keystone
 * gem, standing on a stepped dais between two pillars, filled with a swirling
 * translucent energy disc. The opening faces +Z.
 *
 * Options: seed, radius (inner ring radius, default 1.5), color (glow colour, default 0x6a5cff).
 * Colliders: 'pillar' boxes and a 'base' box (the opening stays passable).
 */
export class Portal extends WorldModel {
  declare radius: any;
  constructor(options: any = {}) {
    super('Portal', options);
    const { radius = 1.5, color = 0x6a5cff } = options;
    this.radius = radius;
    const stone = this.surface('stone');
    const b = new MergeBuilder();
    const y0 = radius + 0.4;
    b.add(boxG(), stone, { position: [0, 0.12, 0], scale: [radius * 2.9, 0.24, 1.4], grime: true, tint: 0.85 });
    b.add(boxG(), stone, { position: [0, 0.32, 0], scale: [radius * 2.6, 0.16, 1.0], tint: 0.92 });
    b.add(boxG(), stone, { position: [0, 0.08, 0.95], scale: [radius * 1.4, 0.16, 0.5], tint: 0.88 });
    const rune = shared(`struct:portal:rune:${color}`, () => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.3, flatShading: true, roughness: 1 }));
    for (const s of [-1, 1]) {
      const h = radius * 1.4 + this.rand(0, 0.5), x = s * (radius + 0.45);
      b.add(boxG(), stone, { position: [x, 0.4 + h / 2, 0], scale: [0.5, h, 0.5], tint: this.rand(0.9, 1.05) });
      b.add(boxG(), stone, { position: [x, 0.4 + h + 0.08, 0], scale: [0.62, 0.16, 0.62], tint: 1.05 });
      b.add(boxG(), stone, { position: [x, 0.48, 0], scale: [0.62, 0.16, 0.62], tint: 0.85 });
      b.add(pyrG(), stone, { position: [x, 0.4 + h + 0.3, 0], scale: [0.35, 0.3, 0.35], tint: 0.95 });
      for (let k = 0; k < 3; k++) b.add(boxG(), rune, { position: [x, 0.8 + k * h * 0.28, 0.255], scale: [0.12, 0.05 + 0.04 * (k % 2), 0.02], quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), k * 0.6) });
      this.addShape('box', { size: [0.5, h, 0.5] }, [x, 0.4 + h / 2, 0], null, 'pillar');
    }
    // Arch of wedge-shaped stones around the opening; every other stone carries a rune.
    const blocks = 14, ri = radius * 1.0, ro = radius * 1.32;
    const wedge = shared('struct:portal:wedge', () => {
      const a = Math.PI / blocks * 0.92, sh = new Shape();
      sh.moveTo(Math.cos(-a) * 1, Math.sin(-a) * 1); sh.lineTo(Math.cos(-a) * 1.32, Math.sin(-a) * 1.32);
      sh.lineTo(Math.cos(a) * 1.32, Math.sin(a) * 1.32); sh.lineTo(Math.cos(a) * 1, Math.sin(a) * 1);
      return new ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }).translate(0, 0, -0.25);
    });
    for (let i = 0; i < blocks; i++) {
      const a = (i / blocks) * Math.PI * 2 + Math.PI / 2;
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), a);
      const key = i === 0;
      b.add(wedge, stone, { position: [0, y0, 0], scale: [radius * (key ? 1.06 : 1), radius * (key ? 1.06 : 1), key ? 1.3 : 1], quaternion: q, tint: (i % 2 ? 0.88 : 1) * this.rand(0.95, 1.05) });
      if (i % 2 === 1) {
        const rm = (ri + ro) / 2;
        b.add(boxG(), rune, { position: [Math.cos(a) * rm, y0 + Math.sin(a) * rm, 0.27], scale: [0.14, 0.05, 0.02], quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), a + (i % 4 === 1 ? 0.5 : -0.5)) });
        b.add(boxG(), rune, { position: [Math.cos(a) * rm, y0 + Math.sin(a) * rm, -0.27], scale: [0.14, 0.05, 0.02], quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), a) });
      }
    }
    b.add(shared('struct:gem', () => new SphereGeometry(1, 4, 2)), rune, { position: [0, y0 + ro + 0.12, 0.34], scale: [0.16, 0.24, 0.1] });
    b.build(this);
    // Energy: a translucent disc, a brighter additive swirl and a glowing inner rim.
    const ringMat = shared(`struct:portal:ring:${color}`, () => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, roughness: 1 }));
    const ring = this.addMesh(torusG(), ringMat, [0, y0, 0], [radius * 1.0, radius * 1.0, 0.6]);
    ring.userData.portalRing = true;
    ring.castShadow = false;
    const discMat = shared(`struct:portal:disc:${color}`, () => {
      const m = material(color, false).clone();
      m.emissive.set(color);
      m.emissiveIntensity = 0.9;
      m.transparent = true;
      m.opacity = 0.45;
      m.depthWrite = false;
      m.side = DoubleSide;
      return m;
    });
    const disc = shared('struct:portal:discGeo', () => {
      const g = new CylinderGeometry(1, 1, 0.04, 24);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const d = this.addMesh(disc, discMat, [0, y0, 0], [radius * 0.98, radius * 0.98, 1]);
    d.castShadow = false;
    const swirlMat = shared(`struct:portal:swirl:${color}`, () => new MeshStandardMaterial({
      color: 0xffffff, emissive: color, emissiveIntensity: 1.2, transparent: true, opacity: 0.55, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, roughness: 1,
    }));
    const swirl = shared('struct:portal:swirlGeo', () => {
      // Three spiral arms winding into the centre.
      const pos: number[] = [];
      for (let arm = 0; arm < 3; arm++) {
        for (let k = 0; k < 24; k++) {
          const t0 = k / 24, t1 = (k + 1) / 24;
          const p = (t: number, w: number) => {
            const a = arm * (Math.PI * 2 / 3) + t * Math.PI * 2.2, r = 0.95 * (1 - t) + 0.04;
            const rr = r + w * 0.12 * (1 - t);
            return [Math.cos(a) * rr, Math.sin(a) * rr, 0.03];
          };
          const a0 = p(t0, -1), a1 = p(t0, 1), b0 = p(t1, -1), b1 = p(t1, 1);
          pos.push(...a0, ...a1, ...b1, ...a0, ...b1, ...b0);
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    });
    const sw = this.addMesh(swirl, swirlMat, [0, y0, 0], [radius, radius, 1]);
    sw.castShadow = false;
    sw.userData.portalSwirl = true;
    this.addShape('box', { size: [radius * 2.6, 0.4, 1.0] }, [0, 0.2, 0], null, 'base');
  }
}

/**
 * Ruins: crumbling walls with broken, mossy tops, stumps of fluted columns
 * (with fallen drums and capitals beside them), and half-buried rubble and
 * grass scattered around the origin.
 *
 * Options: seed, complexity (0..4, default 1; more walls, columns, rubble),
 * radius (default 4).
 * Colliders: 'wall' boxes (rotated), 'column' cylinders, 'rubble' boxes.
 */
export class Ruins extends WorldModel {
  declare complexity: any;
  constructor(options: any = {}) {
    super('Ruins', options);
    const c = WorldModel.clampInt(options.complexity, 0, 4, 1);
    this.complexity = c;
    const R = options.radius ?? 4;
    const stone = this.surface('stone');
    this.skip(1);
    const brick = this.surface('brick');
    const rock = this.surface('rock', 0x9a9890);
    const b = new MergeBuilder();
    const ns = noiseSeed(this, 7);
    // Moss creeps over the top of every block and darkens the foot.
    const mossy = (top: number, k: number) => (x: number, y: number, z: number) => {
      const m = Math.max(0, Math.min(1, (y - (top - 0.18)) / 0.18)) * (0.6 + 0.4 * noise3(x * 2, y * 2, z * 2, ns));
      return [k * (1 - 0.35 * m), k * (1 - 0.05 * m), k * (1 - 0.45 * m)];
    };
    const walls = 1 + c * 2, cols = c * 2, rubble = 3 + c * 4;
    for (let i = 0; i < walls; i++) {
      const a = (i / walls) * Math.PI * 2 + this.rand(-0.3, 0.3);
      const d = R * this.rand(0.4, 0.9);
      const len = this.rand(1.6, 3.2), h = this.rand(0.7, 2.6), t = 0.4;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, yaw = -a + Math.PI / 2 + this.rand(-0.2, 0.2);
      const mat = i % 2 ? brick : stone, tint = this.rand(0.8, 1);
      // The wall is a row of columns of masonry broken off at falling heights.
      const k = Math.max(3, Math.round(len / 0.45)), seg = len / k, dir = [Math.cos(yaw), -Math.sin(yaw)];
      const high = this.random() < 0.5 ? 1 : -1;
      for (let j = 0; j < k; j++) {
        const f = (j + 0.5) / k, side = high > 0 ? f : 1 - f;
        const sh = h * Math.max(0.25, 1 - 0.75 * Math.pow(side, 1.3) + 0.15 * noise3(i * 3.1, j * 0.9, 0, ns));
        const off = (f - 0.5) * len;
        b.add(boxG(), mat, { position: [x + dir[0] * off, sh / 2, z + dir[1] * off], scale: [seg + 0.01, sh, t], yaw, grime: true, tint: mossy(sh, tint) });
        if (sh > h * 0.5 && j % 2 === 0) b.add(boxG(), mat, { position: [x + dir[0] * off, sh + 0.06, z + dir[1] * off], scale: [seg * 0.7, 0.12, t * 0.8], yaw: yaw + 0.1 * noise3(j, i, 2, ns), tint: mossy(sh + 0.12, tint * 0.95) });
      }
      // Coping stone and fallen blocks at the wall's foot.
      b.add(boxG(), mat, { position: [x + dir[0] * len * 0.55 * high + Math.sin(yaw) * 0.5, 0.12, z + dir[1] * len * 0.55 * high + Math.cos(yaw) * 0.5], scale: [0.45, 0.24, 0.35], yaw: yaw + 0.6, tint: mossy(0.24, tint * 0.9) });
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
      this.addShape('box', { size: [len, h, t] }, [x, h / 2, z], q, 'wall');
    }
    for (let i = 0; i < cols; i++) {
      const a = this.rand(0, Math.PI * 2), d = R * this.rand(0.2, 1);
      const h = this.rand(0.5, 2.4), r = this.rand(0.25, 0.35);
      const x = Math.cos(a) * d, z = Math.sin(a) * d, tint = this.rand(0.85, 1);
      b.add(cylG(), stone, { position: [x, 0.08, z], scale: [r * 1.35, 0.16, r * 1.35], grime: true, tint: tint * 0.9 });
      b.add(flutedG(), stone, { position: [x, 0.16 + (h - 0.16) / 2, z], scale: [r, h - 0.16, r], grime: true, tint: mossy(h, tint), uv: 'cyl' });
      // A fallen drum (or the capital) lying beside it.
      const fa = a + 1.3, fd = r * 2.6;
      if (i % 2 === 0) {
        b.add(flutedG(), stone, { position: [x + Math.cos(fa) * fd, r * 0.95, z + Math.sin(fa) * fd], scale: [r * 0.95, 0.9, r * 0.95], quaternion: new Quaternion().setFromEuler(new Euler(Math.PI / 2, fa, 0, 'YXZ')), tint: mossy(r * 1.9, tint * 0.95) });
      } else {
        b.add(boxG(), stone, { position: [x + Math.cos(fa) * fd, 0.08, z + Math.sin(fa) * fd], scale: [r * 2.4, 0.16, r * 2.4], yaw: fa, tint: mossy(0.16, tint) });
      }
      this.addShape('cylinder', { radius: r, height: h }, [x, h / 2, z], null, 'column');
    }
    for (let i = 0; i < rubble; i++) {
      const a = this.rand(0, Math.PI * 2), d = R * this.rand(0, 1.1);
      const s = this.rand(0.15, 0.45);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      // Half-sunk: the rubble rests on (and a little in) the ground.
      b.add(rockBlob(i % BLOB_VARIANTS, 1), rock, { position: [x, s * 0.2, z], scale: [s * 0.6, s * 0.5, s * 0.7], yaw: this.rand(0, 3), tint: mossy(s * 0.6, this.rand(0.7, 0.95)), detail: 3 });
      this.addShape('box', { size: [s, s * 0.8, s * 1.2] }, [x, s / 2, z], null, 'rubble');
    }
    // Grass tufts growing between the stones.
    const grass = material(0x6f9a3c, true, true);
    for (let i = 0; i < 4 + c * 3; i++) {
      const a = i * 2.39996, d = R * (0.3 + 0.7 * ((i * 0.618) % 1));
      for (let k = 0; k < 5; k++) {
        b.add(coneG(), grass, { position: [Math.cos(a) * d + 0.08 * Math.cos(k * 1.3), 0.13, Math.sin(a) * d + 0.08 * Math.sin(k * 1.3)], scale: [0.03, 0.26 + 0.06 * (k % 3), 0.03], quaternion: new Quaternion().setFromEuler(new Euler(0.3 * Math.cos(k * 2), 0, 0.3 * Math.sin(k * 2))), tint: 0.85 + 0.05 * k });
      }
    }
    b.build(this);
  }
}

/**
 * Gravestone: an upright bevelled headstone (round-topped, cross or slab)
 * with a carved inscription, on a grassy grave mound with flowers, leaning
 * a little with age.
 *
 * Options: seed, style ('round' | 'cross' | 'slab', default random from seed).
 * Collider: 'stone' box.
 */
export class Gravestone extends WorldModel {
  declare style: any;
  constructor(options: any = {}) {
    super('Gravestone', options);
    const styles = ['round', 'cross', 'slab'];
    const pick = Math.floor(this.rand(0, 3));
    this.style = styles.includes(options.style) ? options.style : styles[pick];
    const lean = this.rand(-0.08, 0.08), tint = this.rand(0.75, 1);
    const stone = this.surface('stone', 0xb8b8b0);
    const turf = this.surface('grass', 0x7aa04a);
    const b = new MergeBuilder();
    const ns = noiseSeed(this, 2);
    // Mound: a low grassy hump in front of the stone, with a few flowers.
    b.add(rockBlob(0, 1), turf, { position: [0, -0.03, 0.55], scale: [0.36, 0.12, 0.62], tint: (x, y, z) => 0.9 + 0.15 * noise3(x * 4, y * 4, z * 4, ns) });
    const petals = [0xf2f2f2, 0xe8c040, 0xd06080];
    for (let i = 0; i < 3; i++) {
      const fx = -0.22 + i * 0.2, fz = 0.45 + 0.3 * ((i * 0.618) % 1);
      b.add(cylG(), material(0x4a7a2a, true, true), { position: [fx, 0.15, fz], scale: [0.008, 0.14, 0.008] });
      b.add(sphG(), material(petals[i], true, true), { position: [fx, 0.23, fz], scale: [0.035, 0.02, 0.035] });
    }
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), lean).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean * 0.6));
    const moss = (x: number, y: number, z: number) => {
      const m = Math.max(0, 1 - y / 0.25) * (0.6 + 0.4 * noise3(x * 6, y * 6, z * 6, ns));
      return [tint * (1 - 0.3 * m), tint * (1 - 0.05 * m), tint * (1 - 0.4 * m)];
    };
    const opt = { quaternion: q, tint: moss, grime: true, uv: 'world' };
    const carve = material(0x3a3a3a, true, true);
    const place = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(q).toArray();
    let h = 0.9;
    if (this.style === 'cross') {
      const g = extrude('cross', () => {
        const c = new Shape();
        c.moveTo(-0.08, 0); c.lineTo(0.08, 0); c.lineTo(0.08, 0.58); c.lineTo(0.25, 0.58); c.lineTo(0.25, 0.72); c.lineTo(0.08, 0.72);
        c.lineTo(0.08, 0.9); c.lineTo(-0.08, 0.9); c.lineTo(-0.08, 0.72); c.lineTo(-0.25, 0.72); c.lineTo(-0.25, 0.58); c.lineTo(-0.08, 0.58); c.lineTo(-0.08, 0);
        return c;
      }, 0.1, 0.015);
      b.add(g, stone, opt);
      b.add(boxG(), stone, { position: [0, 0.06, 0], scale: [0.36, 0.12, 0.24], quaternion: q, tint: moss });
      b.add(torusG(), stone, { position: place(0, 0.65, 0), scale: [0.13, 0.13, 0.5], quaternion: q, tint: moss });
    } else if (this.style === 'round') {
      h = 0.85;
      const g = extrude('round', () => {
        const c = new Shape();
        c.moveTo(-0.3, 0); c.lineTo(0.3, 0); c.lineTo(0.3, 0.55); c.absarc(0, 0.55, 0.3, 0, Math.PI, false); c.lineTo(-0.3, 0);
        return c;
      }, 0.1, 0.02);
      b.add(g, stone, opt);
      b.add(sphG(), carve, { position: place(0, 0.62, 0.065), scale: [0.07, 0.07, 0.01], quaternion: q });
      for (let i = 0; i < 3; i++) b.add(boxG(), carve, { position: place(0, 0.45 - i * 0.09, 0.064), scale: [0.36 - i * 0.08, 0.025, 0.01], quaternion: q });
    } else {
      const g = extrude('slab', () => {
        const c = new Shape();
        c.moveTo(-0.3, 0); c.lineTo(0.3, 0); c.lineTo(0.3, 0.68); c.lineTo(0.18, 0.8); c.lineTo(-0.18, 0.8); c.lineTo(-0.3, 0.68); c.lineTo(-0.3, 0);
        return c;
      }, 0.12, 0.02);
      b.add(g, stone, opt);
      b.add(boxG(), carve, { position: place(0, 0.62, 0.074), scale: [0.08, 0.2, 0.01], quaternion: q });
      b.add(boxG(), carve, { position: place(0, 0.65, 0.074), scale: [0.18, 0.05, 0.01], quaternion: q });
      for (let i = 0; i < 2; i++) b.add(boxG(), carve, { position: place(0, 0.38 - i * 0.1, 0.074), scale: [0.34 - i * 0.1, 0.025, 0.01], quaternion: q });
    }
    b.build(this);
    this.addShape('box', { size: [0.6, h, 0.14] }, [0, h / 2, 0], null, 'stone');
  }
}

/**
 * Shrine: a small vermilion wooden shrine on a stone platform with front
 * steps: four posts on stone footings, tie beams, an altar with offerings and a
 * sacred rope, under a curved hip roof with upturned corners; two stone
 * lanterns flank the steps.
 *
 * Options: seed, lit (glowing lanterns, default true).
 * Colliders include the stepped platform, altar, roof cells and stone lanterns.
 */
export class Shrine extends WorldModel {
  constructor(options: any = {}) {
    super('Shrine', options);
    const { lit = true } = options;
    const stone = this.surface('stone');
    const wood = this.surface('planks', 0x8a2a24);
    this.skip(1);
    const roofMat = this.surface('shingle', 0x3a3a46);
    const b = new MergeBuilder();
    b.add(boxG(), stone, { position: [0, 0.15, 0], scale: [3, 0.3, 3], tint: 0.9, grime: true });
    b.add(boxG(), stone, { position: [0, 0.32, 0], scale: [2.7, 0.04, 2.7], tint: 1.05 });
    for (let i = 0; i < 2; i++) {
      const position = [0, 0.05 + i * 0.1, 1.85 - i * 0.18], size = [1.4, 0.1 + i * 0.1, 0.5 - i * 0.14];
      b.add(boxG(), stone, { position, scale: size, tint: 0.85 + i * 0.05 });
      this.addShape('box', { size }, position, null, 'step');
    }
    const red = material(0xb8322a, true, true), dark = material(0x2a2220, true, true);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      b.add(cylG(), stone, { position: [x * 0.9, 0.4, z * 0.9], scale: [0.18, 0.16, 0.18], tint: 0.95 });
      b.add(cylG(), wood, { position: [x * 0.9, 1.3, z * 0.9], scale: [0.12, 2, 0.12], uv: 'cyl' });
      this.addShape('cylinder', { radius: 0.12, height: 2 }, [x * 0.9, 1.3, z * 0.9], null, 'post');
    }
    // Tie beams (nuki) and the head beam.
    for (const z of [-0.9, 0.9]) {
      b.add(boxG(), red, { position: [0, 2.05, z], scale: [2.1, 0.14, 0.1] });
      b.add(boxG(), red, { position: [0, 1.75, z], scale: [1.9, 0.08, 0.07], tint: 0.9 });
    }
    for (const x of [-0.9, 0.9]) b.add(boxG(), red, { position: [x, 2.05, 0], scale: [0.1, 0.14, 2.1] });
    b.add(boxG(), wood, { position: [0, 2.2, 0], scale: [2.3, 0.12, 2.3], tint: 0.85 });
    this.addShape('box', { size: [2.3, 0.12, 2.3] }, [0, 2.2, 0], null, 'beam');
    // Sacred rope across the front with paper streamers.
    const rope = material(0xd8c08a, true, true);
    for (let i = 0; i < 6; i++) {
      const t = i / 5, x = -0.8 + t * 1.6, y = 1.95 - 0.12 * Math.sin(Math.PI * t);
      b.add(sphG(), rope, { position: [x, y, 0.97], scale: [0.18, 0.06, 0.06], yaw: 0, tint: 0.95 + 0.05 * (i % 2) });
      if (i > 0 && i < 5) b.add(boxG(), material(0xf6f2ea, true, true), { position: [x, y - 0.15, 0.98], scale: [0.06, 0.2, 0.01], quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.15 * (i % 2 ? 1 : -1)) });
    }
    // Altar: plinth, offering box with a gold trim, a bowl, a glowing orb.
    b.add(boxG(), stone, { position: [0, 0.45, -0.55], scale: [1.3, 0.3, 0.8], tint: 0.95 });
    b.add(boxG(), wood, { position: [0, 0.85, -0.55], scale: [1.1, 0.5, 0.6], tint: 0.9 });
    this.addShape('box', { size: [1.3, 0.3, 0.8] }, [0, 0.45, -0.55], null, 'altar');
    this.addShape('box', { size: [1.16, 0.53, 0.66] }, [0, 0.865, -0.55], null, 'altar');
    b.add(boxG(), material(0xc9a24a, true, true), { position: [0, 1.11, -0.55], scale: [1.16, 0.04, 0.66] });
    b.add(boxG(), dark, { position: [0, 0.85, -0.24], scale: [0.6, 0.3, 0.02] });
    b.add(cylG(), material(0xd8d2c4, true, true), { position: [-0.3, 1.17, -0.5], scale: [0.12, 0.08, 0.12] });
    const lamp = lit ? this.ownSurface('plaster', 0xffc060, { glow: 0.9 }) : stone;
    b.add(sphG(), lamp, { position: [0.25, 1.24, -0.55], scale: [0.13, 0.13, 0.13] });
    // Roof: curved hip roof with a ridge and finial.
    const roof = curvedRoof(3.2, 3.2, 1.1 * this.rand(0.95, 1.1), 0.35);
    b.add(roof.top, roofMat, { position: [0, 2.28, 0], uv: 'world' });
    b.add(roof.under, wood, { position: [0, 2.28, 0], tint: 0.7, uv: 'world' });
    for (const cell of roof.cells) {
      const points = cell.map(([x, y, z]) => [x, y + 2.28, z]);
      this.addShape('convex', { points }, [0, 0, 0], null, 'roof');
    }
    roof.top.dispose(); roof.under.dispose();
    b.add(cylG(), dark, { position: [0, 2.28 + 1.05, 0], scale: [0.1, 0.25, 0.1] });
    b.add(sphG(), material(0xc9a24a, true, true), { position: [0, 2.28 + 1.25, 0], scale: [0.09, 0.12, 0.09] });
    this.addShape('cylinder', { radius: 0.1, height: 0.45 }, [0, 2.28 + 1.145, 0], null, 'finial');
    // Stone lanterns (toro) on either side of the steps.
    const glow = lit ? this.ownSurface('plaster', 0xffc060, { glow: 0.9 }) : stone;
    for (const s of [-1, 1]) {
      const x = s * 1.15, z = 2.0;
      b.add(boxG(), stone, { position: [x, 0.06, z], scale: [0.38, 0.12, 0.38], tint: 0.85, grime: true });
      b.add(cylG(), stone, { position: [x, 0.35, z], scale: [0.07, 0.5, 0.07], uv: 'cyl' });
      b.add(boxG(), stone, { position: [x, 0.63, z], scale: [0.3, 0.06, 0.3] });
      b.add(boxG(), glow, { position: [x, 0.77, z], scale: [0.2, 0.22, 0.2] });
      for (const cx of [-1, 1]) for (const cz of [-1, 1]) b.add(boxG(), stone, { position: [x + cx * 0.1, 0.77, z + cz * 0.1], scale: [0.04, 0.22, 0.04] });
      b.add(pyrG(), stone, { position: [x, 0.98, z], scale: [0.32, 0.2, 0.32] });
      b.add(sphG(), stone, { position: [x, 1.1, z], scale: [0.05, 0.06, 0.05] });
      this.addShape('box', { size: [0.38, 0.12, 0.38] }, [x, 0.06, z], null, 'lantern');
      this.addShape('cylinder', { radius: 0.07, height: 0.5 }, [x, 0.35, z], null, 'lantern');
      this.addShape('box', { size: [0.3, 0.56, 0.3] }, [x, 0.88, z], null, 'lantern');
    }
    b.build(this);
    this.addShape('box', { size: [3, 0.3, 3] }, [0, 0.15, 0], null, 'platform');
  }
}

/**
 * Pyramid: a stepped (or smooth) sandstone pyramid.
 *
 * Options: seed, size via `base` (side length, default 10), height (default 0.65 * base),
 * steps (0..12, default random 6..10; 0 = smooth sides).
 * Colliders: 'step' boxes (one per tier) or one 'pyramid' convex when smooth.
 */
export class Pyramid extends WorldModel {
  declare steps: any;
  constructor(options: any = {}) {
    super('Pyramid', options);
    const base = options.base ?? 10;
    const height = options.height ?? base * 0.65;
    const steps = WorldModel.clampInt(options.steps, 0, 12, 6 + Math.floor(this.rand(0, 5)));
    this.steps = steps;
    const sand = this.surface('stone', 0xd9b878);
    const b = new MergeBuilder();
    if (steps === 0) {
      b.add(pyrG(), sand, { position: [0, height / 2, 0], scale: [base / 1.4142, height, base / 1.4142], grime: true });
      b.build(this);
      const h = base / 2;
      this.addShape('convex', { points: [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h], [0, height, 0]] }, [0, 0, 0], null, 'pyramid');
      return;
    }
    const sh = height / steps;
    for (let i = 0; i < steps; i++) {
      const w = base * (1 - i / steps);
      b.add(boxG(), sand, { position: [0, sh * i + sh / 2, 0], scale: [w, sh, w], tint: this.rand(0.88, 1.05), grime: i === 0 });
      this.addShape('box', { size: [w, sh, w] }, [0, sh * i + sh / 2, 0], null, 'step');
    }
    b.build(this);
  }
}
