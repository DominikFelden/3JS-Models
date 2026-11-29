import {
  BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, TorusGeometry, LatheGeometry, ExtrudeGeometry, PlaneGeometry,
  DodecahedronGeometry, OctahedronGeometry, CircleGeometry, BufferGeometry, Float32BufferAttribute, ShapeUtils,
  Shape, Vector2, Vector3, Color, MeshStandardMaterial, Quaternion, Euler,
} from 'three';
import { WorldModel, MergeBuilder, shared, material } from '../WorldModel.ts';
import { rockBlob, flameGeometry, withBackFaces, fbm3, BLOB_VARIANTS } from './terrain.ts';

/**
 * Small props: campfire, torch, lantern, chest, barrel, crate, banner, cart,
 * anvil, table, chair and bed. Each sits on y = 0, centred on x/z, with `seed`
 * picking textures and small variations. All options are optional.
 *
 * Seed stability: the base shapes and colliders come from `this.random()` exactly as
 * in the first release; every later decoration and style pick (stones, layouts, studs,
 * emblems, table items...) draws from the detail stream (`this.detail*`), so stored
 * seeds keep their colliders while still gaining the new variety.
 */

const box = () => shared('prop:box', () => new BoxGeometry(1, 1, 1));
const cyl = () => shared('prop:cyl', () => new CylinderGeometry(1, 1, 1, 10));
const tube = () => shared('prop:tube', () => new CylinderGeometry(1, 1, 1, 16, 1, true));
const cone = () => shared('prop:cone', () => new ConeGeometry(1, 1, 6));
const ball = () => shared('prop:ball', () => new SphereGeometry(1, 8, 6));
const ring = () => shared('prop:ring', () => new TorusGeometry(1, 0.08, 4, 12));
const rim = () => shared('prop:rim', () => new TorusGeometry(1, 0.09, 4, 18));
const halfCyl = () => shared('prop:halfcyl', () => new CylinderGeometry(1, 1, 1, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2));
const halfBand = () => shared('prop:halfband', () => new CylinderGeometry(1, 1, 1, 10, 1, true, 0, Math.PI).rotateZ(Math.PI / 2));
const iron = () => material(0x3a3a40, true, true);
const brass = () => material(0xb08a3a, true, true);
const flame = () => shared('prop:flame', () => new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, emissive: 0xff4a00, emissiveIntensity: 0.9, flatShading: true, roughness: 1 }));
const glow = () => shared('prop:glow', () => new MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb040, emissiveIntensity: 1, flatShading: true, roughness: 1 }));
const core = () => shared('prop:core', () => new MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffe080, emissiveIntensity: 1.4, flatShading: true, roughness: 1 }));
const flat = (q: Quaternion, x: number, y: number, z: number) => q.setFromEuler(new Euler(x, y, z));
const NO_BIRCH = [0, 1, 2, 4];

/** Layered painted flame (orange body, yellow core, small licking tongues) standing at (x, y, z). */
function addFlame(b: MergeBuilder, x: number, y: number, z: number, s: number, tongues = 3) {
  const f = flameGeometry();
  // Painted gradient: golden at the base, deep orange-red at the tips.
  const tint = (_x: number, py: number): [number, number, number] => {
    const t = Math.min(1, Math.max(0, (py - y) / s));
    return [1, 0.82 - 0.5 * t, 0.32 - 0.24 * t];
  };
  b.add(f, flame(), { position: [x, y, z], scale: [s * 0.42, s, s * 0.42], tint });
  b.add(f, core(), { position: [x, y, z], scale: [s * 0.24, s * 0.6, s * 0.24], yaw: 1.3 });
  for (let i = 0; i < tongues; i++) {
    const a = (i / tongues) * Math.PI * 2 + 0.4, d = s * 0.2;
    b.add(f, flame(), { position: [x + Math.cos(a) * d, y, z + Math.sin(a) * d], scale: [s * 0.2, s * (0.5 + 0.12 * i), s * 0.2], yaw: a, tint });
  }
}

/** Barrel profile: radius at height share t (0..1) of a stave barrel with a bulge. */
const bulge = (t: number) => 0.86 + 0.14 * Math.sin(Math.PI * t);
const barrelBody = () => shared('prop:barrel', () => {
  const pts = [];
  for (let i = 0; i <= 8; i++) pts.push(new Vector2(bulge(i / 8), i / 8 - 0.5));
  return new LatheGeometry(pts, 16);
});

// ---------------------------------------------------------------------------
// Shared low-poly parts and helpers for the detail upgrades
// ---------------------------------------------------------------------------

type RGB = [number, number, number];
type XYZ = [number, number, number];

/** 7-sided capped log / post, 5-sided open stick, 4-sided open rope, 4-sided stud and a 7-sided disc facing +Y. */
const log = () => shared('prop:log', () => new CylinderGeometry(1, 1, 1, 7));
const stick = () => shared('prop:stick', () => new CylinderGeometry(1, 1, 1, 5, 1, true));
const cord = () => shared('prop:cord', () => new CylinderGeometry(1, 1, 1, 4, 1, true));
const stud = () => shared('prop:stud', () => new ConeGeometry(1, 1, 4, 1, true));
const disc = () => shared('prop:disc', () => new CircleGeometry(1, 7).rotateX(-Math.PI / 2));
const spark = () => shared('prop:spark', () => new OctahedronGeometry(1, 0));
/** Half torus (an arch in the XY plane, ends at x = ±1): lantern bails, handles, hooks. */
const arc = () => shared('prop:arc', () => new TorusGeometry(1, 0.07, 3, 8, Math.PI));

/**
 * Chunky stone of radius ~1 with a flat bottom at y = -0.3: a noise-dented dodecahedron
 * (36 triangles). Much cheaper than terrain's 80-triangle rock blob for the many small
 * stones of props (fire rings, cairns, plinths) and still reads as hand-cut stone.
 */
const stone = (variant: number) => shared(`prop:stone:${variant % 4}`, () => {
  const g = new DodecahedronGeometry(1, 0);
  const p = g.attributes.position;
  const v = variant % 4;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 0.8 + 0.4 * fbm3(x * 1.4 + v * 9, y * 1.4, z * 1.4, 41 + v, 2);
    p.setXYZ(i, x * r, Math.max(-0.3, y * r), z * r);
  }
  g.computeVertexNormals();
  return g;
});

/** Iron pot of height 1 and radius ~1: round belly, rolled rim and an inner lip down to the contents. */
const cauldron = () => shared('prop:cauldron', () => new LatheGeometry([
  new Vector2(0, 0), new Vector2(0.82, 0.1), new Vector2(1, 0.45), new Vector2(0.86, 0.82),
  new Vector2(0.96, 0.94), new Vector2(0.84, 1), new Vector2(0.78, 0.84),
], 8));

/**
 * Matte white material whose colour comes only from the vertex tint (`paint(hex)`): many
 * small parts in different colours (ash, cups, apples, rope, stencils) share one draw call.
 */
const paintMaterial = () => material(0xffffff, true, true);
/** Vertex tint that gives a `paintMaterial()` part (or a white-based texture) the sRGB colour `hex`, times `k`. */
function paint(hex: number, k = 1): RGB {
  const c = new Color(hex);
  return [c.r * k, c.g * k, c.b * k];
}
const times = (a: RGB, k: number | RGB): RGB => (typeof k === 'number' ? [a[0] * k, a[1] * k, a[2] * k] : [a[0] * k[0], a[1] * k[1], a[2] * k[2]]);
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Seeded style that an option can pin. The detail stream is always drawn (from `pool`, which
 * may repeat entries as weights), so pinning one option never shifts the other seeded details.
 */
function pickStyle<T>(model: WorldModel, option: unknown, styles: readonly T[], pool: readonly T[] = styles): T {
  const seeded = model.detailPick(pool);
  return styles.includes(option as T) ? option as T : seeded;
}

/** Maps local (x, y, z) of a part group turned by `yaw` around Y and moved to (x0, z0) into model space (MergeBuilder's yaw convention). */
const localFrame = (x0: number, z0: number, yaw: number) => (x: number, y: number, z: number): XYZ =>
  [x0 + x * Math.cos(yaw) + z * Math.sin(yaw), y, z0 - x * Math.sin(yaw) + z * Math.cos(yaw)];
const yawRotation = (yaw: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);

const UP = new Vector3(0, 1, 0);
/**
 * Adds `geometry` (a unit primitive along Y such as a cylinder or box) stretched from `from`
 * to `to` with thickness `radius` (and `depth`): sticks, ropes, chains, braces and rails.
 * Returns the rotation, centre and length so a collider can follow the same part.
 */
function addBetween(b: MergeBuilder, geometry, mat, from: number[], to: number[], radius: number, opts: any = {}, depth = radius) {
  const start = new Vector3(...from), end = new Vector3(...to);
  const axis = end.clone().sub(start);
  const length = axis.length();
  const quaternion = new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length));
  const position = start.add(end).multiplyScalar(0.5).toArray() as XYZ;
  b.add(geometry, mat, { uv: 'cyl', ...opts, position, scale: [radius, length, depth], quaternion });
  return { quaternion, position, length };
}

/** Light cut faces on both ends of a log from `from` to `to` (in the shared paint material), darker towards the bark. */
function addCutEnds(b: MergeBuilder, from: number[], to: number[], radius: number, hex = 0xd0a46a) {
  const start = new Vector3(...from), end = new Vector3(...to);
  const axis = end.clone().sub(start).normalize();
  for (const [at, dir] of [[end, axis], [start, axis.clone().negate()]] as const) {
    const centre = at.clone().addScaledVector(dir, 0.004);
    const shade = (x: number, y: number, z: number) => paint(hex, 1 - 0.45 * Math.hypot(x - centre.x, y - centre.y, z - centre.z) / radius);
    b.add(disc(), paintMaterial(), { position: centre.toArray(), scale: [radius * 0.88, 1, radius * 0.88], quaternion: new Quaternion().setFromUnitVectors(UP, dir), tint: shade });
  }
}

const polar = (angle: number, distance: number, y: number): XYZ => [Math.cos(angle) * distance, y, Math.sin(angle) * distance];
/** 8-sided disc facing +Y whose corners line up with the 8-segment cauldron lathe (stew surface). */
const disc8 = () => shared('prop:disc8', () => new CircleGeometry(1, 8).rotateX(-Math.PI / 2));
const ROPE = 0x8a6a40;

// ---------------------------------------------------------------------------
// Campfire
// ---------------------------------------------------------------------------

/** Fire-ring stone proportions [along the ring, height, across]: round cobbles, flat slabs or tall blocks (one kind per fire). */
const RING_STONES: readonly XYZ[] = [[1, 1, 0.9], [1.3, 0.62, 1], [1.05, 1.3, 0.8]];
const FIRE_LAYOUTS = ['star', 'teepee', 'cabin', 'lean-to'] as const;
const COOKWARE = ['none', 'spit', 'pot'] as const;
/** Pot contents: brown broth, green pottage, porridge. */
const STEWS = [0x7a4a26, 0x6f7a32, 0xd8c28a];
/** Skewered vegetables on the spit: potato, red and green pepper, onion, mushroom. */
const SKEWER = [0xc9a25e, 0xb8321e, 0x5f8a2a, 0xe6d7b0, 0xa07a55];

/**
 * Ring of stones around charred logs, a bed of embers and a flame. `lit` toggles the fire; `logs` is the log count (3-8).
 * `layout` stacks the logs as a 'star', 'teepee', log 'cabin' or 'lean-to'; `cookware` adds a roasting 'spit', a 'pot'
 * on a tripod or 'none'. Both default to 'auto' (picked from the seed), like the stone kind, a second course of
 * stones, loose pebbles and a small woodpile.
 */
