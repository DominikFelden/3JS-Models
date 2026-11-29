/**
 * Homestead structures for a medieval survival homestead: palisade wall segments, a palisade gateway with a
 * counterweight-lifted leaf, and a woodshed full of split firewood. The theme is inspired by Polyfork's
 * "Chronos Hearth" homestead kit; every shape here is an original procedural design in the style of
 * `MedievalBuildings.ts` and `MedievalProps.ts`.
 *
 * Conventions shared by all models in this file:
 *  - +Z is the front (the outside of a palisade). Models stand on y = 0; posts sink up to 5 cm into the ground.
 *  - The base stream (`rand` / `random`) picks dimensions and structural variants first, before any loop whose
 *    length depends on an option, so `length`, `open` or `fill` never change which variant a
 *    seed builds. Jitter and tints of repeated small parts come from the detail stream.
 *  - All timber shares one bark, one end-grain (`grain`) and one plank material, and small coloured parts
 *    are vertex-coloured on one white `paint` material, so every model stays at or below 10 materials
 *    (= draw calls).
 */
import {
  CircleGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry,
  Matrix4, MeshStandardMaterial, Quaternion, Vector2, Vector3,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import { MergeBuilder, WorldModel, material, shared } from '../WorldModel.ts';
import { beam, block, box, dimension, prism } from './medievalParts.ts';
import type { MedievalOptions, XYZ } from './medievalParts.ts';
import { BLOB_VARIANTS, rockBlob, trianglesGeometry } from './terrain.ts';

type RGB = [number, number, number];
/** Vertex tint as `MergeBuilder.add` takes it (`detailTint()` returns a plain number[]). */
type Tint = number | number[] | ((x: number, y: number, z: number) => number | number[]);

const UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);
/** Half turn about Z: flips a part onto the other end of a log without twisting its 7 corners out of line. */
const FLIP = new Quaternion().setFromAxisAngle(Z_AXIS, Math.PI);
/** Bark texture variants without the white birch picture: homestead timber is pine, spruce and oak. */
const TIMBER_BARK = [0, 1, 2, 4];

// Small per-seed palettes (3-4 colours each), so a whole world only ever creates a handful of materials.
const PLANK_COLOURS = [null, 0x8b7d6b, 0x6e4e34]; // the texture's own colourway, weathered grey, dark oak
const THATCH_COLOURS = [0xb48b4b, 0xa08455, 0xc29a5a, 0x8f7a58];
const DAUB_COLOURS = [0xd9ccb0, 0xcdb48c, 0xc2b8a6, 0xe0d3bd];
const CLAY_COLOURS = [0xb5835a, 0xa86f4c, 0xc29a6e];
const MORTAR_COLOURS = [0xe4ddd0, 0xd3cab8, 0xdcc9a8];
const EARTH_COLOURS = [0x5b4a3c, 0x66503d, 0x4f4236];
// Vertex tints on the white `paint` material (free: no extra material).
const WITHY_COLOURS = [0x8a6a45, 0x7d7656, 0x9a7b52, 0x6e5a44];
const SAUSAGE_COLOURS = [0x7a3a26, 0x8a4a2c, 0x5e2f22, 0x9a5a35];
const HERB_COLOURS = [0x6b7d3f, 0x7f8a4a, 0x8a7a3e, 0x5f6e3a];
const GARLIC = 0xe6dcc4;
/** Rope is the end-grain material tinted greyer, so ropes never add a draw call. */
const ROPE: RGB = [0.74, 0.8, 0.84];

// ---------------------------------------------------------------------------------------------------------------
// Shared geometry (cached once for all models) and materials
// ---------------------------------------------------------------------------------------------------------------

/** Open 7-sided tube (radius 1, height 1, centred) for logs and poles; ends get `logEnd` grain or stay hidden. */
const logTube = () => shared('homestead:log', () => new CylinderGeometry(1, 1, 1, 7, 1, true));
/** 7-sided disc facing +Y whose corners line up with `logTube`, for sawn log ends. */
const endDisc = () => shared('homestead:end', () => new CircleGeometry(1, 7, -Math.PI / 2).rotateX(-Math.PI / 2));
/** Thin 5-sided open tube for sticks, rungs and ropes (their ends are too small to see). */
const rod = () => shared('homestead:rod', () => new CylinderGeometry(1, 1, 1, 5, 1, true));
/** Closed 7-sided cylinder (ridge rolls, bundles). */
const drum = () => shared('homestead:drum', () => new CylinderGeometry(1, 1, 1, 7, 1));
/** Open cone standing on y = 0 with its point at y = 1: the hewn point that sits on a `logTube`. */
const point = () => shared('homestead:point', () => new ConeGeometry(1, 1, 7, 1, true).translate(0, 0.5, 0));
/** Closed 6-sided cone standing on y = 0: herb bundles, heaps of sand and powder. */
const cone = () => shared('homestead:cone', () => new ConeGeometry(1, 1, 6).translate(0, 0.5, 0));
/** 20-triangle ball: stones, sausages, garlic, charcoal and foliage clumps. */
const lump = () => shared('homestead:lump', () => new IcosahedronGeometry(1, 0));
/** Triangular prism (base on y = 0, point at y = 1): sawtooth board tops and gable infills. */
const tooth = () => shared('homestead:tooth', () => prism([[-0.5, 0], [0.5, 0], [0, 1]]));
const lathe = (key: string, profile: [number, number][], segments = 7) =>
  shared(`homestead:${key}`, () => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments));

/** End grain, hewn faces, rungs and rope: one vertex-tinted material. */
const grain = () => material(0xc9a574, true, true);
const iron = () => material(0x403833, true);
/** Soot black: dark openings, charcoal and burnt wood (the same material as `WorldModel.addDoor`'s ironwork). */
const soot = () => material(0x25211e, true);
/** White, vertex-coloured: small goods take their colour from the tint (see `rgb`). */
const paint = () => material(0xffffff, true, true);
/** Glowing embers: lit kiln vents and fire beds. */
const ember = () => shared('homestead:ember', () => new MeshStandardMaterial({
  color: 0xffa24a, emissive: 0xff6a1c, emissiveIntensity: 1.2, flatShading: true, roughness: 1,
}));

const _colour = new Color();
/** Linear [r, g, b] of an sRGB hex colour times `k`: vertex colours are linear, so `paint` tints need this. */
function rgb(hex: number, k = 1): RGB {
  _colour.setHex(hex);
  return [_colour.r * k, _colour.g * k, _colour.b * k];
}
const times = (tint: number | number[], k: number): RGB =>
  (typeof tint === 'number' ? [tint * k, tint * k, tint * k] : [tint[0] * k, tint[1] * k, tint[2] * k]);
/** Palette entry from the base stream (structural choices). */
const pick = <T>(model: WorldModel, list: T[]): T => list[Math.floor(model.random() * list.length)];

/** Custom triangle soups need a uv attribute to merge with the primitives on untextured materials. */
function withUV(geometry: BufferGeometry) {
  geometry.setAttribute('uv', new Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
  return geometry;
}

/**
 * Split firewood billet: a triangular prism along Z (side 1, centroid at the origin) in parts, so the bark face,
 * the split faces and the two sawn ends each get their own material or tint, and buried billets can skip faces.
 */
const billet = () => shared('homestead:billet', () => {
  const h = Math.sqrt(3) / 2;
  const corner = (x: number, y: number) => [[x, y, -0.5], [x, y, 0.5]];
  const [a0, a1] = corner(-0.5, -h / 3), [b0, b1] = corner(0.5, -h / 3), [c0, c1] = corner(0, (2 * h) / 3);
  const side = (p0, p1, q0, q1) => [[p0, q0, q1], [p0, q1, p1]];
  return {
    bark: withUV(trianglesGeometry(side(a0, a1, b0, b1))),
    split: withUV(trianglesGeometry([...side(b0, b1, c0, c1), ...side(c0, c1, a0, a1)])),
    front: withUV(trianglesGeometry([[a1, b1, c1]])),
    back: withUV(trianglesGeometry([[a0, c0, b0]])),
  };
});

// ---------------------------------------------------------------------------------------------------------------
// Placement helpers
// ---------------------------------------------------------------------------------------------------------------

const yawRotation = (yaw: number) => new Quaternion().setFromAxisAngle(UP, yaw);
const facing = (direction: XYZ) => new Quaternion().setFromUnitVectors(UP, new Vector3(...direction).normalize());

/** Midpoint, length and the rotation turning +Y onto the segment `from` → `to`. */
function span(from: XYZ, to: XYZ) {
  const start = new Vector3(...from), axis = new Vector3(...to).sub(start);
  const length = axis.length();
  return {
    middle: start.addScaledVector(axis, 0.5).toArray() as XYZ,
    length,
    rotation: new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length || 1)),
  };
}

/** Point on a wall face: `u` along the wall, `y` up, `n` out of it (the face looks towards `yaw`, 0 = +Z). */
function onFace(origin: XYZ, yaw: number, u: number, y: number, n: number): XYZ {
  return [origin[0] + Math.cos(yaw) * u + Math.sin(yaw) * n, origin[1] + y, origin[2] - Math.sin(yaw) * u + Math.cos(yaw) * n];
}