export class Campfire extends WorldModel {
  constructor({ radius = 0.6, logs = 5, lit = true, layout = 'auto', cookware = 'auto', ...o }: any = {}) {
    super('Campfire', o);
    const n = WorldModel.clampInt(logs, 3, 8, 5);
    const b = new MergeBuilder();
    const rock = this.surface('rock');
    const wood = this.surface('bark', null, true, NO_BIRCH);
    // The fire collider stays the first one; spit posts, tripod poles and the woodpile append theirs.
    this.addShape('cylinder', { radius: radius + 0.15, height: 0.3 }, [0, 0.15, 0], null, 'fire');
    const logLayout = pickStyle(this, layout, FIRE_LAYOUTS);
    const cooking = pickStyle(this, cookware, COOKWARE, ['none', 'none', 'spit', 'pot']);
    const cookAngle = this.detailRand(0, Math.PI * 2);
    const grow = Math.max(1, radius / 0.6);
    this.addStoneRing(b, rock, radius, grow);
    // Base stream: one angle offset per log, drawn as in the first release whatever the layout.
    const jitter = Array.from({ length: n }, () => this.rand(-0.15, 0.15));
    b.add(shared('prop:ash', () => new CylinderGeometry(1, 1, 1, 9)), paintMaterial(), {
      position: [0, 0.01, 0], scale: [radius * 0.7, 0.02, radius * 0.7],
      tint: (x, _y, z) => paint(0x4a4440, 0.55 + 0.6 * Math.min(1, Math.hypot(x, z) / (radius * 0.7))),
    });
    // A pot or kettle gets a smaller flame whose tip ends inside the pot (hidden), not through it.
    const fullFlame = Math.max(0.5, radius * 0.95);
    const flameSize = fullFlame * (cooking === 'none' ? 1 : 0.78);
    this.addEmbers(b, radius, flameSize, lit);
    // Woodpile beside the ring, turned away from the spit posts / between two tripod legs.
    if (this.detailChance(0.4)) this.addWoodpile(b, wood, cookAngle + (cooking === 'pot' ? Math.PI / 3 : Math.PI / 2), radius + 0.42 * grow);
    // Layout- and cookware-specific draws come last, so pinning `layout` keeps the stones, coals and woodpile.
    this.addFireLogs(b, wood, logLayout, radius, n, jitter);
    if (cooking === 'spit') this.addSpit(b, wood, radius, grow, cookAngle, flameSize);
    if (cooking === 'pot') this.addTripod(b, wood, radius, grow, cookAngle, flameSize);
    if (lit) addFlame(b, 0, 0.08, 0, flameSize, 3);
    b.build(this);
  }

  /**
   * Fire ring. Angle, size and shade of every stone keep their base-stream draws; the detail stream adds the
   * stone kind and height, an optional second course over every other joint and loose pebbles outside.
   */
  private addStoneRing(b: MergeBuilder, rock, radius: number, grow: number) {
    const [along, high, across] = this.detailPick(RING_STONES);
    const stones = Math.max(7, Math.round(radius * 14));
    const sizes: number[] = [], tops: number[] = [];
    for (let i = 0; i < stones; i++) {
      const a = (i / stones) * Math.PI * 2 + this.rand(-0.1, 0.1), s = this.rand(0.12, 0.17) * grow;
      const shade = this.rand(0.85, 1.05), sy = s * 0.75 * high * this.detailRand(0.85, 1.15);
      this.addRingStone(b, rock, i, radius, a, [s * along, sy, s * 0.9 * across], 0, shade);
      sizes.push(s);
      tops.push(sy * 1.15);
    }
    if (this.detailChance(0.35)) {
      // Second course: smaller stones bridging every other joint, sunk into the rounded tops below.
      for (let i = 0; i < stones; i += 2) {
        const j = (i + 1) % stones, s = (sizes[i] + sizes[j]) * 0.5 * this.detailRand(0.62, 0.78);
        const a = ((i + 0.5) / stones) * Math.PI * 2 + this.detailRand(-0.05, 0.05);
        this.addRingStone(b, rock, i + 1, radius, a, [s * along, s * 0.7 * high, s * 0.85 * across], Math.min(tops[i], tops[j]) * 0.72, this.detailRand(0.8, 1));
      }
    }
    const pebbles = this.detailInt(2, 5);
    for (let i = 0; i < pebbles; i++) {
      const a = this.detailRand(0, Math.PI * 2), d = radius + this.detailRand(0.14, 0.34) * grow, s = this.detailRand(0.035, 0.06) * grow;
      b.add(rockBlob(i, 0), rock, { position: polar(a, d, 0.25 * s * 0.7 - 0.005), scale: [s, s * 0.7, s * 0.85], yaw: a, tint: this.detailRand(0.75, 1), detail: 4 });
    }
  }

  /** One fire-ring stone at angle `a` with its long side along the ring and its flat bottom at `y0`; sooty on the side facing the fire. */
  private addRingStone(b: MergeBuilder, rock, variant: number, ringRadius: number, a: number, [sx, sy, sz]: XYZ, y0: number, shade: number) {
    const soot = (x: number, _y: number, z: number) => shade * (0.45 + 0.55 * smoothstep(ringRadius - sz, ringRadius + 0.3 * sz, Math.hypot(x, z)));
    b.add(stone(variant), rock, { position: polar(a, ringRadius, y0 + 0.3 * sy - 0.01), scale: [sx, sy, sz], yaw: -a - Math.PI / 2, tint: soot, detail: 4 });
  }

  /** Coals on the ash bed (glowing when lit, charcoal and an ash heap when not) and a few sparks above the flame. */
  private addEmbers(b: MergeBuilder, radius: number, flameSize: number, lit: boolean) {
    const coals = Array.from({ length: this.detailInt(7, 10) }, () => ({
      at: polar(this.detailRand(0, Math.PI * 2), Math.sqrt(this.detailRand(0.02, 1)) * radius * 0.5, 0.025), size: this.detailRand(0.035, 0.065), yaw: this.detailRand(0, Math.PI),
    }));
    const sparks = Array.from({ length: this.detailInt(3, 5) }, () => ({
      at: polar(this.detailRand(0, Math.PI * 2), this.detailRand(0.05, 0.2), 0.08 + flameSize * this.detailRand(0.95, 1.4)), size: this.detailRand(0.012, 0.022),
    }));
    for (const { at, size, yaw } of coals) {
      const scale = [size, size * 0.5, size * 0.8];
      if (lit) b.add(spark(), glow(), { position: at, scale, yaw });
      else b.add(spark(), paintMaterial(), { position: at, scale, yaw, tint: (_x, y) => paint(y > at[1] + 0.001 ? 0x8a837c : 0x2b2724) });
    }
    if (lit) for (const { at, size } of sparks) b.add(spark(), core(), { position: at, scale: [size, size * 1.6, size] });
    else b.add(cone(), paintMaterial(), { position: [0, 0.045, 0], scale: [radius * 0.3, 0.06, radius * 0.3], tint: paint(0x8f8a84) });
  }

  /** Fire logs as a pinwheel 'star' (the original look), a 'teepee', a log 'cabin' or a 'lean-to'. `jitter` holds one base-stream angle offset per log. */
  private addFireLogs(b: MergeBuilder, wood, layout: string, radius: number, n: number, jitter: number[]) {
    // Charred towards the fire: dark near the centre, bark-coloured at the outer ends.
    const charred = (x: number, _y: number, z: number) => 0.25 + 0.75 * Math.min(1, Math.hypot(x, z) / (radius * 0.55));
    if (layout === 'star') {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + jitter[i];
        const q = new Quaternion().setFromEuler(new Euler(Math.PI / 2 - 0.35, 0, 0)).premultiply(new Quaternion().setFromEuler(new Euler(0, a, 0)));
        b.add(log(), wood, { position: [Math.cos(a) * radius * 0.25, 0.14, -Math.sin(a) * radius * 0.25], scale: [0.07, radius * 1.1, 0.07], quaternion: q, uv: 'cyl', tint: charred });
      }
    } else if (layout === 'teepee') {
      // Split logs leaning together; each passes just beside the centre, so their tops cross like a real teepee.
      const poles = n + 2, apexY = radius * 0.75 + 0.12, footRadius = radius * 0.45;
      for (let i = 0; i < poles; i++) {
        const a = (i / poles) * Math.PI * 2 + (i < n ? jitter[i] : this.detailRand(-0.15, 0.15));
        const foot = polar(a, footRadius, 0), cross = polar(a + Math.PI, this.detailRand(0.015, 0.04), apexY);
        const reach = this.detailRand(1.08, 1.2);
        addBetween(b, log(), wood, foot, foot.map((v, k) => v + (cross[k] - v) * reach), this.detailRand(0.032, 0.045), { tint: charred });
      }
    } else if (layout === 'cabin') {
      // Log cabin: layers of two parallel logs, each layer turned 90 degrees, kindling in the middle.
      const layers = Math.max(2, Math.round(n / 2)), r = 0.05, half = radius * 0.3;
      for (let k = 0; k < layers; k++) {
        const frame = localFrame(0, 0, jitter[0] * 10 + (k % 2) * Math.PI / 2 + this.detailRand(-0.08, 0.08));
        const y = r * 0.9 + k * r * 1.8;
        for (const side of [-1, 1]) {
          const z = side * half + this.detailRand(-0.02, 0.02), reach = half + this.detailRand(0.07, 0.12);
          addBetween(b, log(), wood, frame(-reach, y, z), frame(reach, y, z), r, { tint: charred });
        }
      }
      for (let i = 0; i < 3; i++) {
        const a = jitter[i % n] + (i * Math.PI * 2) / 3;
        addBetween(b, stick(), wood, polar(a, half * 0.6, 0.02), polar(a + Math.PI, 0.02, layers * r * 1.8 + 0.04), 0.015, { tint: charred });
      }
    } else {
      // Lean-to: a thick backlog shelters the fire; thinner sticks lean on it from the open side.
      const frame = localFrame(0, 0, jitter[0] * 20), r = 0.08, back = -radius * 0.3, length = radius * 1.15;
      addBetween(b, log(), wood, frame(-length / 2, r * 0.9, back), frame(length / 2, r * 0.9, back), r, { tint: charred });
      for (let i = 0; i < n - 1; i++) {
        const x = (i - (n - 2) / 2) * (length * 0.8 / Math.max(1, n - 2)) + jitter[i + 1] * 0.2;
        addBetween(b, log(), wood, frame(x, 0.02, radius * 0.4), frame(x * 0.85, r * 1.9 + 0.035, back - r * 0.5), this.detailRand(0.03, 0.042), { tint: charred });
      }
    }
  }

  /** Small stack of split firewood beside the ring with its cut ends showing, and a box collider. */
  private addWoodpile(b: MergeBuilder, wood, angle: number, distance: number) {
    const count = this.detailInt(3, 5), r = this.detailRand(0.045, 0.06), length = this.detailRand(0.4, 0.55);
    const bottom = count <= 3 ? 2 : 3, spacing = r * 2.05;
    const yaw = -angle - Math.PI / 2; // local X runs along the ring
    const frame = localFrame(Math.cos(angle) * distance, Math.sin(angle) * distance, yaw);
    for (let i = 0; i < count; i++) {
      // Bottom row side by side; upper logs rest in the grooves between them.
      const upper = i >= bottom, slot = upper ? i - bottom + 0.5 : i;
      const z = (slot - (bottom - 1) / 2) * spacing, y = upper ? r * 2.65 : r * 0.95;
      const shift = this.detailRand(-0.04, 0.04), half = length * this.detailRand(0.45, 0.52), thick = r * this.detailRand(0.92, 1.04);
      const from = frame(shift - half, y, z), to = frame(shift + half, y, z);
      addBetween(b, log(), wood, from, to, thick, { tint: this.detailTint(0.1) });
      addCutEnds(b, from, to, thick);
    }
    const height = count > bottom ? r * 3.65 : r * 1.95;
    this.addShape('box', { size: [length + 0.08, height, bottom * spacing] }, frame(0, height / 2, 0), yawRotation(yaw), 'woodpile');
  }

  /** Roasting spit: two forked posts, an iron rod with a crank and either a skewer of vegetables or a hanging kettle. */
  private addSpit(b: MergeBuilder, wood, radius: number, grow: number, angle: number, flameSize: number) {
    const kettle = this.detailChance(0.4);
    const span = radius + 0.2, rp = 0.14 * grow, ph = 0.18 * grow;
    const potBottom = 0.08 + flameSize * 0.85;
    const rodY = kettle ? potBottom + ph * 0.95 + rp * 0.8 + 0.02 : 0.08 + flameSize + 0.03;
    // u runs along the rod, v across it.
    const point = (u: number, y: number, v = 0): XYZ => [Math.cos(angle) * u - Math.sin(angle) * v, y, Math.sin(angle) * u + Math.cos(angle) * v];
    for (const side of [-1, 1]) {
      const crotch = point(side * span, rodY - 0.01), top = rodY + 0.09;
      addBetween(b, log(), wood, point(side * span, -0.03), crotch, 0.028, { tint: this.detailTint(0.08) });
      for (const v of [-1, 1]) addBetween(b, stick(), wood, crotch, point(side * span, top, v * 0.05), 0.012);
      this.addShape('cylinder', { radius: 0.035, height: top }, point(side * span, top / 2), null, 'spit');
    }
    const end = span + 0.07, rod = rodY + 0.012;
    addBetween(b, cord(), iron(), point(-end, rod), point(end, rod), 0.01);
    addBetween(b, cord(), iron(), point(end, rod), point(end, rod - 0.08), 0.008);
    addBetween(b, cord(), iron(), point(end, rod - 0.08), point(end + 0.06, rod - 0.08), 0.011);
    if (kettle) {
      const bailTop = this.addPot(b, point(0, potBottom), rp, ph, null);
      addBetween(b, cord(), iron(), point(0, bailTop - 0.005), point(0, rod), 0.006);
      return;
    }
    const chunks = this.detailInt(3, 5);
    for (let k = 0; k < chunks; k++) {
      const s = this.detailRand(0.038, 0.052) * grow;
      b.add(rockBlob(k, 0, false), paintMaterial(), {
        position: point((k - (chunks - 1) / 2) * 0.095 * grow, rod), scale: [s, s * 0.9, s], yaw: this.detailRand(0, 6),
        tint: paint(this.detailPick(SKEWER), this.detailRand(0.85, 1.05)),
      });
    }
  }

  /** Cooking pot hanging on a short chain from three lashed poles over the fire. */
  private addTripod(b: MergeBuilder, wood, radius: number, grow: number, angle: number, flameSize: number) {
    const rp = 0.16 * grow, ph = 0.21 * grow;
    const bailTop = this.addPot(b, [0, 0.08 + flameSize * 0.85, 0], rp, ph, this.detailPick(STEWS));
    const apexY = bailTop + this.detailRand(0.16, 0.28), spread = radius + 0.3;
    for (let k = 0; k < 3; k++) {
      const a = angle + (k * Math.PI * 2) / 3 + this.detailRand(-0.15, 0.15);
      const foot = polar(a, spread, -0.03), cross = polar(a + Math.PI, 0.025, apexY);
      const pole = addBetween(b, log(), wood, foot, foot.map((v, i) => v + (cross[i] - v) * 1.18), 0.026, { tint: this.detailTint(0.1) });
      this.addShape('cylinder', { radius: 0.03, height: pole.length }, pole.position, pole.quaternion, 'tripod');
    }
    b.add(log(), paintMaterial(), { position: [0, apexY, 0], scale: [0.05, 0.07, 0.05], tint: paint(ROPE) });
    addBetween(b, cord(), iron(), [0, apexY, 0], [0, bailTop - 0.005, 0], 0.006);
  }

  /** Iron cauldron (radius `rp`, height `ph`, bottom centre `at`) on a wire bail, showing `stew` with a ladle or a lid. Returns the bail's top. */
  private addPot(b: MergeBuilder, at: XYZ, rp: number, ph: number, stew: number | null) {
    const [x, y0, z] = at;
    b.add(cauldron(), iron(), { position: at, scale: [rp, ph, rp] });
    if (stew === null) {
      b.add(cone(), iron(), { position: [x, y0 + ph + rp * 0.08, z], scale: [rp * 0.9, rp * 0.2, rp * 0.9] });
      b.add(spark(), iron(), { position: [x, y0 + ph + rp * 0.2, z], scale: [rp * 0.12, rp * 0.12, rp * 0.12] });
    } else {
      b.add(disc8(), paintMaterial(), { position: [x, y0 + ph * 0.84, z], scale: [rp * 0.78, 1, rp * 0.78], tint: (px, _y, pz) => paint(stew, 1.15 - 0.4 * Math.hypot(px - x, pz - z) / rp) });
      const tilt = this.detailRand(0, Math.PI * 2);
      addBetween(b, stick(), paintMaterial(), [x + Math.cos(tilt) * rp * 0.2, y0 + ph * 0.6, z + Math.sin(tilt) * rp * 0.2],
        [x + Math.cos(tilt) * rp * 1.1, y0 + ph + rp * 0.35, z + Math.sin(tilt) * rp * 1.1], 0.009, { tint: paint(0x9a7448) });
    }
    b.add(arc(), iron(), { position: [x, y0 + ph * 0.95, z], scale: [rp * 0.97, rp * 0.8, rp * 0.97] });
    return y0 + ph * 0.95 + rp * 0.8;
  }
}