/** Local frame turned by `yaw` about Y with its origin at `origin`: maps local points and rotations to model space. */
function frameAt(origin: XYZ, yaw = 0) {
  const turn = yawRotation(yaw), base = new Vector3(...origin);
  return {
    point: (local: XYZ): XYZ => new Vector3(...local).applyQuaternion(turn).add(base).toArray() as XYZ,
    rotation: (local?: Quaternion) => (local ? turn.clone().multiply(local) : turn.clone()),
  };
}

/** Round log or pole (bark tube) from `from` to `to`. Ends stay open: cap them with `logEnd` where they show. */
function log(b: MergeBuilder, bark: Material, from: XYZ, to: XYZ, radius: number, tint: Tint = 1, grime = false) {
  const { middle, length, rotation } = span(from, to);
  b.add(logTube(), bark, { position: middle, scale: [radius, length, radius], quaternion: rotation, tint, grime, uv: 'cyl' });
  return rotation;
}

/** Sawn log end: an end-grain disc (rotation maps +Y to the outward axis), bright at the heart, darker at the rim. */
function logEnd(b: MergeBuilder, centre: XYZ, rotation: Quaternion, radius: number, tint: number | number[] = 1) {
  const [cx, cy, cz] = centre, base = times(tint, 1);
  const rings = (x: number, y: number, z: number) => times(base, 1.1 - 0.42 * Math.min(1, Math.hypot(x - cx, y - cy, z - cz) / radius));
  b.add(endDisc(), grain(), { position: centre, scale: [radius, 1, radius], quaternion: rotation, tint: rings });
}

/** Log with both ends sawn: firewood, wall logs, lintels. */
function sawnLog(b: MergeBuilder, bark: Material, from: XYZ, to: XYZ, radius: number, tint: Tint = 1, endTint: number | number[] = 1) {
  const rotation = log(b, bark, from, to, radius, tint);
  logEnd(b, to, rotation, radius, endTint);
  logEnd(b, from, rotation.clone().multiply(FLIP), radius, endTint);
}

/** Thin round stick, rung or rope between two points. */
function stick(b: MergeBuilder, mat: Material, from: XYZ, to: XYZ, radius: number, tint: Tint = 1) {
  const { middle, length, rotation } = span(from, to);
  b.add(rod(), mat, { position: middle, scale: [radius, length, radius], quaternion: rotation, tint, uv: 'cyl' });
}

/** Rope between two points (end-grain material tinted to rope). */
const rope = (b: MergeBuilder, from: XYZ, to: XYZ, radius = 0.016) => stick(b, grain(), from, to, radius, ROPE);

/** Cylinder collider along `from` → `to`. */
function logCollider(model: WorldModel, from: XYZ, to: XYZ, radius: number, tag: string) {
  const { middle, length, rotation } = span(from, to);
  model.addShape('cylinder', { radius, height: length }, middle, rotation, tag);
}

/** Box collider matching `beam(b, mat, from, to, thickness, depth)`. */
function beamCollider(model: WorldModel, from: XYZ, to: XYZ, thickness: number, depth: number, tag: string) {
  const { middle, length, rotation } = span(from, to);
  model.addShape('box', { size: [thickness, length, depth] }, middle, rotation, tag);
}

/**
 * Leaning ladder from `foot` to `top`: two round bark rails and pale rungs, with one flat box collider along it.
 * The rails run past the top rung, as on a ladder leaning on a deck edge.
 */
function ladder(model: WorldModel, b: MergeBuilder, bark: Material, foot: XYZ, top: XYZ, width = 0.46, tag = 'ladder') {
  const start = new Vector3(...foot), end = new Vector3(...top);
  const along = end.clone().sub(start), length = along.length();
  along.divideScalar(length);
  const across = new Vector3().crossVectors(along, UP);
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
  across.normalize();
  const offset = across.clone().multiplyScalar(width / 2);
  for (const side of [-1, 1]) {
    const shift = offset.clone().multiplyScalar(side);
    stick(b, bark, start.clone().add(shift).toArray() as XYZ, end.clone().add(shift).toArray() as XYZ, 0.034, model.detailTint(0.08));
  }
  const rungs = Math.max(2, Math.round((length - 0.45) / 0.3));
  for (let i = 0; i < rungs; i++) {
    const centre = start.clone().addScaledVector(along, 0.22 + i * 0.3);
    stick(b, grain(), centre.clone().sub(offset).toArray() as XYZ, centre.clone().add(offset).toArray() as XYZ, 0.022, model.detailRand(0.8, 1));
  }
  const normal = new Vector3().crossVectors(across, along);
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, along, normal));
  model.addShape('box', { size: [width + 0.07, length, 0.08] }, start.clone().add(end).multiplyScalar(0.5).toArray(), rotation, tag);
}

/**
 * Plank door on a wall face (`origin` = foot of the door on the wall surface, the face looks towards `yaw`):
 * shadowed opening, boarded leaf with ledges and a brace, a latch and a simple frame. Visual only: the wall's
 * collider already covers a shut door.
 */
function plankDoor(b: MergeBuilder, wood: Material, origin: XYZ, yaw: number, width: number, height: number, tint = 1) {
  const turn = yawRotation(yaw);
  const part = (u: number, y: number, n: number, size: XYZ, mat: Material = wood, t = tint, extra?: Quaternion) =>
    block(b, mat, onFace(origin, yaw, u, y, n), size, t, extra ? turn.clone().multiply(extra) : turn);
  part(0, height / 2, 0.012, [width + 0.08, height + 0.04, 0.03], soot());
  part(0, height / 2, 0.04, [width, height, 0.05]);
  for (const u of [-0.34, 0, 0.34]) part(u * width, height / 2, 0.066, [0.016, height - 0.02, 0.01], soot());
  for (const y of [0.2, 0.8]) part(0, height * y, 0.082, [width - 0.1, 0.1, 0.035], wood, tint * 0.82);
  const brace = Math.atan2(height * 0.6, width - 0.2);
  part(0, height / 2, 0.082, [Math.hypot(height * 0.6, width - 0.2), 0.09, 0.03], wood, tint * 0.82, new Quaternion().setFromAxisAngle(Z_AXIS, brace));
  part(width * 0.36, height * 0.5, 0.11, [0.05, 0.12, 0.03], iron());
  for (const side of [-1, 1]) part(side * (width / 2 + 0.05), height / 2 + 0.02, 0.05, [0.1, height + 0.04, 0.1], wood, tint * 0.7);
  part(0, height + 0.08, 0.05, [width + 0.3, 0.12, 0.11], wood, tint * 0.7);
}

/**
 * Small unglazed window on a wall face (`centre` on the wall surface): dark opening, sill and lintel, and two
 * board shutters, either swung flat against the wall or shut.
 */