// ---------------------------------------------------------------------------
// Torch
// ---------------------------------------------------------------------------

const TORCH_HEADS = ['wrapped', 'cage', 'bundle', 'pitch'] as const;
const TORCH_FEET = ['stake', 'cairn', 'tripod'] as const;
const TORCH_BRACKETS = ['plate', 'scroll'] as const;
const TAR = 0x2a221c;
const CLOTH_WRAP = 0x6a5238;
/** Thin open 8-sided band: collars, bindings, cage rims and lantern collars (16 triangles). */
const band = () => shared('prop:band', () => new CylinderGeometry(1, 1, 1, 8, 1, true));
/** Capped 5-sided stick (20 triangles) for parts whose ends are seen: bundled torch sticks, posts. */
const rod = () => shared('prop:rod', () => new CylinderGeometry(1, 1, 1, 5));
/** Downward-pointing 5-sided cone: tar drips, tassel ends. */
const drip = () => shared('prop:drip', () => new ConeGeometry(1, 1, 5).rotateX(Math.PI));
/** Half torus with a thicker tube than `arc`, for small scrolls and curls. */
const curl = () => shared('prop:curl', () => new TorusGeometry(1, 0.16, 3, 8, Math.PI));
/** Centre of the wall-torch ring, in front of the bracket's backplate (wall surface at z = 0). */
const WALL_RING: XYZ = [0, 0.24, 0.16];
/** Tar-dipped torch head of height 1 (base radius 0.5, widest 1). */
const pitchHead = () => shared('prop:pitchhead', () => new LatheGeometry([
  new Vector2(0.5, 0), new Vector2(0.9, 0.18), new Vector2(1, 0.5), new Vector2(0.82, 0.85), new Vector2(0.4, 1), new Vector2(0, 1.04),
], 7));

/**
 * Wooden torch: tapered handle, iron collar and a burning head. `lit` toggles the flame. The seed picks a cloth
 * 'wrapped' head, an iron 'cage' of coals, a tied 'bundle' of sticks or a 'pitch' (tar) dipped head.
 * `mount: 'ground'` (default) plants the torch in an earth mound, a little cairn or an iron tripod stand;
 * `mount: 'wall'` builds a shorter torch leaning out of an iron wall bracket: the origin is the bracket's foot on
 * the wall surface and the torch leans out towards +Z.
 */
export class Torch extends WorldModel {
  declare _at: (h: number) => XYZ;
  declare _lean: Quaternion;
  constructor({ height = 1.2, lit = true, mount = 'ground', ...o }: any = {}) {
    super('Torch', o);
    const b = new MergeBuilder();
    const bark = this.surface('bark', null, true, NO_BIRCH);
    const head = this.detailPick(TORCH_HEADS), foot = this.detailPick(TORCH_FEET), bracket = this.detailPick(TORCH_BRACKETS);
    const onWall = mount === 'wall';
    // A wall torch is shorter and leans out of its bracket ring; the flame always burns straight up.
    const length = onWall ? Math.min(height, Math.max(0.45, height * 0.55)) : height;
    this._lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), onWall ? 0.42 : 0);
    const axis = new Vector3(0, 1, 0).applyQuaternion(this._lean);
    const base = onWall ? new Vector3(...WALL_RING).addScaledVector(axis, -0.3 * length) : new Vector3();
    this._at = (h) => base.clone().addScaledVector(axis, h).toArray() as XYZ;
    const handle = shared('prop:torchstick', () => new CylinderGeometry(1, 0.7, 1, 7));
    b.add(handle, bark, { position: this._at(length / 2), scale: [0.045, length, 0.045], quaternion: this._lean, uv: 'cyl' });
    this.part(b, log(), iron(), length - 0.2, [0.055, 0.04, 0.055]);
    const flameSize = this.addHead(b, bark, head, length, lit);
    if (onWall) this.addWallBracket(b, bracket, base);
    else this.addFoot(b, foot);
    if (lit) {
      const [x, y, z] = this._at(length);
      addFlame(b, x, y + (head === 'cage' ? 0.05 : 0.02), z, flameSize, 3);
    }
    b.build(this);
    if (onWall) this.addShape('cylinder', { radius: 0.06, height: length }, this._at(length / 2), this._lean.clone(), 'torch');
    else this.addShape('cylinder', { radius: 0.06, height }, [0, height / 2, 0], null, 'torch');
  }

  /** Point `h` up the handle, offset (`x`, `z`) sideways in the torch's own (leaning) frame, in model space. */
  private point(h: number, x = 0, z = 0): XYZ {
    const offset = new Vector3(x, 0, z).applyQuaternion(this._lean);
    const [px, py, pz] = this._at(h);
    return [px + offset.x, py + offset.y, pz + offset.z];
  }

  /** Adds a part centred `h` up the handle (offset `x`, `z` sideways), following the handle's lean and turned `yaw` about it. */
  private part(b: MergeBuilder, geometry, mat, h: number, scale: number[], opts: any = {}, x = 0, z = 0, yaw = 0) {
    b.add(geometry, mat, { ...opts, position: this.point(h, x, z), scale, quaternion: this._lean.clone().multiply(yawRotation(yaw)) });
  }

  /** Burning head at the top of a handle of length `top`. Returns the flame size. */
  private addHead(b: MergeBuilder, bark, head: string, top: number, lit: boolean) {
    const paintMat = paintMaterial();
    if (head === 'wrapped') {
      // Oil-soaked cloth in three bands, a cord tie below and a loose strip hanging down.
      for (let i = 0; i < 3; i++) {
        this.part(b, log(), paintMat, top - 0.14 + i * 0.06, [0.065 - i * 0.004, 0.06, 0.065 - i * 0.004], { tint: paint(CLOTH_WRAP, 0.8 + i * 0.1) }, 0, 0, i * 0.7 + this.detailRand(-0.2, 0.2));
      }
      this.part(b, band(), paintMat, top - 0.178, [0.05, 0.014, 0.05], { tint: paint(ROPE) });
      const side = this.detailRand(0, Math.PI * 2);
      this.part(b, box(), paintMat, top - 0.2, [0.022, 0.09, 0.006], { tint: paint(CLOTH_WRAP, 0.72), uv: 'box' }, Math.cos(side) * 0.066, Math.sin(side) * 0.066, Math.PI / 2 - side);
      this.part(b, rockBlob(1, 0, false), paintMat, top + 0.025, [0.055, 0.035, 0.055], { tint: paint(TAR) });
      return 0.32;
    }
    if (head === 'cage') {
      // Iron basket of curved straps holding coals.
      const straps = this.detailInt(4, 6), spin = this.detailRand(0, Math.PI);
      for (let i = 0; i < straps; i++) {
        const a = spin + (i / straps) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
        const low = this.point(top - 0.12, cx * 0.05, cz * 0.05), belly = this.point(top - 0.03, cx * 0.088, cz * 0.088), lip = this.point(top + 0.07, cx * 0.082, cz * 0.082);
        addBetween(b, box(), iron(), low, belly, 0.008, { uv: 'box' }, 0.008);
        addBetween(b, box(), iron(), belly, lip, 0.008, { uv: 'box' }, 0.008);
      }
      this.part(b, band(), iron(), top - 0.12, [0.052, 0.022, 0.052]);
      this.part(b, band(), iron(), top + 0.07, [0.084, 0.014, 0.084]);
      for (let i = 0; i < 4; i++) {
        const a = i * 1.9 + this.detailRand(0, 0.8), d = i === 3 ? 0 : 0.036;
        this.part(b, rockBlob(i, 0, false), lit ? glow() : paintMat, top - 0.015 + (i === 3 ? 0.04 : 0), [0.042, 0.036, 0.042], { tint: paint(0x2b2724) }, Math.cos(a) * d, Math.sin(a) * d, a);
      }
      return 0.38;
    }
    if (head === 'bundle') {
      // Splayed sticks tied around the handle top with two cords; their tips are charred.
      const inverse = this._lean.clone().invert(), origin = new Vector3(...this._at(0));
      const charred = (x: number, y: number, z: number) => 1 - 0.7 * smoothstep(top - 0.06, top + 0.05, new Vector3(x, y, z).sub(origin).applyQuaternion(inverse).y);
      const sticks = 6, spin = this.detailRand(0, Math.PI);
      for (let i = 0; i < sticks; i++) {
        const a = spin + (i / sticks) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), splay = this.detailRand(0.07, 0.085);
        addBetween(b, rod(), bark, this.point(top - 0.2, cx * 0.05, cz * 0.05), this.point(top + this.detailRand(0.02, 0.06), cx * splay, cz * splay), 0.016, { tint: charred });
      }
      this.part(b, band(), paintMat, top - 0.16, [0.07, 0.02, 0.07], { tint: paint(ROPE) });
      this.part(b, band(), paintMat, top - 0.07, [0.078, 0.02, 0.078], { tint: paint(ROPE, 0.88) });
      return 0.34;
    }
    // Pitch: a tar-dipped knob with a binding below and a few drips running down.
    this.part(b, pitchHead(), paintMat, top - 0.17, [0.068, 0.2, 0.068], { tint: paint(TAR, 1.1) });
    this.part(b, band(), paintMat, top - 0.175, [0.046, 0.02, 0.046], { tint: paint(ROPE) });
    const drips = this.detailInt(2, 4);
    for (let i = 0; i < drips; i++) {
      const a = this.detailRand(0, Math.PI * 2), length = this.detailRand(0.035, 0.065);
      this.part(b, drip(), paintMat, top - 0.14 - length / 2, [0.011, length, 0.011], { tint: paint(TAR) }, Math.cos(a) * 0.055, Math.sin(a) * 0.055);
    }
    return 0.34;
  }

  /** Base of a free-standing torch: an earth mound with pebbles, a little cairn or an iron tripod stand. */
  private addFoot(b: MergeBuilder, foot: string) {
    const paintMat = paintMaterial();
    if (foot === 'stake') {
      b.add(cone(), paintMat, { position: [0, 0.025, 0], scale: [0.14, 0.05, 0.14], yaw: this.detailRand(0, 1), tint: paint(0x6b5034) });
      for (let i = 0; i < 2; i++) {
        const a = this.detailRand(0, Math.PI * 2), s = this.detailRand(0.025, 0.04);
        b.add(rockBlob(i + 2, 0), paintMat, { position: polar(a, this.detailRand(0.12, 0.17), s * 0.15), scale: [s, s * 0.7, s], yaw: a, tint: paint(0x8a8680, this.detailRand(0.8, 1.1)) });
      }
    } else if (foot === 'cairn') {
      const rock = this.ownSurface('rock');
      const stones = this.detailInt(4, 6), spin = this.detailRand(0, Math.PI);
      for (let i = 0; i < stones; i++) {
        const a = spin + (i / stones) * Math.PI * 2, s = this.detailRand(0.06, 0.085);
        b.add(stone(i), rock, { position: polar(a, 0.085, s * 0.25 - 0.01), scale: [s, s * 0.8, s * 0.9], yaw: -a, tint: this.detailRand(0.8, 1.05), detail: 4 });
      }
      if (this.detailChance(0.6)) b.add(stone(3), rock, { position: polar(spin, 0.06, 0.1), scale: [0.05, 0.04, 0.045], yaw: spin, tint: 0.9, detail: 4 });
    } else {
      // Iron tripod stand: a collar around the handle and three splayed legs with flat feet.
      const collarY = this.detailRand(0.26, 0.36), spin = this.detailRand(0, Math.PI);
      b.add(band(), iron(), { position: [0, collarY, 0], scale: [0.05, 0.04, 0.05] });
      for (let k = 0; k < 3; k++) {
        const a = spin + (k * Math.PI * 2) / 3, footAt = polar(a, 0.2, 0.006);
        addBetween(b, box(), iron(), polar(a, 0.045, collarY), footAt, 0.012, { uv: 'box' }, 0.012);
        b.add(box(), iron(), { position: footAt, scale: [0.05, 0.012, 0.035], yaw: -a });
      }
    }
  }

  /** Wall bracket: backplate with rivets, an arm holding a ring around the handle and a cup under its foot; 'scroll' adds a curl and a spike. */
  private addWallBracket(b: MergeBuilder, bracket: string, foot: Vector3) {
    const plateHeight = bracket === 'scroll' ? 0.34 : 0.3, [, ringY, ringZ] = WALL_RING, ringRadius = 0.045;
    b.add(box(), iron(), { position: [0, plateHeight / 2, 0.0075], scale: [0.075, plateHeight, 0.015] });
    for (const y of [0.04, plateHeight - 0.04]) b.add(stud(), iron(), { position: [0, y, 0.02], scale: [0.012, 0.012, 0.012], quaternion: flat(new Quaternion(), Math.PI / 2, 0, 0) });
    // Upper arm and the ring the handle rests in.
    const armEnd = ringZ - ringRadius;
    b.add(box(), iron(), { position: [0, ringY, (0.015 + armEnd) / 2], scale: [0.016, 0.016, armEnd - 0.015] });
    b.add(band(), iron(), { position: [0, ringY, ringZ], scale: [ringRadius, 0.025, ringRadius], quaternion: this._lean });
    // Lower arm from the plate to the cup holding the handle's foot.
    addBetween(b, box(), iron(), [0, 0.035, 0.015], [foot.x, foot.y - 0.005, foot.z], 0.012, { uv: 'box' }, 0.012);
    b.add(shared('prop:torchcup', () => new CylinderGeometry(1, 0.6, 1, 8)), iron(), { position: this.point(0.02), scale: [0.042, 0.05, 0.042], quaternion: this._lean });
    if (bracket === 'scroll') {
      // Curl under the upper arm and a small spike on top of the plate.
      const span = (armEnd - 0.015) / 2;
      b.add(curl(), iron(), { position: [0, ringY - 0.008, 0.015 + span], scale: [span, span, 0.05], quaternion: flat(new Quaternion(), 0, Math.PI / 2, Math.PI) });
      b.add(cone(), iron(), { position: [0, plateHeight + 0.025, 0.0075], scale: [0.022, 0.05, 0.012] });
    }
  }
}