function shutteredWindow(b: MergeBuilder, wood: Material, centre: XYZ, yaw: number, width: number, height: number, shut: boolean, tint = 1) {
  const turn = yawRotation(yaw);
  const part = (u: number, y: number, n: number, size: XYZ, mat: Material = wood, t = tint) =>
    block(b, mat, onFace(centre, yaw, u, y, n), size, t, turn);
  part(0, 0, 0.012, [width, height, 0.03], soot());
  part(0, -height / 2 - 0.035, 0.05, [width + 0.16, 0.07, 0.11], wood, tint * 0.75);
  part(0, height / 2 + 0.04, 0.04, [width + 0.12, 0.08, 0.08], wood, tint * 0.75);
  for (const side of [-1, 1]) {
    part(side * (width / 2 + 0.03), 0, 0.035, [0.06, height, 0.07], wood, tint * 0.75);
    const u = shut ? side * width / 4 : side * (width * 0.75 + 0.08);
    part(u, 0, shut ? 0.06 : 0.035, [width / 2 - 0.01, height - 0.02, 0.035], wood, tint * 0.95);
    part(u, height * 0.28, shut ? 0.085 : 0.06, [width / 2 - 0.06, 0.05, 0.02], wood, tint * 0.75);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Roofs
// ---------------------------------------------------------------------------------------------------------------

interface RoofSpec {
  /** Ridge centre in plan (x, z) and the eave height (y) where the slabs cross the wall line. */
  centre: XYZ;
  /** Horizontal distance from the ridge to the wall line. */
  halfSpan: number;
  rise: number;
  /** Ridge length including the gable overhangs. */
  length: number;
  /** How far the slabs reach past the wall line. */
  overhang: number;
  thickness: number;
  /** 0: the ridge runs along X; π/2: along Z. */
  yaw?: number;
}

/**
 * Gable roof of two slabs whose undersides meet at the ridge, plus one convex collider for the roof volume.
 * Returns the roof frame (ridge along local X, y measured from the eave line) for ridge and gable trims.
 */
function roofSlabs(model: WorldModel, b: MergeBuilder, mat: Material, spec: RoofSpec, tint: Tint = 1, tag = 'roof') {
  const { centre, halfSpan, rise, length, overhang, thickness, yaw = 0 } = spec;
  const pitch = Math.atan2(rise, halfSpan), slope = Math.hypot(halfSpan, rise) + overhang;
  const frame = frameAt(centre, yaw);
  const hull: XYZ[] = [];
  for (const side of [-1, 1]) {
    const down = new Vector3(0, -Math.sin(pitch), side * Math.cos(pitch));
    const normal = new Vector3(0, Math.cos(pitch), side * Math.sin(pitch));
    const middle = new Vector3(0, rise, 0).addScaledVector(down, slope / 2).addScaledVector(normal, thickness / 2);
    b.add(box(), mat, {
      position: frame.point(middle.toArray() as XYZ), scale: [length, thickness, slope],
      quaternion: frame.rotation(new Quaternion().setFromAxisAngle(X_AXIS, side * pitch)), tint, uv: 'face',
    });
    const eave = new Vector3(0, rise, 0).addScaledVector(down, slope);
    for (const end of [-1, 1]) {
      hull.push(frame.point([end * length / 2, eave.y, eave.z]));
      hull.push(frame.point([end * length / 2, eave.y + normal.y * thickness, eave.z + normal.z * thickness]));
    }
  }
  const apex = rise + thickness / Math.cos(pitch);
  for (const end of [-1, 1]) hull.push(frame.point([end * length / 2, apex, 0]));
  model.addShape('convex', { points: hull }, [0, 0, 0], null, tag);
  return { frame, pitch, slope, apex };
}

type Roof = ReturnType<typeof roofSlabs>;

/** Thatch trims: a straw ridge roll held by hazel liggers along both sides of the ridge. */
function thatchRidge(model: WorldModel, b: MergeBuilder, straw: Material, roof: Roof, spec: RoofSpec) {
  const { frame, pitch, apex } = roof, half = spec.length / 2, roll = spec.thickness * 0.75;
  const ridgeTurn = frame.rotation(new Quaternion().setFromAxisAngle(Z_AXIS, Math.PI / 2));
  b.add(drum(), straw, { position: frame.point([0, apex - roll * 0.35, 0]), scale: [roll, spec.length + 0.1, roll], quaternion: ridgeTurn, tint: 0.88, uv: 'face' });
  for (const side of [-1, 1]) {
    for (const along of [roll * 1.05, roll * 1.75]) {
      const y = apex - along * Math.tan(pitch) + 0.02, z = side * along;
      stick(b, grain(), frame.point([-half, y, z]), frame.point([half, y, z]), 0.022, model.detailRand(0.7, 0.9));
    }
  }
}

/** Shingle trims: two ridge boards and bargeboards on both gables (crossed into "horns" above the ridge if asked). */
function boardedRidge(b: MergeBuilder, wood: Material, roof: Roof, spec: RoofSpec, horns = false, tint = 0.8) {
  const { frame, pitch, slope, apex } = roof, half = spec.length / 2;
  for (const side of [-1, 1]) {
    const tilt = new Quaternion().setFromAxisAngle(X_AXIS, side * pitch);
    const down = new Vector3(0, -Math.sin(pitch), side * Math.cos(pitch));
    const normal = new Vector3(0, Math.cos(pitch), side * Math.sin(pitch));
    const cap = new Vector3(0, apex - spec.thickness / Math.cos(pitch), 0).addScaledVector(normal, spec.thickness + 0.02).addScaledVector(down, 0.1);
    block(b, wood, frame.point(cap.toArray() as XYZ), [spec.length + 0.06, 0.04, 0.24], tint, frame.rotation(tilt));
    const extra = horns ? 0.32 : 0;
    for (const end of [-1, 1]) {
      const middle = new Vector3(end * (half + 0.02), apex - spec.thickness / Math.cos(pitch), 0)
        .addScaledVector(normal, spec.thickness * 0.5).addScaledVector(down, (slope - extra) / 2);
      block(b, wood, frame.point(middle.toArray() as XYZ), [0.05, spec.thickness + 0.12, slope + extra], tint, frame.rotation(tilt));
    }
  }
}

/** Triangular gable walls under a roof (`inset` = distance of the gable walls from the ridge centre). */
function gableEnds(b: MergeBuilder, mat: Material, spec: RoofSpec, inset: number, wallThickness: number, tint: Tint = 1) {
  const frame = frameAt(spec.centre, spec.yaw ?? 0);
  for (const end of [-1, 1]) {
    b.add(tooth(), mat, {
      position: frame.point([end * (inset - wallThickness / 2), 0, 0]), scale: [spec.halfSpan * 2, spec.rise, wallThickness],
      quaternion: frame.rotation(yawRotation(Math.PI / 2)), tint, uv: 'face',
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Palisades
// ---------------------------------------------------------------------------------------------------------------

/** Inner face (z) of every palisade: logs of any seed touch it, rails run just inside it, segments line up. */
const PALISADE_INNER = -0.17;
/** Rail heights and cross-section are the same for all seeds, so the rails of neighbouring segments meet. */
const RAIL_HEIGHTS = [0.55, 2.05];
const RAIL_HEIGHT = 0.16, RAIL_DEPTH = 0.12;
const RAIL_Z = PALISADE_INNER - RAIL_DEPTH / 2;
const WALKWAY_HEIGHT = 1.45;

/** How a seed's palisade logs look; shared by walls and gate flanks. */
interface StakeStyle { radius: number; height: number; jag: number; tip: number }

function stakeStyle(model: WorldModel): StakeStyle {
  return {
    radius: model.rand(0.13, 0.17),
    height: model.rand(2.7, 3.2),
    jag: model.random() < 0.5 ? model.rand(0.03, 0.07) : model.rand(0.12, 0.2), // even or ragged tops
    tip: model.rand(1.7, 2.7), // length of the point in log radii
  };
}

/** One sharpened log: bark trunk sunk 5 cm into the ground and a pale hewn point. */
function stake(b: MergeBuilder, bark: Material, foot: XYZ, radius: number, height: number, tipLength: number,
  rotation: Quaternion, tint: Tint, tipTint: Tint) {
  const axis = UP.clone().applyQuaternion(rotation), trunk = height - tipLength;
  const centre = new Vector3(...foot).addScaledVector(axis, (trunk - 0.05) / 2);
  b.add(logTube(), bark, { position: centre.toArray(), scale: [radius, trunk + 0.05, radius], quaternion: rotation, tint, grime: true, uv: 'cyl' });
  const tip = new Vector3(...foot).addScaledVector(axis, trunk);
  b.add(point(), grain(), { position: tip.toArray(), scale: [radius, tipLength, radius], quaternion: rotation, tint: tipTint });
}

/**
 * Sharpened logs filling x0..x1 with half a spacing at both ends (so runs tile without gaps), the rails behind
 * them with treenail pegs, and one box collider for logs and rails.
 */
function palisadeRun(model: WorldModel, b: MergeBuilder, bark: Material, planks: Material, style: StakeStyle, x0: number, x1: number) {
  const count = Math.max(1, Math.round((x1 - x0) / (2 * style.radius))), spacing = (x1 - x0) / count;
  let tallest = 0;
  for (let i = 0; i < count; i++) {
    const radius = (spacing / 2) * model.detailRand(0.98, 1.07);
    const height = style.height + model.detailRand(-style.jag, style.jag);
    const repaired = model.detailChance(0.08); // a fresh replacement log: paler bark and point
    const rotation = new Quaternion().setFromAxisAngle(Z_AXIS, model.detailRand(-0.022, 0.022)).multiply(yawRotation(model.detailRand(0, 6.28)));
    stake(b, bark, [x0 + (i + 0.5) * spacing, 0, PALISADE_INNER + radius * 0.88], radius, height, radius * style.tip, rotation,
      repaired ? [1.2, 1.14, 1.04] : model.detailTint(0.1), repaired ? 1.12 : model.detailRand(0.78, 0.98));
    tallest = Math.max(tallest, height);
  }
  for (const y of RAIL_HEIGHTS) {
    block(b, planks, [(x0 + x1) / 2, y, RAIL_Z], [x1 - x0, RAIL_HEIGHT, RAIL_DEPTH], model.detailRand(0.78, 0.92));
    const peg = facing([0, 0, -1]);
    for (let i = 0; i < count; i += 2) logEnd(b, [x0 + (i + 0.5) * spacing, y + model.detailRand(-0.03, 0.03), PALISADE_INNER - RAIL_DEPTH - 0.004], peg, 0.026, 0.85);
  }
  const depth = 2 * style.radius * 1.07 + RAIL_DEPTH;
  model.addShape('box', { size: [x1 - x0, tallest, depth] }, [(x0 + x1) / 2, tallest / 2, PALISADE_INNER - RAIL_DEPTH + depth / 2], null, 'palisade');
}

/** Firing step along the inside: plank deck on posts, a bearer and joists at WALKWAY_HEIGHT, and a ladder up. */
function walkway(model: WorldModel, b: MergeBuilder, bark: Material, planks: Material, x0: number, x1: number, depth: number, ladderSlot: number) {
  const front = PALISADE_INNER - RAIL_DEPTH, back = front - depth, top = WALKWAY_HEIGHT, middle = (x0 + x1) / 2;
  const posts = Math.max(2, Math.round((x1 - x0) / 1.6)), spacing = (x1 - x0) / posts;
  for (let i = 0; i < posts; i++) {
    const x = x0 + (i + 0.5) * spacing;
    log(b, bark, [x, -0.05, back + 0.09], [x, top - 0.12, back + 0.09], 0.08, model.detailTint(0.08), true);
    model.addShape('cylinder', { radius: 0.08, height: top - 0.07 }, [x, (top - 0.17) / 2, back + 0.09], null, 'post');
    block(b, planks, [x, top - 0.13, (front + back) / 2], [0.1, 0.12, depth + 0.02], 0.72);
  }
  block(b, planks, [middle, top - 0.13, back + 0.09], [x1 - x0, 0.12, 0.13], 0.68);
  const boards = Math.max(3, Math.round(depth / 0.17)), width = depth / boards;
  for (let i = 0; i < boards; i++) {
    block(b, planks, [middle, top - 0.035, front - (i + 0.5) * width], [x1 - x0, 0.05, width - 0.014], model.detailRand(0.82, 1.05));
  }
  model.addShape('box', { size: [x1 - x0, 0.19, depth] }, [middle, top - 0.095, (front + back) / 2], null, 'walkway');
  // The ladder stands between two posts and leans on the deck edge, its rails running on above the boards.
  const x = x0 + Math.min(posts - 1, Math.max(1, Math.round(ladderSlot * posts))) * spacing;
  ladder(model, b, bark, [x, 0, back - 0.58], [x, top + 0.42, back + 0.12]);
  if (model.detailChance(0.6)) {
    for (let i = 0; i < 5; i++) { // a heap of throwing stones on the deck
      const r = model.detailRand(0.07, 0.11);
      b.add(lump(), model.surface('rock'), { position: [x + 0.55 + model.detailRand(-0.18, 0.18), top + r * 0.7 + (i > 2 ? 0.08 : 0), back + depth * 0.45 + model.detailRand(-0.12, 0.12)], scale: [r, r * 0.8, r], tint: model.detailRand(0.8, 1.05), uv: 'sphere' });
    }
  }
}

/** Diagonal shores from the ground up to the top rail, each held by a short peg at its foot. */
function shoring(model: WorldModel, b: MergeBuilder, bark: Material, x0: number, x1: number) {
  const count = Math.max(2, Math.round((x1 - x0) / 1.8));
  for (let i = 0; i < count; i++) {
    const x = x0 + ((i + 0.5) * (x1 - x0)) / count + model.detailRand(-0.12, 0.12);
    const foot: XYZ = [x, -0.02, PALISADE_INNER - model.detailRand(1.05, 1.3)];
    const top: XYZ = [x, RAIL_HEIGHTS[1] - 0.04, PALISADE_INNER - RAIL_DEPTH - 0.075];
    sawnLog(b, bark, foot, top, 0.075, model.detailTint(0.1));
    logCollider(model, foot, top, 0.075, 'shore');
    stick(b, bark, [x, -0.04, foot[2] - 0.13], [x + 0.02, 0.2, foot[2] - 0.11], 0.032);
  }
}

const bermOutline: [number, number][] = [[0, 0], [1, 0], [0.32, 0.92], [0, 1]];
const bermShape = () => shared('homestead:berm', () => prism(bermOutline));

/** Earth bank heaped against the outside of the logs (a turf-covered berm), with a convex collider. */
function earthBerm(model: WorldModel, b: MergeBuilder, grass: Material, x0: number, x1: number, width: number, height: number) {
  const z = PALISADE_INNER + 0.06;
  // yaw -π/2 turns the outline's x outwards (+Z) and the extrusion along the wall (X).
  b.add(bermShape(), grass, { position: [(x0 + x1) / 2, 0, z], scale: [width, height, x1 - x0], yaw: -Math.PI / 2, uv: 'world', tint: times([0.8, 0.78, 0.6], model.detailRand(0.9, 1.05)) });
  const points = [x0, x1].flatMap((x) => bermOutline.map(([u, v]) => [x, v * height, z + u * width]));
  model.addShape('convex', { points }, [0, 0, 0], null, 'berm');
}

/** Row of sharpened stakes leaning out of the ground in front of the wall, pointing at attackers. */
function stakeRow(model: WorldModel, b: MergeBuilder, bark: Material, x0: number, x1: number) {
  const count = Math.max(3, Math.round((x1 - x0) / 0.5)), footZ = PALISADE_INNER + model.detailRand(0.75, 0.95);
  for (let i = 0; i < count; i++) {
    const x = x0 + ((i + 0.5) * (x1 - x0)) / count + model.detailRand(-0.06, 0.06);
    const radius = model.detailRand(0.06, 0.075), length = model.detailRand(1.15, 1.5);
    const rotation = new Quaternion().setFromAxisAngle(X_AXIS, model.detailRand(0.45, 0.65))
      .multiply(new Quaternion().setFromAxisAngle(Z_AXIS, model.detailRand(-0.15, 0.15))).multiply(yawRotation(model.detailRand(0, 6.28)));
    // A slanted stake's foot ring dips by radius·sin(tilt): lift it so the lowest point stays 5 cm underground,
    // and close the ring with a sawn end where it shows above the ground.
    const axis = UP.clone().applyQuaternion(rotation), footY = -0.05 + 0.05 * axis.y + radius * Math.sqrt(1 - axis.y * axis.y);
    stake(b, bark, [x, footY, footZ], radius, length, radius * 3, rotation, model.detailTint(0.12), model.detailRand(0.8, 1));
    logEnd(b, new Vector3(x, footY, footZ).addScaledVector(axis, -0.05).toArray() as XYZ, rotation.clone().multiply(FLIP), radius, 0.6);
  }
  model.addShape('box', { size: [x1 - x0, 1.2, 0.85] }, [(x0 + x1) / 2, 0.6, footZ + 0.42], null, 'stakes');
}

export interface PalisadeWallOptions extends MedievalOptions {
  /** Segment length in metres, 2-10 (default 4). Segments of any seed line up end to end along X. */
  length?: number;
}

/**
 * Palisade segment of sharpened upright logs on two rails. Per seed: log thickness and height, even or ragged
 * tops, point length, a firing-step walkway with a ladder or diagonal shores (or neither) on the inside, an
 * earth berm or a row of angled stakes outside, and the odd fresh replacement log.
 */
export class PalisadeWall extends WorldModel {
  constructor(options: PalisadeWallOptions = {}) {
    super('PalisadeWall', options);
    const length = dimension(options.length, 4, 2, 10), half = length / 2;
    const style = stakeStyle(this);
    const inside = this.random(), outside = this.random(); // structural variants, drawn before any loop
    const deckDepth = this.rand(0.65, 0.8), ladderSlot = this.rand(0.2, 0.8);
    const bermWidth = this.rand(0.8, 1.15), bermHeight = this.rand(0.32, 0.46);
    const b = new MergeBuilder(), bark = this.surface('bark', null, true, TIMBER_BARK);
    const planks = this.surface('planks', pick(this, PLANK_COLOURS));
    palisadeRun(this, b, bark, planks, style, -half, half);
    if (inside < 0.45) walkway(this, b, bark, planks, -half, half, deckDepth, ladderSlot);
    else if (inside < 0.8) shoring(this, b, bark, -half, half);
    if (outside < 0.4) earthBerm(this, b, this.surface('grass'), -half, half, bermWidth, bermHeight);
    else if (outside < 0.65) stakeRow(this, b, bark, -half, half);
    b.build(this);
  }
}

export interface PalisadeGateOptions extends MedievalOptions {
  /** Gate leaf raised by the counterweight, leaving the passage free (default false: shut). */
  open?: boolean;
  /** Total width including the palisade flanks, 5-10 (default 6). */
  length?: number;
}

/** How far the counterweight lifts the leaf: the clear height of the open passage. */
const GATE_LIFT = 2.4;

/**
 * Palisade gateway with a leaf that slides up between two tall posts, lifted by a counterweighted lever on the
 * lintel and a rope bridle. Per seed: passage width, post size, a leaf of sharpened logs or of boards with a
 * sawtooth top, lever side, counterweight (netted boulder, crate of stones or log bundle) and log style.
 * `open` raises the leaf by GATE_LIFT and leans the locking bar against a flank: the passage is then free of
 * meshes and colliders up to that height (see `passage`).
 */
export class PalisadeGate extends WorldModel {
  /** Clear opening of the gateway in model units; `height` is 0 while the gate is shut. */
  declare passage: { width: number; height: number; open: boolean };

  constructor(options: PalisadeGateOptions = {}) {
    super('PalisadeGate', options);
    const open = options.open === true, length = dimension(options.length, 6, 5, 10);
    const width = this.rand(2.3, 2.8), postRadius = this.rand(0.19, 0.24), leafHeight = this.rand(2.55, 2.85);
    const logLeaf = this.random() < 0.55, leverSide = this.random() < 0.5 ? -1 : 1;
    const weight = Math.floor(this.rand(0, 3)), shortArm = this.rand(1.25, 1.55);
    const style = stakeStyle(this);
    const b = new MergeBuilder(), bark = this.surface('bark', null, true, TIMBER_BARK);
    const planks = this.surface('planks', pick(this, PLANK_COLOURS));

    const postX = width / 2 + postRadius, postZ = PALISADE_INNER + postRadius * 0.88;
    const postHeight = GATE_LIFT + leafHeight + 0.3, lintelRadius = postRadius * 0.85;
    palisadeRun(this, b, bark, planks, style, -length / 2, -(postX + postRadius));
    palisadeRun(this, b, bark, planks, style, postX + postRadius, length / 2);

    const leafDepth = logLeaf ? 0.3 : 0.15, leafBottom = open ? GATE_LIFT : 0;
    for (const side of [-1, 1]) {
      const x = side * postX;
      log(b, bark, [x, -0.05, postZ], [x, postHeight, postZ], postRadius, this.detailTint(0.08), true);
      this.addShape('cylinder', { radius: postRadius, height: postHeight + 0.05 }, [x, (postHeight - 0.05) / 2, postZ], null, 'gatepost');
      for (const face of [-1, 1]) { // guide battens: the leaf slides between them
        block(b, planks, [side * (width / 2 + 0.035), postHeight / 2, postZ + face * (leafDepth / 2 + 0.035)], [0.07, postHeight, 0.06], 0.8);
      }
      const foot: XYZ = [x, -0.015, postZ - 1.6], top: XYZ = [x, 3.3, postZ - postRadius * 0.7];
      sawnLog(b, bark, foot, top, 0.085, this.detailTint(0.08));
      logCollider(this, foot, top, 0.085, 'prop');
      block(b, iron(), [x - side * (postRadius * 0.3), 1.15, postZ - postRadius - 0.02], [0.1, 0.24, 0.08]); // bar bracket
    }
    sawnLog(b, bark, [-(postX + 0.42), postHeight + lintelRadius, postZ], [postX + 0.42, postHeight + lintelRadius, postZ], lintelRadius, this.detailTint(0.08));
    for (const side of [-1, 1]) { // knee braces under the lintel ends, outside the leaf's path
      sawnLog(b, bark, [side * (postX + postRadius * 0.6), postHeight - 0.62, postZ], [side * (postX + 0.36), postHeight + lintelRadius * 0.2, postZ], 0.055, this.detailTint(0.08));
    }
    logCollider(this, [-(postX + 0.42), postHeight + lintelRadius, postZ], [postX + 0.42, postHeight + lintelRadius, postZ], lintelRadius, 'lintel');

    const leaf = { width: width + 0.18, height: leafHeight, depth: leafDepth, bottom: leafBottom, z: postZ };
    const rings = logLeaf ? this.logLeaf(b, bark, planks, leaf, style) : this.boardLeaf(b, planks, leaf);
    this.addShape('box', { size: [leaf.width, leafHeight, leafDepth] }, [0, leafBottom + leafHeight / 2, postZ], null, 'gate');

    const lever = this.lever(b, bark, planks, { postX, postZ, top: postHeight + 2 * lintelRadius, side: leverSide, shortArm, open });
    // Rope bridle: from the lever tip to a knot, then to the two rings on the leaf.
    const knot: XYZ = [0, leafBottom + leafHeight + 0.45, postZ - 0.26];
    rope(b, lever.tip, knot, 0.02);
    for (const ring of rings) rope(b, knot, ring);
    this.counterweight(b, bark, planks, lever.tail, weight);

    // Locking bar: across the inside of the shut leaf, or leaning on the inner rails beside the gate.
    const barZ = postZ - leafDepth / 2 - 0.075, barSide = -leverSide;
    if (open) {
      const foot: XYZ = [barSide * (postX + 1.05), 0.03, PALISADE_INNER - 0.78];
      const top: XYZ = [barSide * (postX + 0.55), RAIL_HEIGHTS[1] - 0.02, PALISADE_INNER - RAIL_DEPTH - 0.055];
      beam(b, planks, foot, top, 0.12, 0.11, 0.85);
      beamCollider(this, foot, top, 0.12, 0.11, 'bar');
    } else {
      block(b, planks, [0, 1.15, barZ], [2 * postX + 0.2, 0.12, 0.11], 0.85);
      this.addShape('box', { size: [2 * postX + 0.2, 0.12, 0.11] }, [0, 1.15, barZ], null, 'bar');
    }
    b.build(this);
    this.passage = { width, height: open ? GATE_LIFT : 0, open };
  }

  /** Leaf of sharpened logs on two inner rails with a diagonal brace; returns the bridle ring positions. */
  logLeaf(b: MergeBuilder, bark: Material, planks: Material, leaf, style: StakeStyle): XYZ[] {
    const count = Math.round(leaf.width / 0.22), spacing = leaf.width / count, radius = (spacing / 2) * 1.03;
    const down = facing([0, -1, 0]);
    for (let i = 0; i < count; i++) {
      const x = -leaf.width / 2 + (i + 0.5) * spacing, twist = yawRotation(this.detailRand(0, 6.28));
      // stake() sinks its foot 5 cm, so lift it: a raised leaf then shows clean sawn bottoms.
      stake(b, bark, [x, leaf.bottom + 0.05, leaf.z + 0.02], radius, leaf.height - 0.05 + this.detailRand(-0.05, 0.05), radius * style.tip, twist, this.detailTint(0.1), this.detailRand(0.8, 1));
      logEnd(b, [x, leaf.bottom + 0.001, leaf.z + 0.02], down.clone().multiply(twist), radius, 0.9);
    }
    const railZ = leaf.z + 0.02 - radius - 0.04, low = leaf.bottom + 0.45, high = leaf.bottom + leaf.height - 0.8;
    for (const y of [low, high]) block(b, planks, [0, y, railZ], [leaf.width - 0.08, 0.17, 0.08], 0.85);
    beam(b, planks, [-leaf.width / 2 + 0.25, low, railZ - 0.015], [leaf.width / 2 - 0.25, high, railZ - 0.015], 0.14, 0.07, 0.75);
    // Iron bands across the outside, so the leaf reads as a gate rather than more wall.
    for (const y of [low, high]) block(b, iron(), [0, y, leaf.z + 0.02 + radius * 0.97], [leaf.width - 0.02, 0.09, 0.025]);
    return [-1, 1].map((side) => {
      block(b, iron(), [side * leaf.width * 0.3, high + 0.12, railZ - 0.05], [0.07, 0.12, 0.03]);
      return [side * leaf.width * 0.3, high + 0.16, railZ - 0.06] as XYZ;
    });
  }

  /** Leaf of vertical boards with a sawtooth top, inner ledges and Z brace, and iron straps outside. */
  boardLeaf(b: MergeBuilder, planks: Material, leaf): XYZ[] {
    const boards = Math.round(leaf.width / 0.21), board = leaf.width / boards, toothHeight = 0.22;
    for (let i = 0; i < boards; i++) {
      const x = -leaf.width / 2 + (i + 0.5) * board, tint = this.detailRand(0.82, 1.06), body = leaf.height - toothHeight;
      block(b, planks, [x, leaf.bottom + body / 2, leaf.z], [board - 0.014, body, 0.07], tint);
      b.add(tooth(), planks, { position: [x, leaf.bottom + body, leaf.z], scale: [board - 0.014, toothHeight * this.detailRand(0.85, 1.15), 0.07], tint, uv: 'face' });
    }
    const ledgeZ = leaf.z - 0.065, heights = [0.35, leaf.height * 0.5, leaf.height - 0.55].map((y) => leaf.bottom + y);
    for (const y of heights) block(b, planks, [0, y, ledgeZ], [leaf.width - 0.1, 0.16, 0.06], 0.78);
    for (let i = 0; i < 2; i++) {
      const flip = i === 0 ? 1 : -1;
      beam(b, planks, [-flip * (leaf.width / 2 - 0.22), heights[i], ledgeZ - 0.012], [flip * (leaf.width / 2 - 0.22), heights[i + 1], ledgeZ - 0.012], 0.13, 0.05, 0.72);
    }
    for (const y of [heights[0], heights[2]]) block(b, iron(), [0, y, leaf.z + 0.043], [leaf.width - 0.04, 0.07, 0.016]);
    return [-1, 1].map((side) => {
      block(b, iron(), [side * leaf.width * 0.3, heights[2] + 0.1, ledgeZ - 0.035], [0.07, 0.12, 0.03]);
      return [side * leaf.width * 0.3, heights[2] + 0.14, ledgeZ - 0.045] as XYZ;
    });
  }

  /**
   * Counterweighted lever on cheeks above one gate post, beside the lintel. Its arm angles are symmetric
   * (±α), so the rope point sits above the passage centre in both states and rises by exactly GATE_LIFT.
   */
  lever(b: MergeBuilder, bark: Material, planks: Material, at: { postX: number; postZ: number; top: number; side: number; shortArm: number; open: boolean }) {
    const pivot = new Vector3(at.side * at.postX, at.top + 0.32, at.postZ - 0.36);
    const alpha = Math.atan(GATE_LIFT / (2 * at.postX)), longArm = at.postX / Math.cos(alpha), angle = at.open ? alpha : -alpha;
    const towardsGate = new Vector3(-at.side * Math.cos(angle), Math.sin(angle), 0);
    const tip = pivot.clone().addScaledVector(towardsGate, longArm), end = pivot.clone().addScaledVector(towardsGate, longArm + 0.16);
    const tail = pivot.clone().addScaledVector(towardsGate, -at.shortArm);
    sawnLog(b, bark, tail.toArray() as XYZ, end.toArray() as XYZ, 0.085, this.detailTint(0.08));
    logCollider(this, tail.toArray() as XYZ, end.toArray() as XYZ, 0.085, 'lever');
    const cheekBottom = at.top - 0.62, cheekTop = pivot.y + 0.17;
    for (const face of [-1, 1]) block(b, planks, [pivot.x, (cheekBottom + cheekTop) / 2, pivot.z + face * 0.11], [0.22, cheekTop - cheekBottom, 0.05], 0.75);
    block(b, planks, [pivot.x, cheekBottom + 0.08, at.postZ - 0.3], [0.22, 0.16, 0.4], 0.7);
    stick(b, iron(), [pivot.x, pivot.y, pivot.z - 0.16], [pivot.x, pivot.y, pivot.z + 0.16], 0.03);
    return { tip: tip.toArray() as XYZ, tail: tail.toArray() as XYZ };
  }

  /** Weight hanging from the short arm, with a pull rope down to a toggle within reach of the gatekeeper. */
  counterweight(b: MergeBuilder, bark: Material, planks: Material, tail: XYZ, kind: number) {
    const [x, y, z] = tail, hook = y - 0.32;
    rope(b, tail, [x, hook, z], 0.022);
    let bottom: number;
    if (kind === 0) { // boulder in a rope net
      const r = this.rand(0.3, 0.36), centre = hook - r * 0.95;
      b.add(rockBlob(this.detailInt(0, BLOB_VARIANTS - 1), 0, false), this.surface('rock'), { position: [x, centre, z], scale: [r, r * 0.95, r], tint: this.detailRand(0.85, 1.05) });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        rope(b, [x, hook, z], [x + Math.cos(a) * r * 0.9, centre, z + Math.sin(a) * r * 0.9], 0.013);
        rope(b, [x + Math.cos(a) * r * 0.9, centre, z + Math.sin(a) * r * 0.9], [x + Math.cos(a) * r * 0.4, centre - r * 0.8, z + Math.sin(a) * r * 0.4], 0.013);
      }
      bottom = centre - r;
      this.addShape('sphere', { radius: r }, [x, centre, z], null, 'counterweight');
    } else if (kind === 1) { // crate of stones
      const size: XYZ = [0.56, 0.42, 0.46], centre = hook - 0.3 - size[1] / 2;
      block(b, planks, [x, centre, z], size, 0.8);
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        rope(b, [x, hook, z], [x + dx * size[0] * 0.45, centre + size[1] / 2, z + dz * size[2] * 0.45], 0.013);
        b.add(lump(), this.surface('rock'), { position: [x + dx * 0.12, centre + size[1] / 2 + 0.02, z + dz * 0.1], scale: [0.11, 0.08, 0.1], tint: this.detailRand(0.8, 1.05), uv: 'sphere' });
      }
      bottom = centre - size[1] / 2;
      this.addShape('box', { size }, [x, centre, z], null, 'counterweight');
    } else { // bundle of logs bound with rope
      const centre = hook - 0.42, half = 0.36, across = new Quaternion().setFromAxisAngle(Z_AXIS, Math.PI / 2);
      for (const [dy, dz] of [[-0.1, -0.1], [-0.1, 0.1], [0.1, -0.1], [0.1, 0.1], [0.27, 0]]) {
        sawnLog(b, bark, [x - half, centre + dy, z + dz], [x + half, centre + dy, z + dz], 0.1, this.detailTint(0.1));
      }
      for (const dx of [-0.2, 0.2]) {
        b.add(logTube(), grain(), { position: [x + dx, centre + 0.03, z], scale: [0.24, 0.05, 0.22], quaternion: across, tint: ROPE });
        rope(b, [x, hook, z], [x + dx, centre + 0.37, z], 0.014);
      }
      bottom = centre - 0.2;
      this.addShape('box', { size: [2 * half, 0.5, 0.42] }, [x, centre + 0.04, z], null, 'counterweight');
    }
    rope(b, [x, bottom, z], [x, 1.55, z], 0.014);
    stick(b, grain(), [x - 0.1, 1.55, z], [x + 0.1, 1.55, z], 0.025, 0.8);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Firewood, log walls, sloped plates and soot
// ---------------------------------------------------------------------------------------------------------------

/** Height of a billet's end triangle per unit of its side. */
const BILLET_HEIGHT = Math.sqrt(3) / 2;

/**
 * One split billet: textured bark face, split faces and sawn ends (+1: the +Z end, -1: the -Z end) on the
 * end-grain material. `faces: false` draws only the ends, for billets buried inside a stack.
 */
function billetAt(model: WorldModel, b: MergeBuilder, bark: Material, position: XYZ, quaternion: Quaternion, scale: XYZ,
  ends: number[] = [-1, 1], faces = true) {
  const parts = billet(), endTint = model.detailRand(0.92, 1.15);
  if (faces) {
    b.add(parts.bark, bark, { position, scale, quaternion, tint: model.detailTint(0.12), uv: 'face' });
    b.add(parts.split, grain(), { position, scale, quaternion, tint: model.detailRand(0.72, 0.86) });
  }
  for (const end of ends) b.add(end > 0 ? parts.front : parts.back, grain(), { position, scale, quaternion, tint: endTint });
}

interface StackSpec {
  /** Centre of the stack's footprint in plan (x, z) and the height of its bottom (y). */
  at: XYZ;
  /** Width across the billet ends (local X) and billet length (local Z). */
  width: number;
  length: number;
  /** Side of a billet's end triangle. */
  size: number;
  /** Full rows plus a share (0-1) of one more row, which is filled from one end. */
  rows: number;
  fromLeft?: boolean;
  /** Turns the stack about Y; at 0 the billet ends face ±Z. */
  yaw?: number;
  /** Which billet ends can be seen (+1: +Z, -1: -Z); a stack two billets deep shows one end per half. */
  ends?: number[];
}

/**
 * Split firewood stacked in rows of alternately up- and down-pointing billets: every row packs tight and the
 * next row rests on the flat bark of the down-pointing ones. Returns the stack's top and its real width.
 *
 * Billets buried inside the stack (with neighbours left and right and billets on top) only show their sawn
 * ends, so they are drawn as 1-2 end triangles instead of 8 triangles; a dark core box behind the ends turns
 * the small gaps between jittered billets into shadow instead of letting the view through the stack.
 */
function firewoodStack(model: WorldModel, b: MergeBuilder, bark: Material, spec: StackSpec) {
  const { at, width, length, size, rows, fromLeft = true, yaw = 0, ends = [-1, 1] } = spec;
  const h = BILLET_HEIGHT * size, perRow = Math.max(1, Math.floor((2 * width) / size) - 1);
  const frame = frameAt(at, yaw), fullRows = Math.floor(rows), lastRow = Math.round((rows - fullRows) * perRow);
  const started = (i: number) => (fromLeft ? i < lastRow : i >= perRow - lastRow);
  const holds = (row: number, i: number) => i >= 0 && i < perRow && (row < fullRows || (row === fullRows && started(i)));
  let top = at[1];
  for (let row = 0; row <= fullRows; row++) {
    for (let i = 0; i < perRow; i++) {
      if (!holds(row, i)) continue;
      const buried = holds(row, i - 1) && holds(row, i + 1) && holds(row + 1, i - 1) && holds(row + 1, i) && holds(row + 1, i + 1);
      const up = (i + row) % 2 === 0, s = size * model.detailRand(0.93, 1.02);
      const roll = new Quaternion().setFromAxisAngle(Z_AXIS, (up ? 0 : Math.PI) + model.detailRand(-0.06, 0.06));
      const centre = frame.point([((2 * i - perRow + 1) * size) / 4, row * h + (up ? h / 3 : (2 * h) / 3), model.detailRand(-0.03, 0.03)]);
      billetAt(model, b, bark, centre, frame.rotation(roll), [s, s, length * model.detailRand(0.97, 1)], ends, !buried);
      top = at[1] + (row + 1) * h;
    }
  }
  if (fullRows > 0) { // the full rows form a solid slab between the outermost billets' centre lines
    const coreWidth = ((perRow - 1) * size) / 2;
    block(b, grain(), frame.point([0, (fullRows * h) / 2, 0]), [coreWidth, fullRows * h - 0.04, length - 0.1], 0.3, frame.rotation());
  }
  return { top, width: ((perRow + 1) * size) / 2 };
}

/** Bearer logs across the ground under a stack (frame-local), so the bottom row stays dry; the stack sits at y 0.1. */
function sleepers(model: WorldModel, b: MergeBuilder, bark: Material, frame: ReturnType<typeof frameAt>, width: number, length: number, count = 2) {
  for (let i = 0; i < count; i++) {
    const z = (i / (count - 1) - 0.5) * (length - 0.24);
    sawnLog(b, bark, frame.point([-width / 2 - 0.05, 0.045, z]), frame.point([width / 2 + 0.05, 0.045, z]), 0.065, model.detailTint(0.1));
  }
}

/** Box of a flat plate along X whose underside runs from `a` to `c` ([y, z] pairs) in the YZ plane. */
function slopeBox(x: number, width: number, a: [number, number], c: [number, number], thickness: number) {
  const [back, front] = a[1] <= c[1] ? [a, c] : [c, a];
  const along = new Vector3(0, front[0] - back[0], front[1] - back[1]), length = along.length();
  along.divideScalar(length);
  const normal = new Vector3(0, along.z, -along.y);
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(X_AXIS, normal, along));
  const centre: XYZ = [x, (back[0] + front[0]) / 2 + (normal.y * thickness) / 2, (back[1] + front[1]) / 2 + (normal.z * thickness) / 2];
  return { centre, size: [width, thickness, length] as XYZ, rotation };
}

/** Draws a `slopeBox` plate (mono-pitch roofs, bark slabs, lids) and returns its box for colliders. */
function slopedPlate(b: MergeBuilder, mat: Material, x: number, width: number, a: [number, number], c: [number, number], thickness: number, tint: Tint = 1) {
  const plate = slopeBox(x, width, a, c, thickness);
  b.add(box(), mat, { position: plate.centre, scale: plate.size, quaternion: plate.rotation, tint, uv: 'face' });
  return plate;
}

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Tint darkening towards the top, where the smoke escapes (smokehouse walls and roofs). */
const sooty = (base: number | number[], from: number, to: number, strength: number) =>
  (x: number, y: number, z: number) => times(base, 1 - strength * smoothstep(from, to, y));

interface LogWallSpec {
  /** Footprint centre in plan (x, z) and the footing level (y). */
  at: XYZ;
  /** Distance between the log centre lines of the ±X walls (width) and of the ±Z walls (depth). */
  width: number;
  depth: number;
  height: number;
  radius: number;
  /** How far the notched log ends run past the corners. */
  overhang: number;
  /** Opening in the +Z wall: centre `u` along X, its width and the wanted height. */
  door?: { u: number; width: number; height: number };
}

/**
 * Log walls with notched corners: the ±Z walls start on the footing and the ±X walls half a course higher on
 * squared sill beams, so the courses interlock and sawn log ends stack up at the corners. Adds box colliders.
 * Returns the tops of the ±X walls (they carry the eaves when the ridge runs along Z) and ±Z walls, and the
 * height of the door opening (the bottom of the first log running over it).
 */
function logWalls(model: WorldModel, b: MergeBuilder, bark: Material, spec: LogWallSpec) {
  const { at: [cx, y0, cz], width, depth, height, radius: r, overhang, door } = spec;
  const course = 2 * r * 0.86, count = Math.max(2, Math.round(height / course));
  const x0 = cx - width / 2 - overhang, x1 = cx + width / 2 + overhang, z0 = cz - depth / 2 - overhang, z1 = cz + depth / 2 + overhang;
  const wallLog = (from: XYZ, to: XYZ) => sawnLog(b, bark, from, to, r * model.detailRand(0.93, 1.03), model.detailTint(0.1), model.detailRand(0.85, 1.05));
  let doorTop = y0 + height;
  let doorFound = false;
  for (let k = 0; k < count; k++) {
    const y = y0 + r + k * course;
    for (const side of [-1, 1]) {
      const z = cz + (side * depth) / 2;
      if (side > 0 && door && y - r < y0 + door.height) {
        wallLog([x0, y, z], [cx + door.u - door.width / 2, y, z]);
        wallLog([cx + door.u + door.width / 2, y, z], [x1, y, z]);
      } else {
        if (side > 0 && door && !doorFound) { doorTop = y - r; doorFound = true; }
        wallLog([x0, y, z], [x1, y, z]);
      }
      const x = cx + (side * width) / 2;
      wallLog([x, y + course / 2, z0], [x, y + course / 2, z1]);
    }
  }
  for (const side of [-1, 1]) block(b, bark, [cx + (side * width) / 2, y0 + course / 4, cz], [r * 1.5, course / 2, depth + 2 * overhang], 0.7);
  const zTop = y0 + (count - 1) * course + 2 * r, xTop = zTop + course / 2;
  for (const side of [-1, 1]) {
    model.addShape('box', { size: [2 * r, xTop - y0, depth + 2 * r] }, [cx + (side * width) / 2, (y0 + xTop) / 2, cz], null, 'wall');
    const z = cz + (side * depth) / 2;
    if (side > 0 && door) {
      const left = cx + door.u - door.width / 2, right = cx + door.u + door.width / 2, lx = cx - width / 2 - r, rx = cx + width / 2 + r;
      model.addShape('box', { size: [left - lx, zTop - y0, 2 * r] }, [(lx + left) / 2, (y0 + zTop) / 2, z], null, 'wall');
      model.addShape('box', { size: [rx - right, zTop - y0, 2 * r] }, [(right + rx) / 2, (y0 + zTop) / 2, z], null, 'wall');
      model.addShape('box', { size: [door.width, zTop - doorTop, 2 * r] }, [cx + door.u, (doorTop + zTop) / 2, z], null, 'wall');
    } else {
      model.addShape('box', { size: [width + 2 * r, zTop - y0, 2 * r] }, [cx, (y0 + zTop) / 2, z], null, 'wall');
    }
  }
  return { xTop, zTop, doorTop };
}

/** Bucket on the ground (staves lathe, iron hoops, dark water or grain inside). */
const bucketShape = () => lathe('bucket', [[0.15, 0], [0.17, 0.3], [0.155, 0.3], [0.135, 0.02]]);
function bucket(model: WorldModel, b: MergeBuilder, wood: Material, at: XYZ, scale = 1, content: RGB | null = null) {
  const [x, y, z] = at;
  b.add(bucketShape(), wood, { position: at, scale: [scale, scale, scale], uv: 'face', tint: model.detailRand(0.75, 0.95) });
  for (const h of [0.06, 0.24]) b.add(logTube(), iron(), { position: [x, y + h * scale, z], scale: [(0.152 + h * 0.065) * scale, 0.03 * scale, (0.152 + h * 0.065) * scale] });
  if (content) b.add(endDisc(), paint(), { position: [x, y + 0.24 * scale, z], scale: [0.155 * scale, 1, 0.155 * scale], tint: content });
}

/** Wooden rake: long handle and a toothed head, from `foot` (head end, resting on the ground) to `top`. */
function rake(model: WorldModel, b: MergeBuilder, wood: Material, foot: XYZ, top: XYZ) {
  stick(b, grain(), foot, top, 0.022, model.detailRand(0.65, 0.8));
  const { rotation } = span(foot, top);
  const across = new Vector3(1, 0, 0).applyQuaternion(rotation), down = new Vector3(0, 0, 1).applyQuaternion(rotation);
  block(b, wood, foot, [0.5, 0.05, 0.05], 0.8, rotation);
  for (let i = 0; i < 5; i++) {
    const base = new Vector3(...foot).addScaledVector(across, -0.2 + i * 0.1);
    stick(b, grain(), base.toArray() as XYZ, base.clone().addScaledVector(down, 0.1).toArray() as XYZ, 0.012, 0.7);
  }
}

/** Charred heap of finished charcoal with a few loose lumps; returns a convex collider. */
function charcoalHeap(model: WorldModel, b: MergeBuilder, at: XYZ, radius: number, height: number) {
  const [x, , z] = at;
  b.add(cone(), soot(), { position: [x, 0, z], scale: [radius, height, radius], yaw: model.detailRand(0, 6.28) });
  for (let i = 0; i < 7; i++) {
    const a = model.detailRand(0, Math.PI * 2), d = model.detailRand(0.2, 1.1) * radius, s = model.detailRand(0.04, 0.075);
    const y = Math.max(s * 0.6, height * (1 - d / radius)) - s * 0.2;
    b.add(lump(), soot(), { position: [x + Math.cos(a) * d, y, z + Math.sin(a) * d], scale: [s, s * 0.8, s], quaternion: yawRotation(a) });
  }
  const points: XYZ[] = [[x, height, z]];
  for (let i = 0; i < 6; i++) points.push([x + Math.cos((i / 6) * Math.PI * 2) * radius, 0, z + Math.sin((i / 6) * Math.PI * 2) * radius]);
  model.addShape('convex', { points }, [0, 0, 0], null, 'charcoal');
}

// ---------------------------------------------------------------------------------------------------------------
// Log store (woodshed)
// ---------------------------------------------------------------------------------------------------------------

export interface LogStoreOptions extends MedievalOptions {
  /** How full the store is: 0 (empty) to 1 (stacked up to the roof). Default: picked per seed (0.35-1). */
  fill?: number;
}

/**
 * Woodshed with split firewood stacked end grain out. Per seed: a lean-to shed with slatted back and sides, a
 * two-bay shed under a gable roof or an open rack; shingle roof or bark slabs held down by weight poles; size,
 * billet size, how full it is (`fill`) and from which end the top row was started; a sawbuck with a log and a
 * few loose billets in front.
 */
export class LogStore extends WorldModel {
  /** Fill in use (0-1) and the height of the stacked wood's top, e.g. for "take firewood" gameplay. */
  declare stack: { fill: number; top: number };

  constructor(options: LogStoreOptions = {}) {
    super('LogStore', options);
    const width = this.rand(2.3, 3.3), depth = this.rand(1.0, 1.25), frontHeight = this.rand(2.05, 2.35);
    const drop = this.rand(0.35, 0.55), rise = this.rand(0.45, 0.65), kindRoll = this.random();
    const barkRoof = this.random() < 0.4, size = this.rand(0.24, 0.3), fromLeft = this.random() < 0.5;
    const seededFill = this.rand(0.35, 1), sawbuck = this.random() < 0.55, sawbuckSide = this.random() < 0.5 ? -1 : 1;
    const kind = kindRoll < 0.45 ? 'shed' : kindRoll < 0.75 ? 'gable' : 'rack';
    const fill = dimension(options.fill, seededFill, 0, 1);
    const b = new MergeBuilder(), bark = this.surface('bark', null, true, TIMBER_BARK);
    const planks = this.surface('planks', pick(this, PLANK_COLOURS));
    const roofMat = barkRoof ? bark : this.surface('shingle');

    const postRadius = 0.08, plateRadius = 0.075, halfW = width / 2, halfD = depth / 2;
    const frontTop = kind === 'gable' ? frontHeight - 0.25 : frontHeight;
    const backTop = kind === 'gable' ? frontTop : frontHeight - drop;
    const sides: [number, number][] = [[halfD, frontTop], [-halfD, backTop]];
    for (const x of kind === 'gable' ? [-halfW, 0, halfW] : [-halfW, halfW]) {
      for (const [z, top] of sides) {
        log(b, bark, [x, -0.05, z], [x, top, z], postRadius, this.detailTint(0.08), true);
        this.addShape('cylinder', { radius: postRadius, height: top + 0.05 }, [x, (top - 0.05) / 2, z], null, 'post');
      }
    }
    for (const [z, top] of sides) sawnLog(b, bark, [-halfW - 0.14, top + plateRadius, z], [halfW + 0.14, top + plateRadius, z], plateRadius, this.detailTint(0.08));
    for (const x of [-halfW, halfW]) beam(b, planks, [x, frontTop - 0.08, halfD + 0.06], [x, backTop - 0.08, -halfD - 0.06], 0.1, 0.08, 0.75);

    // Roof: a mono-pitch plate falling to the back, or a gable roof over two bays.
    const roofBase = (top: number) => top + 2 * plateRadius;
    if (kind === 'gable') {
      const spec: RoofSpec = { centre: [0, roofBase(frontTop), 0], halfSpan: halfD + 0.02, rise, length: width + 0.6, overhang: 0.3, thickness: barkRoof ? 0.05 : 0.07 };
      const roof = roofSlabs(this, b, roofMat, spec, barkRoof ? this.detailTint(0.1) : this.detailRand(0.85, 1.05));
      if (barkRoof) sawnLog(b, bark, [-width / 2 - 0.3, roof.apex + 0.02, 0], [width / 2 + 0.3, roof.apex + 0.02, 0], 0.075, this.detailTint(0.1));
      else boardedRidge(b, planks, roof, spec, this.detailChance(0.4));
      gableEnds(b, planks, spec, halfW + postRadius, 0.04, 0.85);
    } else {
      const slope = (frontTop - backTop) / depth, front = halfD + this.detailRand(0.3, 0.42), back = -halfD - 0.22;
      const under = (z: number) => roofBase(backTop) + (z + halfD) * slope;
      const a: [number, number] = [under(back), back], c: [number, number] = [under(front), front];
      const thickness = barkRoof ? 0.07 : 0.07;
      if (barkRoof) {
        const strips = Math.round((width + 0.5) / 0.3), stripWidth = (width + 0.5) / strips;
        for (let i = 0; i < strips; i++) {
          const lift = (i % 2) * 0.03, x = -(width + 0.5) / 2 + (i + 0.5) * stripWidth;
          slopedPlate(b, bark, x, stripWidth + 0.05, [a[0] + lift, a[1]], [c[0] + lift, c[1]], 0.035, this.detailTint(0.12));
        }
        const cos = Math.cos(Math.atan(slope));
        for (const z of [front - 0.25, back + 0.25]) { // weight poles hold the slabs down
          const y = under(z) + 0.065 / cos + 0.05;
          sawnLog(b, bark, [-width / 2 - 0.3, y, z], [width / 2 + 0.3, y, z], 0.05, this.detailTint(0.1));
        }
      } else {
        slopedPlate(b, roofMat, 0, width + 0.5, a, c, thickness, this.detailRand(0.85, 1.05));
        for (const x of [-1, 1]) beam(b, planks, [x * (width / 2 + 0.27), a[0] + 0.01, a[1]], [x * (width / 2 + 0.27), c[0] + 0.01, c[1]], 0.04, 0.15, 0.7);
      }
      const plate = slopeBox(0, width + 0.5, a, c, 0.1);
      this.addShape('box', { size: plate.size }, plate.centre, plate.rotation, 'roof');
    }

    // Walls: slatted back and sides let the wind dry the wood; the open rack has braces instead.
    if (kind === 'rack') {
      for (const s of [-1, 1]) {
        beam(b, planks, [s * halfW, 0.25, -halfD - 0.11], [-s * halfW, backTop - 0.12, -halfD - 0.11], 0.1, 0.05, 0.72);
        beam(b, planks, [s * (halfW + 0.11), 0.25, halfD], [s * (halfW + 0.11), backTop - 0.12, -halfD], 0.05, 0.1, 0.72);
      }
    } else {
      const slats = Math.round(width / 0.2), slat = width / slats, wallTop = roofBase(backTop);
      for (let i = 0; i < slats; i++) {
        block(b, planks, [-halfW + (i + 0.5) * slat, (0.06 + wallTop) / 2, -halfD - postRadius - 0.018], [slat - this.detailRand(0.035, 0.06), wallTop - 0.06, 0.03], this.detailRand(0.78, 1.02));
      }
      this.addShape('box', { size: [width + 0.16, wallTop, 0.06] }, [0, wallTop / 2, -halfD - postRadius - 0.018], null, 'wall');
      for (const s of [-1, 1]) {
        for (let y = 0.3; y < backTop - 0.05; y += 0.26) {
          block(b, planks, [s * (halfW + postRadius + 0.018), y, 0], [0.03, 0.16, depth + 0.12], this.detailRand(0.78, 1.02));
        }
        this.addShape('box', { size: [0.06, backTop, depth + 0.12] }, [s * (halfW + postRadius + 0.018), backTop / 2, 0], null, 'wall');
      }
    }

    // Firewood two billets deep on sleepers, one stack per bay; the top row is started from alternate ends.
    const inner = postRadius + 0.03, length = depth - 0.04, billetLength = length / 2 - 0.015, rowHeight = BILLET_HEIGHT * size;
    const bays = kind === 'gable' ? [[-halfW + inner, -inner], [inner, halfW - inner]] : [[-halfW + inner, halfW - inner]];
    const maxRows = Math.max(1, Math.floor((backTop - 0.06 - 0.1) / rowHeight));
    let stackTop = 0.1;
    bays.forEach(([x0, x1], bay) => {
      const frame = frameAt([(x0 + x1) / 2, 0, 0]);
      sleepers(this, b, bark, frame, x1 - x0, length, 3);
      for (const z of [-1, 1]) {
        const stack = firewoodStack(this, b, bark, { at: [(x0 + x1) / 2, 0.1, (z * length) / 4], width: x1 - x0, length: billetLength, size, rows: fill * maxRows, fromLeft: fromLeft === (bay === 0), ends: [z] });
        stackTop = Math.max(stackTop, stack.top);
        if (z > 0 && stack.top > 0.11) this.addShape('box', { size: [stack.width, stack.top - 0.1, length] }, [(x0 + x1) / 2, (stack.top + 0.1) / 2, 0], null, 'firewood');
      }
    });

    // A few loose billets in front, and a sawbuck holding a log beside the shed.
    const loose = this.detailInt(2, 3);
    for (let i = 0; i < loose; i++) {
      const s = size * this.detailRand(0.9, 1.05);
      billetAt(this, b, bark, [this.detailRand(-0.6, 0.6) * halfW, (BILLET_HEIGHT * s) / 3, halfD + this.detailRand(0.45, 0.85)],
        yawRotation(this.detailRand(-0.5, 0.5) + (i % 2) * Math.PI / 2), [s, s, billetLength * this.detailRand(0.9, 1)]);
    }
    if (sawbuck) {
      const frame = frameAt([sawbuckSide * (halfW + 0.9), 0, halfD - 0.2], Math.PI / 2 + this.detailRand(-0.3, 0.3));
      for (const x of [-0.3, 0.3]) {
        for (const s of [-1, 1]) stick(b, bark, frame.point([x, -0.03, -0.36 * s]), frame.point([x, 0.92, 0.3 * s]), 0.04, this.detailTint(0.1));
      }
      stick(b, bark, frame.point([-0.36, 0.3, 0]), frame.point([0.36, 0.3, 0]), 0.035, this.detailTint(0.1));
      sawnLog(b, bark, frame.point([-0.72, 0.68, 0]), frame.point([0.72, 0.68, 0]), 0.11, this.detailTint(0.1));
      this.addShape('box', { size: [1.44, 0.92, 0.8] }, frame.point([0, 0.46, 0]), frame.rotation(), 'sawbuck');
    }
    b.build(this);
    this.stack = { fill, top: stackTop };
  }
}