// ---------------------------------------------------------------------------
// Lantern
// ---------------------------------------------------------------------------

const LANTERN_BODIES = ['square', 'hex', 'round'] as const;
const LANTERN_CAPS = ['pyramid', 'dome', 'spire'] as const;
const LANTERN_HANDLES = ['ring', 'bail', 'hook'] as const;
const dome = () => shared('prop:dome', () => new SphereGeometry(1, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2));
/** Glass globe of height 1 and radius 1 (narrower at both ends) for the round lantern. */
const globe = () => shared('prop:globe', () => new LatheGeometry([
  new Vector2(0.55, 0), new Vector2(0.9, 0.18), new Vector2(1, 0.5), new Vector2(0.9, 0.82), new Vector2(0.55, 1),
], 8));
const fullRing = () => shared('prop:fullring', () => new TorusGeometry(1, 0.08, 3, 10));
/** n-sided prism (closed or open) of radius 1 and height 1: lantern plates, panes and vents. */
const prism = (sides: number, open = false) => shared(`prop:prism:${sides}:${open}`, () => new CylinderGeometry(1, 1, 1, sides, 1, open));

/**
 * Metal lantern: base, glowing glass, a cap and a handle. `hanging` makes the handle bigger. The seed picks a
 * square, six-sided or round glass body, plain rails, crossed bars or a grid over the panes, a flat or flared
 * base, a pyramid, dome or spire cap, a ring, bail or hook handle, and iron or brass.
 */
export class Lantern extends WorldModel {
  constructor({ height = 0.35, hanging = false, lit = true, ...o }: any = {}) {
    super('Lantern', o);
    const b = new MergeBuilder();
    const w = height * 0.5, base = 0.05, top = base + height;
    const pane = lit ? glow() : material(0xb9c6c8, true, true);
    const body = this.detailPick(LANTERN_BODIES), cap = this.detailPick(LANTERN_CAPS), handle = this.detailPick(LANTERN_HANDLES);
    const metal = this.detailChance(0.3) ? brass() : iron();
    const bars = this.detailPick(['rails', 'rails', 'cross', 'grid']), skirt = this.detailChance(0.5);
    // Square parts are 4-sided prisms turned 45 degrees so their faces line up with the posts.
    const sides = { square: 4, hex: 6, round: 8 }[body], turn = { square: Math.PI / 4, hex: Math.PI / 6, round: 0 }[body];
    const plate = { square: 0.81, hex: 0.62, round: 0.52 }[body] * w;
    const t = w * 0.12;
    if (skirt) b.add(shared(`prop:skirt:${sides}`, () => new CylinderGeometry(0.8, 1, 1, sides)), metal, { position: [0, base / 2, 0], scale: [plate * 0.96, base, plate * 0.96], yaw: turn });
    else b.add(prism(sides), metal, { position: [0, base / 2, 0], scale: [plate * 0.96, base, plate * 0.96], yaw: turn });
    if (body === 'round') this.addGlobe(b, metal, pane, w, base, height, t);
    else this.addPanes(b, metal, pane, body, sides, turn, bars, w, base, height, t);
    // Top plate, cap, vent knob and handle.
    b.add(prism(sides), metal, { position: [0, top, 0], scale: [plate, 0.025, plate], yaw: turn });
    const pyramid = () => shared(`prop:pyr:${sides}`, () => new ConeGeometry(1, 1, sides));
    let knobTop = top + 0.15;
    if (cap === 'pyramid') b.add(pyramid(), metal, { position: [0, top + 0.06, 0], scale: [plate * 0.98, 0.12, plate * 0.98], yaw: turn });
    else if (cap === 'dome') b.add(dome(), metal, { position: [0, top + 0.012, 0], scale: [plate * 0.8, 0.1, plate * 0.8] });
    else {
      // Spire: a vent band, then a tall point with a finial.
      b.add(prism(sides, true), metal, { position: [0, top + 0.03, 0], scale: [plate * 0.62, 0.035, plate * 0.62], yaw: turn });
      b.add(pyramid(), metal, { position: [0, top + 0.12, 0], scale: [plate * 0.72, 0.16, plate * 0.72], yaw: turn });
      b.add(spark(), metal, { position: [0, top + 0.215, 0], scale: [0.016, 0.026, 0.016] });
      knobTop = top + 0.235;
    }
    if (cap !== 'spire') b.add(log(), metal, { position: [0, top + 0.13, 0], scale: [w * 0.12, 0.04, w * 0.12] });
    this.addHandle(b, metal, handle, top, knobTop, plate, hanging);
    b.build(this);
    const h = height + 0.2 + (hanging ? 0.1 : 0);
    this.addShape('box', { size: [w, h, w] }, [0, h / 2, 0], null, 'lantern');
  }

  /** Square or six-sided glass body: panes, corner posts, bars across each pane and a door latch. */
  private addPanes(b: MergeBuilder, metal, pane, body: string, sides: number, turn: number, bars: string, w: number, base: number, height: number, t: number) {
    const top = base + height;
    const paneRadius = body === 'square' ? w * 0.41 * Math.SQRT2 : w * 0.47;
    b.add(prism(sides), pane, { position: [0, base + height / 2, 0], scale: [paneRadius, height * 0.96, paneRadius], yaw: turn });
    // Posts on the prism corners (turning the prisms by `turn` puts their corners at these angles), so one pane faces +Z.
    const corner = body === 'square' ? w * 0.5 * Math.SQRT2 : w * 0.5;
    const cornerAt = (i: number, y: number) => polar((i / sides) * Math.PI * 2 + (body === 'square' ? Math.PI / 4 : 0), corner, y);
    for (let i = 0; i < sides; i++) b.add(box(), metal, { position: cornerAt(i, base + height / 2), scale: [t, height, t], yaw: -(i / sides) * Math.PI * 2 });
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, mid = base + height / 2;
      if (bars === 'cross') {
        addBetween(b, box(), metal, cornerAt(i, base + 0.01), cornerAt(j, top - 0.01), t * 0.3, { uv: 'box' });
        addBetween(b, box(), metal, cornerAt(j, base + 0.01), cornerAt(i, top - 0.01), t * 0.3, { uv: 'box' });
        continue;
      }
      addBetween(b, box(), metal, cornerAt(i, mid), cornerAt(j, mid), t * 0.5, { uv: 'box' });
      if (bars === 'grid') {
        const [ax, , az] = cornerAt(i, 0), [bx, , bz] = cornerAt(j, 0);
        addBetween(b, box(), metal, [(ax + bx) / 2, base, (az + bz) / 2], [(ax + bx) / 2, top, (az + bz) / 2], t * 0.35, { uv: 'box' });
      }
    }
    // Door latch on the front pane.
    b.add(box(), metal, { position: [0, base + height * 0.64, corner * Math.cos(Math.PI / sides) + 0.004], scale: [t * 1.5, t * 0.7, 0.012] });
  }

  /** Round body: a glass globe held by guard wires and two collars. */
  private addGlobe(b: MergeBuilder, metal, pane, w: number, base: number, height: number, t: number) {
    b.add(globe(), pane, { position: [0, base, 0], scale: [w * 0.47, height, w * 0.47] });
    const wires = this.detailPick([4, 6]), spin = this.detailRand(0, Math.PI);
    for (let i = 0; i < wires; i++) {
      const a = spin + (i / wires) * Math.PI * 2;
      // Bottom collar -> out around the bulge -> top collar, never cutting into the glass.
      const path = [[0.7, 0.02], [1, 0.2], [1, 0.8], [0.7, 0.98]].map(([k, f]) => polar(a, w * 0.49 * k, base + height * f));
      for (let k = 0; k < 3; k++) addBetween(b, box(), metal, path[k], path[k + 1], t * 0.35, { uv: 'box' });
    }
    for (const f of [0.04, 0.96]) b.add(band(), metal, { position: [0, base + height * f, 0], scale: [w * 0.35, height * 0.08, w * 0.35] });
  }

  /** Handle above the knob at height `y`: a ring, a wire bail from the top plate's edge or a shepherd's hook (bigger when `hanging`). */
  private addHandle(b: MergeBuilder, metal, handle: string, top: number, y: number, plate: number, hanging: boolean) {
    const size = hanging ? 0.07 : 0.05;
    if (handle === 'ring') {
      b.add(fullRing(), metal, { position: [0, y + size, 0], scale: [size, size, size] });
    } else if (handle === 'bail') {
      b.add(arc(), metal, { position: [0, top + 0.01, 0], scale: [plate * 0.92, y - top + size * 0.8, plate * 0.92], yaw: this.detailPick([0, Math.PI / 2]) });
    } else {
      // Shepherd's hook: a stem with a hook curling over at the top.
      const stem = size * 1.3;
      b.add(box(), metal, { position: [0, y + stem / 2, 0], scale: [size * 0.16, stem, size * 0.16] });
      b.add(curl(), metal, { position: [size * 0.4, y + stem, 0], scale: [size * 0.4, size * 0.5, size * 0.4] });
      b.add(box(), metal, { position: [size * 0.8, y + stem - size * 0.15, 0], scale: [size * 0.14, size * 0.3, size * 0.14] });
    }
  }
}

// ---------------------------------------------------------------------------
// Chest
// ---------------------------------------------------------------------------

const CHEST_LIDS = ['dome', 'flat', 'peaked'] as const;
const CHEST_LOCKS = ['plate', 'round', 'hasp'] as const;
const CHEST_HANDLES = ['iron', 'iron', 'rope', 'none'] as const;
/** Painted chests: multipliers on the plank texture for oxblood red, faded blue and moss green paint. */
const CHEST_PAINTS: readonly RGB[] = [[1.35, 0.62, 0.5], [0.62, 0.86, 1.2], [0.8, 1.08, 0.66]];
/** What lies on the gold of an open chest besides loose coins. */
const CHEST_EXTRAS = ['gems', 'cloth', 'scrolls', 'none'] as const;
/** Ruby, sapphire, emerald and amethyst. */
const GEMS = [0xd0203a, 0x2a5ad8, 0x22a060, 0x9a3ad0];
/** Folded cloth in an open chest: wine, royal blue, plum. */
const CHEST_CLOTHS = [0x8a2438, 0x2a4a9a, 0x6a2a7a];
const PARCHMENT = 0xe8d8a8;
const KEYHOLE = 0x151515;
/** Unit box with its bottom face at y = 0: flat lids and boards laid on top of something. */
const slab = () => shared('prop:slab', () => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
/**
 * Travelling-trunk lid: a flat top with sloped shoulders (bottom at y = 0, z from -1 to 1, top at
 * y = 1, like the dome lid's unit half cylinder), extruded along X and centred. 20 triangles.
 */
const hipLid = () => shared('prop:hiplid', () => new ExtrudeGeometry(new Shape([
  new Vector2(-1, 0), new Vector2(1, 0), new Vector2(1, 0.45), new Vector2(0.5, 1), new Vector2(-0.5, 1), new Vector2(-1, 0.45),
]), { depth: 1, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.5, 0, 0));
/** Turns a part's +Y towards +Z (studs and plates on a front face). */
const FACING_FRONT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
/** Turns the `curl` arch (in the XY plane, ends at x = ±1) into a handle hanging down in the YZ plane (on a side face). */
const HANGING_SIDE = new Quaternion().setFromEuler(new Euler(Math.PI, Math.PI / 2, 0, 'YXZ'));

/**
 * Wooden chest with iron bands, corner caps and a lid. `open` raises the lid (gold inside and, by seed, gems,
 * a folded cloth or scrolls, plus loose coins); `locked` adds a lock to a closed chest. `lid` is the lid shape:
 * 'dome' (default), 'flat' or 'peaked' (a travelling trunk). The seed picks painted or bare wood, iron or brass
 * fittings, studs, a third band, iron or rope side handles and the lock style (a plate, a round escutcheon or a
 * hasp with a padlock).
 */
export class Chest extends WorldModel {
  constructor({ width = 0.9, depth = 0.55, height = 0.5, open = false, locked = true, lid: lidOption = 'dome', ...o }: any = {}) {
    super('Chest', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const lidH = 0.2;
    const lidShape = CHEST_LIDS.includes(lidOption) ? lidOption : 'dome';
    // Seeded look (detail stream), drawn up front and in full so `open`, `locked` and `lid` never shift each other.
    const painted = this.detailChance(0.3), paintTint = this.detailPick(CHEST_PAINTS), grain = this.detailTint(0.06) as RGB;
    const woodTint = painted ? times(paintTint, grain) : grain;
    const fittings = this.detailChance(0.25) ? brass() : iron();
    const studded = this.detailChance(0.6), centreBand = this.detailChance(0.35);
    const handle = this.detailPick(CHEST_HANDLES), lockStyle = this.detailPick(CHEST_LOCKS);
    const extra = this.detailPick(CHEST_EXTRAS), extraColour = this.detailInt(0, 3);
    const scatter = Array.from({ length: 5 }, () => [this.detailRand(-1, 1), this.detailRand(-1, 1), this.detailRand(0, Math.PI)]);
    const coins = this.detailInt(2, 5);

    b.add(box(), wood, { position: [0, height / 2, 0], scale: [width, height, depth], tint: times(woodTint, this.rand(0.9, 1.05)) });
    this.addShape('box', { size: [width, height, depth] }, [0, height / 2, 0], null, 'chest');
    const bands = centreBand ? [-0.3, 0, 0.3] : [-0.3, 0.3];
    for (const x of bands) b.add(box(), fittings, { position: [x * width, height / 2, 0], scale: [0.06, height + 0.02, depth + 0.02] });
    // Corner caps on all eight corners of the box (the lower ones double as feet).
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      b.add(box(), fittings, { position: [x * (width / 2 - 0.03), 0.06, z * (depth / 2 - 0.03)], scale: [0.08, 0.12, 0.08] });
      b.add(box(), fittings, { position: [x * (width / 2 - 0.03), height - 0.09, z * (depth / 2 - 0.03)], scale: [0.08, 0.1, 0.08] });
    }
    b.add(box(), fittings, { position: [0, height - 0.02, 0], scale: [width + 0.02, 0.04, depth + 0.02] });
    if (studded) {
      // Rivets down the bands (front and back) and along the front of the rim band.
      const rivet = (x: number, y: number, side: number) => b.add(stud(), fittings, {
        position: [x, y, side * (depth / 2 + 0.017)], scale: [0.017, 0.014, 0.017], quaternion: side > 0 ? FACING_FRONT : FACING_FRONT.clone().invert(),
      });
      for (const x of bands) for (const f of [0.22, 0.5]) for (const side of [-1, 1]) rivet(x * width, f * height, side);
      for (const f of [-0.42, -0.15, 0.15, 0.42]) rivet(f * width, height - 0.02, 1);
    }
    // Hinges on the back, straddling the lid line.
    for (const x of [-0.16, 0.16]) b.add(box(), fittings, { position: [x * width, height - 0.03, -depth / 2 - 0.008], scale: [0.07, 0.1, 0.014] });
    if (handle !== 'none') for (const side of [-1, 1]) {
      const rope = handle === 'rope', y = height * 0.62;
      const mat = rope ? paintMaterial() : fittings, tint = rope ? paint(ROPE) : 1;
      b.add(curl(), mat, { position: [side * (width / 2 + 0.014), y, 0], scale: [0.06, 0.07, 0.07], quaternion: HANGING_SIDE, tint });
      if (rope) for (const z of [-0.06, 0.06]) b.add(spark(), mat, { position: [side * (width / 2 + 0.01), y, z], scale: [0.02, 0.022, 0.02], tint });
      else b.add(box(), fittings, { position: [side * (width / 2 + 0.006), y, 0], scale: [0.012, 0.04, 0.16] });
    }

    // Lid: the domed half cylinder, a flat board lid or a trunk lid, each with its bands and a convex collider.
    const lidHeight = { dome: lidH, flat: 0.09, peaked: lidH * 1.15 }[lidShape];
    const lidBody = { dome: halfCyl, flat: slab, peaked: hipLid }[lidShape]();
    const lidBand = { dome: halfBand, flat: slab, peaked: hipLid }[lidShape]();
    const across = lidShape === 'flat' ? 2 : 1; // the slab spans z = -0.5..0.5, the dome and trunk profiles -1..1
    const lid = (q: Quaternion, at: (x: number) => XYZ) => {
      const position = at(0), scale: XYZ = [width + 0.02, lidHeight, (depth / 2 + 0.01) * across];
      b.add(lidBody, wood, { position, scale, quaternion: q, tint: woodTint });
      const vertices = lidBody.attributes.position;
      const points = new Map<string, number[]>();
      const lidScale = new Vector3(...scale), lidCenter = new Vector3(...position);
      for (let i = 0; i < vertices.count; i++) {
        const point = new Vector3().fromBufferAttribute(vertices, i).multiply(lidScale)
          .applyQuaternion(q).add(lidCenter).toArray();
        points.set(point.join(','), point);
      }
      this.addShape('convex', { points: [...points.values()] }, [0, 0, 0], null, 'lid');
      for (const x of bands) b.add(lidBand, fittings, { position: at(x * width), scale: [0.07, lidHeight + 0.015, (depth / 2 + 0.025) * across], quaternion: q });
      for (const x of [-1, 1]) b.add(lidBand, fittings, { position: at(x * (width / 2 - 0.02)), scale: [0.05, lidHeight + 0.012, (depth / 2 + 0.02) * across], quaternion: q });
    };
    if (open) {
      const a = -1.9, q = new Quaternion().setFromEuler(new Euler(a, 0, 0));
      // The lid centre sits depth/2 in front of the hinge (back top edge); swing that offset with the lid.
      lid(q, (x) => [x, height - Math.sin(a) * depth / 2, -depth / 2 + Math.cos(a) * depth / 2]);
      b.add(box(), material(0x2a1c12, true, true), { position: [0, height - 0.03, 0], scale: [width - 0.06, 0.02, depth - 0.06] });
      // Heap of gold: low mounds (only their tops show above the rim).
      for (let i = 0; i < 9; i++) {
        const s = 0.07 + 0.03 * Math.sin(i * 1.7);
        b.add(dome(), glow(), { position: [((i % 3) - 1) * width * 0.28 + 0.03 * Math.sin(i), height - 0.03, (Math.floor(i / 3) - 1) * depth * 0.25], scale: [s * 1.6, s + 0.01, s * 1.4], yaw: i });
      }
      this.addTreasure(b, extra, extraColour, scatter, coins, width, height, depth);
    } else {
      lid(new Quaternion(), (x) => [x, height, 0]);
      if (locked) this.addLock(b, lockStyle, fittings, height, depth);
    }
    b.build(this);
  }

  /** Lock on the front at the lid line: a brass plate, a round escutcheon with a strap from the lid, or a hasp with a padlock. */
  private addLock(b: MergeBuilder, style: string, fittings, height: number, depth: number) {
    const front = depth / 2, keyhole = material(KEYHOLE, true, true);
    if (style === 'plate') {
      b.add(box(), brass(), { position: [0, height, front + 0.02], scale: [0.11, 0.14, 0.03] });
      b.add(box(), keyhole, { position: [0, height - 0.01, front + 0.036], scale: [0.02, 0.05, 0.005] });
    } else if (style === 'round') {
      b.add(box(), fittings, { position: [0, height + 0.005, front + 0.018], scale: [0.045, 0.07, 0.012] });
      b.add(cyl(), brass(), { position: [0, height - 0.05, front + 0.016], scale: [0.055, 0.02, 0.055], quaternion: FACING_FRONT });
      b.add(box(), keyhole, { position: [0, height - 0.055, front + 0.027], scale: [0.016, 0.035, 0.004] });
    } else {
      const lockY = height - 0.115;
      b.add(box(), fittings, { position: [0, height - 0.02, front + 0.016], scale: [0.045, 0.1, 0.012] });
      b.add(curl(), brass(), { position: [0, lockY + 0.027, front + 0.03], scale: [0.022, 0.035, 0.04] });
      b.add(box(), brass(), { position: [0, lockY, front + 0.03], scale: [0.065, 0.055, 0.025] });
      b.add(box(), keyhole, { position: [0, lockY - 0.006, front + 0.0435], scale: [0.012, 0.022, 0.003] });
    }
  }

  /** Extras on the gold of an open chest (gems, a folded cloth over the front edge or scrolls) and loose coins, some on the ground. */
  private addTreasure(b: MergeBuilder, extra: string, colour: number, scatter: number[][], coins: number, width: number, height: number, depth: number) {
    const paints = paintMaterial();
    if (extra === 'gems') for (let i = 0; i < 3; i++) {
      const [u, v, turn] = scatter[i];
      b.add(spark(), paints, { position: [(i - 1) * width * 0.24 + u * 0.03, height + 0.07, v * depth * 0.2], scale: [0.032, 0.042, 0.032], yaw: turn, tint: paint(GEMS[(colour + i) % GEMS.length], 1.25) });
    } else if (extra === 'cloth') {
      // Folded over the front rim: one layer on the gold, one hanging outside with a gold trim.
      const x = width * (0.2 + 0.05 * scatter[0][0]), tint = paint(CHEST_CLOTHS[colour % CHEST_CLOTHS.length]);
      b.add(box(), paints, { position: [x, height + 0.06, depth * 0.1], scale: [width * 0.28, 0.02, depth * 0.62], tint });
      b.add(box(), paints, { position: [x, height - 0.04, depth / 2 + 0.012], scale: [width * 0.28, 0.21, 0.014], tint: times(tint, 0.85) });
      b.add(box(), brass(), { position: [x, height - 0.14, depth / 2 + 0.013], scale: [width * 0.28 + 0.004, 0.018, 0.016] });
    } else if (extra === 'scrolls') for (let i = 0; i < 2; i++) {
      const [u, v, turn] = scatter[i];
      const q = flat(new Quaternion(), 0, turn * 0.4 + i * 0.9 - 0.4, Math.PI / 2);
      const at: XYZ = [(i - 0.5) * width * 0.3 + u * 0.03, height + 0.075, v * depth * 0.12];
      b.add(log(), paints, { position: at, scale: [0.03, width * 0.32, 0.03], quaternion: q, tint: paint(PARCHMENT) });
      b.add(band(), paints, { position: at, scale: [0.033, 0.025, 0.033], quaternion: q, tint: paint(0xa02020) });
    }
    // Loose coins: on the gold, and the last one or two dropped in front of the chest.
    for (let i = 0; i < coins; i++) {
      const [u, v, turn] = scatter[i];
      const dropped = i >= coins - (coins > 3 ? 2 : 1);
      const position: XYZ = dropped
        ? [u * width * 0.4, 0.004, depth / 2 + 0.08 + Math.abs(v) * 0.15]
        : [u * width * 0.36, height + 0.045 + 0.02 * Math.abs(v), v * depth * 0.28];
      b.add(log(), glow(), { position, scale: [0.03, 0.007, 0.03], quaternion: flat(new Quaternion(), dropped ? 0 : 0.35 * v, turn, dropped ? 0 : 0.3 * u) });
    }
  }
}

// ---------------------------------------------------------------------------
// Barrel
// ---------------------------------------------------------------------------

/** Hoop layouts as height shares: four classic hoops, three pairs, three, or two wide ones. */
const BARREL_HOOPS: readonly (readonly number[])[] = [[0.06, 0.24, 0.76, 0.94], [0.05, 0.12, 0.3, 0.7, 0.88, 0.95], [0.08, 0.5, 0.92], [0.1, 0.9]];
const BARREL_HEADS = ['bung', 'bung', 'boards', 'lid', 'open'] as const;
const BARREL_CONTENTS = ['water', 'apples', 'grain'] as const;
const BARREL_MARKS = ['none', 'stripe', 'cross', 'ring'] as const;
/** Painted marks: soot black, chalk white, brick red, navy. */
const MARK_PAINTS = [0x2a2420, 0xe8e0cc, 0xa03a2a, 0x2a3a5a];
/** Apple reds, greens and yellow. */
const APPLES = [0xb8282a, 0xc83a20, 0x7aa83a, 0xd8b83a];
const GRAIN = 0xd8b870, WATER = 0x3a6878;
/**
 * Stave `i` of the 16 staves of `barrelBody` as a separate piece (16 triangles), so each stave takes its own
 * tint. It keeps the whole lathe's UVs and bounding box, so the 'cyl' texture mapping matches the single body.
 */
const stave = (i: number) => shared(`prop:stave:${i}`, () => {
  const whole = barrelBody();
  const slice = whole.clone();
  slice.setIndex(Array.from(whole.index.array as ArrayLike<number>).slice(i * 48, (i + 1) * 48)); // 8 rows x 2 triangles x 3 per segment
  const g = slice.toNonIndexed();
  whole.computeBoundingBox();
  g.boundingBox = whole.boundingBox.clone();
  return g;
});
/** Open cylinder turned inside out (visible from within): the inside wall of an open barrel. */
const innerWall = () => shared('prop:innerwall', () => new CylinderGeometry(1, 1, 1, 16, 1, true).scale(-1, 1, 1));
const disc16 = () => shared('prop:disc16', () => new CircleGeometry(1, 16).rotateX(-Math.PI / 2));
/** Flat ring (a torus with a 2-sided tube, so a double-sided band of width 0.36) facing ±Z: painted rings and stencils. */
const annulus = () => shared('prop:annulus', () => new TorusGeometry(1, 0.18, 2, 12));
/** Low-poly apple-sized ball (36 triangles). */
const pebble = () => shared('prop:pebble', () => new SphereGeometry(1, 6, 4));

/**
 * Bulging barrel of 16 staves with hoops. The seed picks stave tints (with an odd replaced stave), the hoop layout
 * (iron or willow), the head (bunged, boards, a loose lid or open with water, apples or grain), a tap and a painted mark.
 */
export class Barrel extends WorldModel {
  constructor({ radius = 0.35, height = 0.9, ...o }: any = {}) {
    super('Barrel', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const shade = this.rand(0.9, 1.05);
    const replaced = this.detailInt(0, 15);
    for (let i = 0; i < 16; i++) {
      const tint = times(this.detailTint(0.07) as RGB, shade * (i === replaced ? 0.8 : 1));
      b.add(stave(i), wood, { position: [0, height / 2, 0], scale: [radius, height, radius], tint, uv: 'cyl' });
    }
    const hoops = this.detailPick(BARREL_HOOPS), willow = this.detailChance(0.2);
    const head = this.detailPick(BARREL_HEADS), contents = this.detailPick(BARREL_CONTENTS);
    const tap = this.detailChance(0.3), mark = this.detailPick(BARREL_MARKS), markPaint = this.detailPick(MARK_PAINTS);
    const fruit = Array.from({ length: 7 }, () => [this.detailInt(0, APPLES.length - 1), this.detailRand(0, Math.PI * 2)]);

    const end = radius * bulge(0);
    b.add(cyl(), wood, { position: [0, 0.04, 0], scale: [end * 0.97, 0.06, end * 0.97], tint: 0.8 });
    this.addHead(b, wood, head, contents, fruit, end, height);
    for (const t of hoops) {
      const r = radius * bulge(t) + (willow ? 0.01 : 0.006);
      if (willow) b.add(tube(), wood, { position: [0, t * height, 0], scale: [r, 0.06, r], tint: 0.62 });
      else b.add(tube(), iron(), { position: [0, t * height, 0], scale: [r, 0.045, r] });
    }
    // Painted mark on the front, between hoops (a stripe goes all around).
    const markT = hoops.includes(0.5) ? 0.29 : 0.5, markR = radius * bulge(markT), paints = paintMaterial(), markTint = paint(markPaint);
    if (mark === 'stripe') b.add(tube(), paints, { position: [0, markT * height, 0], scale: [markR + 0.004, height * 0.06, markR + 0.004], tint: markTint });
    else if (mark === 'cross') {
      for (const turn of [-1, 1]) b.add(box(), paints, { position: [0, markT * height, markR + 0.004], scale: [radius * 0.42, 0.035, 0.004], quaternion: flat(new Quaternion(), 0, 0, turn * Math.PI / 4), tint: markTint });
    } else if (mark === 'ring') b.add(annulus(), paints, { position: [0, markT * height, markR + 0.006], scale: [radius * 0.2, radius * 0.2, 1], tint: markTint });
    if (tap) {
      // Wooden spigot low on the front, with its turning key.
      const y = height * 0.2, z = radius * bulge(0.2);
      addBetween(b, log(), wood, [0, y, z - 0.01], [0, y, z + 0.075], 0.02, { tint: 0.55 });
      addBetween(b, log(), wood, [0, y, z + 0.06], [0, y - 0.04, z + 0.06], 0.012, { tint: 0.5 });
      b.add(box(), wood, { position: [0, y + 0.03, z + 0.035], scale: [0.012, 0.04, 0.03], tint: 0.6 });
    }
    b.build(this);
    this.addShape('cylinder', { radius: radius * 1.08, height }, [0, height / 2, 0], null, 'barrel');
  }

  /** Top of the barrel: a bunged head, a head of boards, a loose lid with a batten, or open with its contents near the rim. */
  private addHead(b: MergeBuilder, wood, head: string, contents: string, fruit: number[][], end: number, height: number) {
    const dark = material(0x2a1f16, true, true);
    if (head !== 'open') {
      b.add(cyl(), wood, { position: [0, height - 0.04, 0], scale: [end * 0.97, 0.06, end * 0.97], tint: 0.8 });
      const bungX = head === 'bung' ? 0 : end * 0.55;
      b.add(cyl(), dark, { position: [bungX, height - 0.02, 0], scale: [end * 0.12, 0.012, end * 0.12] });
    }
    if (head === 'boards') {
      // Seams between the three boards of the head.
      for (const x of [-0.33, 0.33]) b.add(box(), dark, { position: [x * end, height - 0.0095, 0], scale: [0.008, 0.002, end * 1.8] });
    } else if (head === 'lid') {
      b.add(cyl(), wood, { position: [0.02, height + 0.005, 0], scale: [end * 1.04, 0.03, end * 1.04], tint: 0.72, yaw: 0.3 });
      b.add(box(), wood, { position: [0.02, height + 0.035, 0], scale: [0.07, 0.03, end * 1.5], tint: 0.6, yaw: 0.3 });
    } else if (head === 'open') {
      // Inner wall from the contents up to the rim, a rounded rim and the contents' surface.
      const surface = height - 0.07, paints = paintMaterial();
      b.add(innerWall(), wood, { position: [0, (surface + height) / 2, 0], scale: [end * 0.985, height - surface, end * 0.985], tint: 0.5, uv: 'cyl' });
      b.add(rim(), wood, { position: [0, height, 0], scale: [end * 0.99, end * 0.99, 0.12], quaternion: FACING_FRONT, tint: 0.7 });
      if (contents === 'water') b.add(disc16(), paints, { position: [0, surface + 0.02, 0], scale: [end * 0.985, 1, end * 0.985], tint: paint(WATER) });
      else if (contents === 'grain') b.add(dome(), paints, { position: [0, surface, 0], scale: [end * 0.985, 0.07, end * 0.985], tint: paint(GRAIN) });
      else {
        b.add(disc16(), dark, { position: [0, surface, 0], scale: [end * 0.985, 1, end * 0.985] });
        fruit.forEach(([colour, angle], i) => {
          const at = i === 0 ? [0, 0] : [Math.cos(angle) * end * 0.55, Math.sin(angle) * end * 0.55];
          b.add(pebble(), paints, { position: [at[0], surface + 0.04 + (i === 0 ? 0.03 : 0), at[1]], scale: [0.055, 0.05, 0.055], yaw: angle, tint: paint(APPLES[colour]) });
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Crate
// ---------------------------------------------------------------------------

const CRATE_BRACES = ['z', 'x', 'frame', 'slats', 'plain'] as const;
const STENCILS = ['ring', 'cross', 'saltire', 'bars', 'diamond', 'arrow'] as const;
const STRAW = 0xd8b860;

/**
 * Wooden crate with corner battens. The seed picks how the sides are braced (a Z or X brace, a cross frame, gapped
 * slats or plain boards), lid battens with nails, stencilled marks, rope handles and straw packing poking out.
 */
export class Crate extends WorldModel {
  constructor({ edge: s = 0.7, ...o }: any = {}) {
    super('Crate', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const brace = this.detailPick(CRATE_BRACES), boardTint = this.detailTint(0.06) as RGB;
    const stencil = this.detailPick(STENCILS), stencilPaint = this.detailPick(MARK_PAINTS), stencilFaces = this.detailInt(0, 2);
    const ropeHandles = this.detailChance(0.4), straw = this.detailChance(0.3);
    const strawTufts = Array.from({ length: 5 }, () => [this.detailInt(0, 3), this.detailRand(-0.4, 0.4), this.detailRand(-0.5, 0.5)]);
    // Behind gapped slats the body box is the dark inside of the crate.
    b.add(box(), wood, { position: [0, s / 2, 0], scale: [s, s, s], tint: times(boardTint, this.rand(0.9, 1.05) * (brace === 'slats' ? 0.45 : 1)) });
    const d = s / 2, t = 0.06;
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(box(), wood, { position: [x * d, s / 2, z * d], scale: [t, s + 0.02, t], tint: 0.8 });
    for (const y of [0.03, s - 0.03]) b.add(box(), wood, { position: [0, y, 0], scale: [s + 0.04, 0.06, s + 0.04], tint: 0.85 });

    // Side faces: local u across, v up from the face centre, z out of the face (yaw k * 90 degrees).
    const W = s - 0.06, H = s - 0.12, diagonal = Math.atan2(H, W), paints = paintMaterial();
    for (let k = 0; k < 4; k++) {
      const yaw = (k * Math.PI) / 2, at = localFrame(0, 0, yaw);
      const turn = (angle: number) => yawRotation(yaw).multiply(flat(new Quaternion(), 0, 0, angle));
      const board = (u: number, v: number, sx: number, sy: number, angle = 0) =>
        b.add(box(), wood, { position: at(u, s / 2 + v, d + 0.008), scale: [sx, sy, 0.016], quaternion: turn(angle), tint: 0.9 });
      if (brace === 'z') board(0, 0, Math.hypot(W, H), 0.07, (k % 2 ? 1 : -1) * diagonal);
      else if (brace === 'x') for (const sign of [-1, 1]) board(0, 0, Math.hypot(W, H), 0.07, sign * diagonal);
      else if (brace === 'frame') { board(0, 0, W, 0.07); board(0, 0, 0.07, H); }
      else if (brace === 'slats') for (let i = 0; i < 3; i++) board(0, (i - 1) * H / 3, s - 0.02, H / 3 * 0.78);

      // Stencil on the front (and the right side), in a spot the brace leaves free.
      if (k < stencilFaces) {
        const sign = brace === 'z' ? (k % 2 ? 1 : -1) : 1;
        const [u, v, size] = {
          z: [-0.2 * sign * s, 0.2 * s, 0.09 * s], x: [0, 0.25 * s, 0.075 * s], frame: [-0.23 * s, 0.21 * s, 0.09 * s],
          slats: [0, 0, 0.2 * s], plain: [0, 0, 0.2 * s],
        }[brace];
        const lift = brace === 'z' || brace === 'x' || brace === 'frame' ? 0.003 : brace === 'slats' ? 0.019 : 0.003;
        this.addStencil(b, paints, stencil, paint(stencilPaint, this.detailRand(0.85, 1)), (du, dv) => at(u + du, s / 2 + v + dv, d + lift), turn, size);
      }
    }
    // Lid battens across the top, nailed at both ends.
    for (const x of [-0.26, 0.26]) {
      b.add(slab(), wood, { position: [x * s, s, 0], scale: [0.07, 0.016, s - 0.02], tint: 0.88 });
      for (const z of [-0.42, 0.42]) b.add(stud(), paints, { position: [x * s, s + 0.019, z * s], scale: [0.012, 0.008, 0.012], tint: paint(0x2a2a2e) });
    }
    if (ropeHandles) for (const side of [-1, 1]) {
      // Rope loops on the left and right faces, knotted at both ends.
      const at = localFrame(0, 0, side * Math.PI / 2), q = yawRotation(side * Math.PI / 2).multiply(flat(new Quaternion(), 0, 0, Math.PI));
      b.add(curl(), paints, { position: at(0, s * 0.74, d + 0.022), scale: [0.11, 0.1, 0.09], quaternion: q, tint: paint(ROPE) });
      for (const u of [-0.11, 0.11]) b.add(spark(), paints, { position: at(u, s * 0.74, d + 0.022), scale: [0.022, 0.024, 0.022], tint: paint(ROPE, 0.9) });
    }
    if (straw) for (const [edge, along, lean] of strawTufts) {
      // Straw poking out under the lid edge: a tuft of three blades leaning outwards.
      const at = localFrame(0, 0, (edge * Math.PI) / 2);
      for (let i = 0; i < 3; i++) {
        const tilt = 0.5 + 0.25 * i;
        const q = yawRotation((edge * Math.PI) / 2).multiply(flat(new Quaternion(), tilt, 0, lean + (i - 1) * 0.35));
        b.add(stud(), paints, { position: at(along * s + (i - 1) * 0.015, s - 0.005, d + 0.02), scale: [0.012, 0.09, 0.006], quaternion: q, tint: paint(STRAW, 0.85 + 0.1 * i) });
      }
    }
    b.build(this);
    this.addShape('box', { size: [s, s, s] }, [0, s / 2, 0], null, 'crate');
  }

  /** Stencilled mark of radius `size` made of painted strips; `at(du, dv)` places a point on the face, `turn(angle)` orients a strip. */
  private addStencil(b: MergeBuilder, paints, kind: string, tint: RGB, at: (du: number, dv: number) => XYZ, turn: (angle: number) => Quaternion, size: number) {
    const strip = (du: number, dv: number, length: number, width: number, angle = 0) =>
      b.add(box(), paints, { position: at(du, dv), scale: [length, width, 0.004], quaternion: turn(angle), tint });
    if (kind === 'ring') b.add(annulus(), paints, { position: at(0, 0), scale: [size * 0.8, size * 0.8, 1], quaternion: turn(0), tint });
    else if (kind === 'cross') { strip(0, 0, size * 2, size * 0.3); strip(0, 0, size * 0.3, size * 2); }
    else if (kind === 'saltire') { strip(0, 0, size * 2.2, size * 0.3, Math.PI / 4); strip(0, 0, size * 2.2, size * 0.3, -Math.PI / 4); }
    else if (kind === 'bars') for (const du of [-0.55, 0, 0.55]) strip(du * size, 0, size * 0.26, size * 1.7);
    else if (kind === 'diamond') strip(0, 0, size * 1.25, size * 1.25, Math.PI / 4);
    else {
      // "This way up" arrow: a shaft and a chevron head.
      strip(0, -size * 0.25, size * 0.26, size * 1.4);
      for (const sign of [-1, 1]) strip(sign * size * 0.3, size * 0.42, size * 0.9, size * 0.26, -sign * Math.PI / 4);
    }
  }
}

const BANNER_COLOURS = [0xa02828, 0x2a4f9a, 0x2f7a3a, 0x7a3a8a, 0xc8a02a];

/** Hanging cloth sheet `w` x `l` (top edge at y = 0, hanging down -Y) with soft folds and a swallowtail notch, double-sided. */
function clothSheet(w: number, l: number, notch: number, folds: number, seed: number) {
  const g = new PlaneGeometry(w, l, 8, 12).translate(0, -l / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), t = -p.getY(i) / l, u = x / w;
    // The bottom edge is cut into a swallowtail; rows are squeezed so the notch stays clean.
    const bottom = l - notch * (1 - Math.abs(u) * 2);
    const y = -t * bottom;
    const z = 0.035 * w * Math.sin(u * Math.PI * 2 * folds + seed) * (0.3 + t) + 0.05 * w * t * t;
    p.setXYZ(i, x * (1 - 0.06 * t), y, z);
  }
  g.computeVertexNormals();
  return withBackFaces(g);
}

/** Cloth banner hanging from a crossbar on a pole, with gold trim, an emblem and a spear finial. `color` overrides the seeded cloth colour. */
export class Banner extends WorldModel {
  constructor({ height = 2.6, width = 0.9, length = 1.6, color = null, ...o }: any = {}) {
    super('Banner', o);
    const b = new MergeBuilder();
    const wood = this.surface('bark', null, true, NO_BIRCH);
    const colour = color ?? BANNER_COLOURS[Math.floor(this.random() * BANNER_COLOURS.length)];
    const cloth = this.surface('cloth', colour, true, [0, 3]);
    const gold = brass();
    const barY = height - 0.12;
    b.add(cyl(), wood, { position: [0, height / 2, 0], scale: [0.04, height, 0.04], uv: 'cyl' });
    b.add(cyl(), wood, { position: [0, barY, 0.05], scale: [0.025, width + 0.16, 0.025], quaternion: new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2)), uv: 'cyl' });
    for (const x of [-1, 1]) b.add(ball(), gold, { position: [x * (width / 2 + 0.09), barY, 0.05], scale: [0.035, 0.035, 0.035] });
    // Spear finial and collar.
    b.add(cyl(), gold, { position: [0, height + 0.01, 0], scale: [0.05, 0.04, 0.05] });
    b.add(shared('prop:spear', () => new ConeGeometry(1, 1, 4)), gold, { position: [0, height + 0.13, 0], scale: [0.045, 0.2, 0.02] });
    const notch = Math.min(length * 0.25, width * 0.4);
    const sheet = clothSheet(width, length, notch, 1.5, this.rand(0, 6));
    b.add(sheet, cloth, { position: [0, barY - 0.02, 0.07], uv: 'face' });
    sheet.dispose();
    // Gold trim along the top and a diamond emblem in the middle.
    b.add(box(), gold, { position: [0, barY - 0.06, 0.075], scale: [width * 0.98, 0.05, 0.015] });
    const em = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 4));
    const ey = barY - length * 0.4;
    b.add(box(), gold, { position: [0, ey, 0.095], scale: [width * 0.3, width * 0.3, 0.015], quaternion: em });
    b.add(box(), material(0xf0e6c8, true, true), { position: [0, ey, 0.105], scale: [width * 0.17, width * 0.17, 0.012], quaternion: em });
    // Weighted foot.
    b.add(cyl(), wood, { position: [0, 0.05, 0], scale: [0.2, 0.1, 0.2], tint: 0.8 });
    b.add(cyl(), iron(), { position: [0, 0.12, 0], scale: [0.06, 0.06, 0.06] });
    b.build(this);
    this.addShape('cylinder', { radius: 0.1, height }, [0, height / 2, 0], null, 'pole');
  }
}

/** Spoked cart wheel in the XY plane (axle along Z) at `at`. */
function addWheel(b: MergeBuilder, wood: any, dark: any, at: number[], r: number, spokes = 8) {
  b.add(rim(), wood, { position: at, scale: [r, r, r * 0.9] });
  b.add(rim(), iron(), { position: at, scale: [r * 1.03, r * 1.03, r * 0.5] });
  b.add(cyl(), dark, { position: at, scale: [r * 0.17, 0.12, r * 0.17], quaternion: new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0)) });
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    b.add(cyl(), wood, { position: [at[0] + Math.cos(a) * r * 0.5, at[1] + Math.sin(a) * r * 0.5, at[2]], scale: [r * 0.05, r * 0.9, r * 0.05], quaternion: new Quaternion().setFromEuler(new Euler(0, 0, a - Math.PI / 2)) });
  }
}

/** Grain sack: a squat, slightly pear-shaped lump with a cinched neck at the top. */
const sackBody = () => shared('prop:sack', () => {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, r = Math.sin(Math.PI * Math.min(1, t * 1.1)) * (1.05 - 0.45 * t * t) + (t > 0.9 ? 0.15 : 0);
    pts.push(new Vector2(Math.max(0.001, r), t * 1.6 - 0.75));
  }
  return new LatheGeometry(pts, 9);
});

/** Two-wheeled handcart with spoked wheels, plank sides and shafts. `loaded` adds tied sacks and a barrel. */
export class Cart extends WorldModel {
  constructor({ length = 1.8, width = 1, loaded = true, ...o }: any = {}) {
    super('Cart', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const dark = this.surface('bark', null, true, NO_BIRCH);
    const r = 0.45, floor = r;
    const across = new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0));
    const shaftRotation = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2 - 0.15));
    const addCylinder = (tag: string, position: number[], radius: number, height: number, quaternion: Quaternion | null = null) => {
      b.add(cyl(), dark, { position, scale: [radius, height, radius], quaternion, uv: tag === 'shaft' ? 'cyl' : null });
      this.addShape('cylinder', { radius, height }, position, quaternion, tag);
    };
    b.add(box(), wood, { position: [0, floor, 0], scale: [length, 0.08, width] });
    this.addShape('box', { size: [length, 0.08, width] }, [0, floor, 0], null, 'bed');
    for (const z of [-1, 1]) {
      for (const y of [0.13, 0.3]) b.add(box(), wood, { position: [0, floor + y, z * (width / 2 - 0.03)], scale: [length, 0.12, 0.05], tint: y > 0.2 ? 0.95 : 0.85 });
      for (const x of [-0.48, 0, 0.48]) b.add(box(), dark, { position: [x * length, floor + 0.2, z * (width / 2 + 0.005)], scale: [0.06, 0.4, 0.05] });
      this.addShape('box', { size: [length, 0.4, 0.085] }, [0, floor + 0.2, z * (width / 2 - 0.0125)], null, 'side');
    }
    for (const y of [0.13, 0.3]) b.add(box(), wood, { position: [-length / 2 + 0.03, floor + y, 0], scale: [0.05, 0.12, width], tint: 0.9 });
    this.addShape('box', { size: [0.05, 0.29, width] }, [-length / 2 + 0.03, floor + 0.215, 0], null, 'tailboard');
    addCylinder('axle', [0, r, 0], 0.04, width + 0.36, across);
    for (const z of [-1, 1]) {
      const wheel = [0, r, z * (width / 2 + 0.12)];
      addWheel(b, wood, dark, wheel, r);
      this.addShape('cylinder', { radius: r * 1.03 * 1.09, height: 0.12 }, wheel, across, 'wheel');
      addCylinder('shaft', [length / 2 + 0.4, floor - 0.12, z * (width / 2 - 0.1)], 0.03, length * 0.45 + 0.7, shaftRotation);
    }
    // Crossbar between the shaft tips and a prop stick so the cart rests level.
    const tipX = length / 2 + 0.4 + (length * 0.45 + 0.7) / 2 * Math.cos(0.15) - 0.05;
    const tipY = floor - 0.12 - (length * 0.45 + 0.7) / 2 * Math.sin(0.15);
    addCylinder('crossbar', [tipX, tipY, 0], 0.025, width - 0.2, across);
    addCylinder('support', [tipX - 0.05, tipY / 2, 0], 0.025, tipY);
    if (loaded) {
      const sack = this.surface('cloth', 0xc8b088, true, [0]);
      const rope = material(0x6a5432, true, true);
      for (let i = 0; i < 3; i++) {
        const s = this.rand(0.22, 0.3);
        const p = [-length * 0.25 + i * 0.4, floor + 0.04 + s * 0.7, this.rand(-0.15, 0.15)];
        const lean = new Quaternion().setFromEuler(new Euler(0.25 * (i - 1), i * 1.3, -0.3));
        const up = new Vector3(0, 1, 0).applyQuaternion(lean);
        b.add(sackBody(), sack, { position: p, scale: [s, s * 0.85, s * 0.9], quaternion: lean, tint: this.rand(0.85, 1.05), uv: 'sphere' });
        const at = (h: number) => [p[0] + up.x * s * h, p[1] + up.y * s * h, p[2] + up.z * s * h];
        this.addShape('cylinder', { radius: s, height: s * 1.75 }, at(0.2), lean, 'cargo');
        b.add(cyl(), rope, { position: at(0.8), scale: [s * 0.16, 0.05, s * 0.16], quaternion: lean });
        b.add(shared('prop:tuft', () => new ConeGeometry(1, 1, 6, 1, true).rotateX(Math.PI)), sack, { position: at(0.95), scale: [s * 0.3, s * 0.25, s * 0.3], quaternion: lean });
      }
      b.add(barrelBody(), wood, { position: [length * 0.32, floor + 0.04 + 0.25, -width * 0.18], scale: [0.2, 0.5, 0.2], uv: 'cyl', tint: 0.9 });
      this.addShape('cylinder', { radius: 0.2 * bulge(0.5) + 0.005, height: 0.5 }, [length * 0.32, floor + 0.29, -width * 0.18], null, 'cargo');
      for (const t of [0.15, 0.85]) b.add(tube(), iron(), { position: [length * 0.32, floor + 0.04 + t * 0.5, -width * 0.18], scale: [0.2 * bulge(t) + 0.005, 0.03, 0.2 * bulge(t) + 0.005] });
    }
    b.build(this);
  }
}

/** Anvil side profile (x along the face, y up), extruded along Z. */
const anvilBody = () => shared('prop:anvil', () => {
  const s = new Shape();
  s.moveTo(-0.22, 0); s.lineTo(0.22, 0); s.lineTo(0.2, 0.05);
  s.quadraticCurveTo(0.09, 0.08, 0.08, 0.2); s.lineTo(0.18, 0.24); s.lineTo(0.26, 0.26); s.lineTo(0.26, 0.34);
  s.lineTo(-0.24, 0.34); s.lineTo(-0.24, 0.27); s.lineTo(-0.1, 0.24);
  s.quadraticCurveTo(-0.08, 0.1, -0.2, 0.05); s.lineTo(-0.22, 0);
  return new ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 4 }).translate(0, 0, -0.1);
});

/** Blacksmith anvil with a horn, a hammer resting on the face and an optional banded wooden stump. */
export class Anvil extends WorldModel {
  constructor({ stump = true, ...o }: any = {}) {
    super('Anvil', o);
    const b = new MergeBuilder();
    const base = stump ? 0.5 : 0;
    const bark = this.surface('bark', null, true, NO_BIRCH);
    if (stump) {
      b.add(shared('prop:stump', () => new CylinderGeometry(1, 1.12, 1, 10)), bark, { position: [0, base / 2, 0], scale: [0.3, base, 0.3], uv: 'cyl' });
      b.add(cyl(), material(0xb08a5a, true, true), { position: [0, base - 0.005, 0], scale: [0.29, 0.012, 0.29] });
      b.add(tube(), iron(), { position: [0, base * 0.75, 0], scale: [0.305, 0.04, 0.305] });
    }
    const steel = material(0x55585f, true, true);
    b.add(anvilBody(), steel, { position: [0, base, 0] });
    b.add(box(), material(0x7a7e86, true, true), { position: [-0.01, base + 0.346, 0], scale: [0.5, 0.012, 0.2] });
    b.add(shared('prop:horn', () => new ConeGeometry(1, 1, 8).rotateZ(-Math.PI / 2)), steel, { position: [0.36, base + 0.3, 0], scale: [0.2, 0.06, 0.07] });
    // Hammer lying across the face.
    const wood = this.surface('planks');
    const hq = new Quaternion().setFromEuler(new Euler(0, 0.5, Math.PI / 2));
    b.add(cyl(), wood, { position: [-0.05, base + 0.37, 0.05], scale: [0.018, 0.34, 0.018], quaternion: hq });
    b.add(box(), iron(), { position: [-0.19, base + 0.38, -0.03], scale: [0.06, 0.06, 0.13], yaw: 0.5 });
    b.build(this);
    this.addShape('cylinder', { radius: 0.28, height: base || 0.01 }, [0, base / 2, 0], null, 'stump');
    this.addShape('box', { size: [0.8, 0.36, 0.25] }, [0.05, base + 0.18, 0], null, 'anvil');
  }
}

/** Wooden table with four legs. */
export class Table extends WorldModel {
  constructor({ width = 1.6, depth = 0.9, height = 0.8, round = false, ...o }: any = {}) {
    super('Table', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const t = 0.07;
    if (round) {
      b.add(cyl(), wood, { position: [0, height - t / 2, 0], scale: [width / 2, t, width / 2], uv: 'cyl' });
      b.add(cyl(), wood, { position: [0, (height - t) / 2, 0], scale: [0.1, height - t, 0.1], tint: 0.85, uv: 'cyl' });
      b.add(cyl(), wood, { position: [0, 0.03, 0], scale: [width * 0.25, 0.06, width * 0.25], tint: 0.85 });
    } else {
      b.add(box(), wood, { position: [0, height - t / 2, 0], scale: [width, t, depth] });
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        b.add(box(), wood, { position: [x * (width / 2 - 0.08), (height - t) / 2, z * (depth / 2 - 0.08)], scale: [0.08, height - t, 0.08], tint: 0.85 });
      }
    }
    b.build(this);
    if (round) {
      this.addShape('cylinder', { radius: width / 2, height: t }, [0, height - t / 2, 0], null, 'top');
      this.addShape('cylinder', { radius: 0.1, height: height - t }, [0, (height - t) / 2, 0], null, 'leg');
    } else {
      this.addShape('box', { size: [width, t, depth] }, [0, height - t / 2, 0], null, 'top');
      for (const x of [-1, 1]) for (const z of [-1, 1]) this.addShape('box', { size: [0.08, height - t, 0.08] }, [x * (width / 2 - 0.08), (height - t) / 2, z * (depth / 2 - 0.08)], null, 'leg');
    }
  }
}

/** Wooden chair facing +Z, with a backrest on the -Z side. `stool` drops the backrest. */
export class Chair extends WorldModel {
  constructor({ seatHeight = 0.48, edge: s = 0.45, stool = false, ...o }: any = {}) {
    super('Chair', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const backH = 0.5;
    b.add(box(), wood, { position: [0, seatHeight, 0], scale: [s, 0.05, s] });
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(box(), wood, { position: [x * (s / 2 - 0.03), seatHeight / 2, z * (s / 2 - 0.03)], scale: [0.05, seatHeight, 0.05], tint: 0.85 });
    if (!stool) {
      b.add(box(), wood, { position: [0, seatHeight + backH / 2, -s / 2 + 0.03], scale: [s, backH, 0.04], tint: 0.9 });
      b.add(box(), wood, { position: [0, seatHeight + backH - 0.1, -s / 2 + 0.03], scale: [s + 0.04, 0.1, 0.05] });
    }
    b.build(this);
    this.addShape('box', { size: [s, 0.05, s] }, [0, seatHeight, 0], null, 'seat');
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      this.addShape('box', { size: [0.05, seatHeight, 0.05] }, [x * (s / 2 - 0.03), seatHeight / 2, z * (s / 2 - 0.03)], null, 'leg');
    }
    if (!stool) this.addShape('box', { size: [s, backH, 0.05] }, [0, seatHeight + backH / 2, -s / 2 + 0.03], null, 'back');
  }
}

const BLANKETS = [0x8a3a3a, 0x3a5a8a, 0x4a7a4a, 0x8a7a3a];

/** Bed with frame, mattress, pillow and blanket; the headboard is at -Z. `color` sets the blanket. */
export class Bed extends WorldModel {
  constructor({ width = 1, length = 2, color = null, ...o }: any = {}) {
    super('Bed', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    const blanket = this.surface('cloth', color ?? BLANKETS[Math.floor(this.random() * BLANKETS.length)], true, [0, 3]);
    const linen = material(0xe8e2d0, true, true);
    const legH = 0.25, frameH = 0.1, matH = 0.18;
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(box(), wood, { position: [x * (width / 2 - 0.04), legH / 2, z * (length / 2 - 0.04)], scale: [0.08, legH, 0.08], tint: 0.85 });
    b.add(box(), wood, { position: [0, legH + frameH / 2, 0], scale: [width, frameH, length] });
    b.add(box(), wood, { position: [0, 0.45, -length / 2 + 0.03], scale: [width, 0.8, 0.06], tint: 0.9 });
    b.add(box(), wood, { position: [0, 0.3, length / 2 - 0.03], scale: [width, 0.5, 0.06], tint: 0.9 });
    const top = legH + frameH;
    b.add(shared('prop:mattress', () => new BoxGeometry(1, 1, 1, 2, 1, 3)), linen, { position: [0, top + matH / 2, 0], scale: [width - 0.1, matH, length - 0.1] });
    const pillow = shared('prop:pillow', () => new SphereGeometry(1, 10, 6));
    b.add(pillow, linen, { position: [0, top + matH + 0.06, -length / 2 + 0.3], scale: [width * 0.36, 0.08, 0.2], tint: this.rand(0.95, 1.05) });
    // Blanket: a draped sheet covering the foot two thirds, flaps hanging over the sides, top edge folded back.
    const bw = width - 0.04, bl = length * 0.62, z0 = length / 2 - 0.05 - bl, y0 = top + matH + 0.015;
    const g = new PlaneGeometry(1, 1, 10, 8);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5;
      // Lateral 0..1 maps across the top then down over the side edges.
      const w = (u - 0.5) * (bw + 0.36), half = bw / 2;
      const over = Math.max(0, Math.abs(w) - half);
      const x = Math.sign(w) * Math.min(Math.abs(w), half + 0.02);
      const y = y0 - over * 1.1 + 0.012 * Math.sin(v * 9 + u * 3);
      p.setXYZ(i, x, y, z0 + v * bl);
    }
    // The plane was wound to face +Z; after bending it into XZ flip the winding so it faces up.
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t); }
    g.computeVertexNormals();
    const sheet = withBackFaces(g);
    b.add(sheet, blanket, { uv: 'box' });
    sheet.dispose(); g.dispose();
    b.add(halfCyl(), blanket, { position: [0, y0, z0 + 0.04], scale: [bw + 0.02, 0.035, 0.07], tint: 1.15 });
    b.add(box(), linen, { position: [0, y0 + 0.004, z0 - 0.06], scale: [width - 0.12, 0.012, 0.14], tint: 0.98 });
    b.build(this);
    this.addShape('box', { size: [width, frameH + matH, length] }, [0, legH + (frameH + matH) / 2, 0], null, 'mattress');
    this.addShape('box', { size: [width, 0.8, 0.06] }, [0, 0.45, -length / 2 + 0.03], null, 'headboard');
    this.addShape('box', { size: [width, 0.5, 0.06] }, [0, 0.3, length / 2 - 0.03], null, 'footboard');
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      this.addShape('box', { size: [0.08, legH, 0.08] }, [x * (width / 2 - 0.04), legH / 2, z * (length / 2 - 0.04)], null, 'leg');
    }
  }
}
