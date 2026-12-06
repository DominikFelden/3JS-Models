import { CylinderGeometry, IcosahedronGeometry, LatheGeometry, Mesh, MeshBasicMaterial, Quaternion, Vector2, Vector3, Color } from 'three';
import { WorldModel, MergeBuilder, shared, mulberry32 } from '../WorldModel.ts';
import { treeStyle, lsystem, runTurtle } from './branching.ts';
import { pooledMaterial, textureMean } from '../textures/pool.ts';
import { leafCardMaterial, leafCardGeometry, CARD_GRID } from './leafCards.ts';
import { StylizedTrunk } from './stylizedTrunk.ts';

/** Highest StylizedTree complexity. */
export const MAX_STYLIZED_COMPLEXITY = 10;

/**
 * Share of the cards needed to hide the core that the single crown gets per complexity 0..4
 * (lower complexities keep the first cards of higher ones, same seed). Cards keep their size
 * (`CARD_SIZE`): fewer cards leave gaps that show the dark core, never bigger leaves. From 5 on
 * every branch clump gets all the cards it needs.
 */
export const STYLIZED_COVER = [0, 0.5, 0.65, 0.8, 0.9];
/** Share of the needed cards of `lowPoly` trees. */
const LOW_POLY_COVER = 0.6;

/** Mean leaf-card size (world units, times `leafSize`): the same at every complexity and LOD. */
export const CARD_SIZE = 0.9;

/** Core blobs fill this share of their clump's radius; the leaf cards sit around them. */
const CORE = 0.55;
/** Mean radius (share of the clump's) of the card shell, as seen from outside. */
const SHELL = 0.85;
/**
 * Cards per (shell radius / card size)^2 of a clump: enough clumped cards (about 40% of a card is
 * leaves) to cover the core from every side, so no blob shows through.
 */
const COVER = 40;
/** Share of seeds whose trunk continues through the crown (`leader`). */
export const LEADER_SHARE = 0.5;
/** A continuing trunk gets this much thinner (top / bottom radius) between two branch tiers. */
const TRUNK_TAPER = 0.8;
/** Leader trees have a taller crown (radius y factor): their branch tiers need the room. */
const LEADER_CROWN = 1.3;
/**
 * Light-seeking crown: every tree reaches a little towards one side, as if it grew at the edge of a
 * clearing. Strength (share of the crown radius) is drawn per seed from this range.
 */
const LEAN_STRENGTH = [0.2, 0.45];
/** Every clump drifts this much (times strength) towards the light, so the crown sits off the trunk. */
const LEAN_DRIFT = 0.25;
/** Clumps on the shaded side are pulled in this much less than the sunny side is pushed out. */
const LEAN_SHADE = 0.6;
/** Clumps on the sunny side also rise a little (share of the vertical crown radius, times strength). */
const LEAN_LIFT = 0.35;
/** The single crown (complexity 0..4) moves as one, by about the mean drift of the branched clumps. */
const SINGLE_CROWN_LEAN = 0.45;

const Y = new Vector3(0, 1, 0);
const vdc = (i) => { let v = 0, f = 0.5; for (; i > 0; i >>= 1, f /= 2) if (i & 1) v += f; return v; };
const ellipsoidNormal = (p, c, r, out) => out.set((p.x - c.x) / r.x ** 2, (p.y - c.y) / r.y ** 2, (p.z - c.z) / r.z ** 2).normalize();

type Limb = { a: number; h: number; tip: Vector3; start: Vector3; rad: number; s: number; G: number; side?: boolean };

/** Share the cross-section lost to the leader's taper among its side branches. */
const sideBranchRadius = (parentRadius: number, branchCount: number) => parentRadius * Math.sqrt((1 - TRUNK_TAPER ** 2) / branchCount);

/** The limb itself forms a short shoulder, rather than sitting on a separate bark bulb. */
function sideLimbGeometry() {
  return shared('stylized:sideLimb', () => {
    const g = new LatheGeometry([new Vector2(1, 0), new Vector2(0.81, 0.2), new Vector2(0.6, 1)], 5);
    const { uv, position } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setY(i, position.getY(i)); // grain follows length, not ring number
    return g;
  });
}

/**
 * Stylized tree for big forests and mobile: the illusion of leaves instead of
 * leaves. Every leaf clump is a small, dark foliage blob (no see-through
 * overdraw) deep inside a shell of camera-facing leaf cards (hand-inked clumps
 * cut out by alpha test). The shell has enough cards to hide the blob from every
 * side, also from below and above, so flying or walking players only ever see
 * leaves. Blobs and cards share the normals of the crown's ellipsoid, so the
 * crown is lit as one soft volume; the cards have no specular sheen (it would
 * wash them out from below).
 *
 * Leaves keep their size: every card is `CARD_SIZE` x `leafSize` (±15%) at
 * every complexity and in `lowPoly`; complexity only changes how many there
 * are. Each tree has one leaf shape (oval, slender, round or pointed, from its
 * seed); each card shows one of four arrangements of it (rosette, spray along
 * a twig, hanging fan, loose cluster), stretched and mirrored at random.
 *
 * complexity 0..10 (default 2):
 *   0..4  one crown on three limbs, with the `STYLIZED_COVER` share of the
 *         cards it needs to hide its core (0 = full-size blobs only, for far
 *         away). Same crown for every complexity of a seed.
 *   5     first-level branching: the trunk splits (bark knot at the fork) into
 *         3-4 limbs, each ending in its own leaf clump.
 *   6..10 each limb forks into twigs by an L-system (Lindenmayer system):
 *         6 = two twigs per limb, every further level splits each twig tip
 *         into one or two finer twigs (stochastic rule), so 10 has 5 twig
 *         generations. Every twig ends in its own leaf clump (dozens at 10):
 *         leaves grow from the twigs, wherever they reach. The twigs are
 *         scaled so the outermost clumps reach as far as at 5: more
 *         generations never shrink the crown.
 *   From 5 on every clump gets as many cards as it needs to hide its core.
 *   All complexities of a seed share the same crown envelope (`crown`), so
 *   detail levels blend into each other.
 *
 * A gently bent trunk opens into 3-5 tapered roots. The painted bark follows
 * one surface through the flare; stouter shafts have more exposed roots.
 * Leader trees (`leader`, half of the seeds, `LEADER_SHARE`): the trunk does
 * not end at the first branches but continues through a taller crown. From 5
 * on, 2-3 tiers of slim side branches leave it at staggered heights (2-3
 * per tier); after every tier the trunk is a little thinner (seamless taper)
 * and the branches higher up are shorter and carry smaller clumps, until the
 * trunk finally splits into 2-3 limbs and ends in a top clump. Every branch and
 * twig ends in leaves.
 *
 * The crown reaches towards the light on the side the upper trunk leans to
 * (`canopyLean`, strength from the seed): sunny-side clumps grow further out
 * and a little higher, shaded ones stay closer to the trunk. Each clump moves
 * together with its own core blob, card shell and branch tip, so cores stay
 * hidden; the single crown (0..4) moves as a whole. Shapes, counts and
 * textures of a seed stay the same.
 *
 * Split tree, seed 9: ~820 triangles at 2, ~870 at 5, ~1300 at 6, ~3300 at 8,
 * ~6500 at 10; leader trees have more branches and clumps from 5 on.
 * At most 3 visible draw calls (bark, blobs, cards).
 *
 * lowPoly: true gives a cheap version of the same tree for mid distances:
 * 20-sided blobs, capless branches and 60% of the cards (same size, the dark
 * core shows in the gaps); ~2x fewer triangles.
 *
 * The seed picks the bark and foliage textures (`textures: {bark, foliage}`
 * pins them), the shape and the size: trunk height and thickness vary a lot
 * between seeds (taller trees get thicker trunks); `stature` (0 = short and
 * stout .. 1 = tall, -0.25..1.25) sets it instead of the seed; `leader` (true / false) pins
 * whether the trunk continues through the crown. Options as the other trees:
 * trunkHeight, trunkThickness, leafSize (card size factor), trunkColor, leafColor.
 *
 * Colliders: 'trunk' cylinders along the bend and convex hulls for the roots,
 * 'branch' cylinders along the limbs, and a 'foliage' hull per blob.
 * `crown` holds the overall crown ellipsoid { center, radii }.
 */
export class StylizedTree extends WorldModel {
  declare complexity: any;
  declare lowPoly: any;
  declare crown: any;
  declare cardCount: any;
  declare random: any;
  declare _subCrowns: any;
  declare _clumps: any;
  declare leader: boolean;
  declare _branches: any;
  declare _tiers: any;
  declare canopyLean: { direction: Vector3; strength: number };
  constructor(options: any = {}) {
    super('StylizedTree', options);
    this.complexity = WorldModel.clampInt(options.complexity, 0, MAX_STYLIZED_COMPLEXITY, 2);
    this.lowPoly = !!options.lowPoly;
    const rnd = this.random;
    const st = treeStyle(options);
    const bark = pooledMaterial('bark', this.variant('bark'), { color: st.trunkColor ?? null, flatShading: false, roughness: 0.95 });
    const foliage = this.variant('foliage');
    const core = pooledMaterial('foliage', foliage, { color: st.leafColor ?? null, flatShading: false, vertexColors: true, roughness: 1 });
    const leafColor = st.leafColor !== undefined ? new Color(st.leafColor) : textureMean('foliage', foliage);

    // Size: tall trees get thicker trunks and slightly bigger crowns.
    const seedTall = this.rand(0.7, 1.5); // always drawn, so `stature` changes nothing else
    const stature = Number(options.stature);
    const tall = Number.isFinite(stature) ? 0.7 + 0.8 * Math.min(1.25, Math.max(-0.25, stature)) : seedTall;
    const th = tall * (st.trunkHeight ?? 1);
    const tw = this.rand(0.75, 1.3) * (0.7 + 0.3 * tall) * (st.trunkThickness ?? 1);
    const cs = this.rand(0.8, 1.25) * (0.85 + 0.15 * tall);
    const ls = st.leafSize ?? 1;
    const cardSize = CARD_SIZE * ls;
    // Leaf shape (atlas row) of this tree, from its own stream so the shapes drawn by `rnd` stay put.
    const leafShape = Math.floor(mulberry32(this.seed ^ 0x1eaf5)() * CARD_GRID);
    // Leader (continuing trunk), from its own stream so the other seeds keep their shapes.
    this.leader = typeof options.leader === 'boolean' ? options.leader : mulberry32(this.seed ^ 0x1eade7)() < LEADER_SHARE;
    const H = 2.1 * th;
    const radii = new Vector3(1.9 * cs, 1.55 * cs * this.rand(0.85, 1.2), 1.9 * cs * this.rand(0.85, 1.1));
    if (this.leader) radii.y *= LEADER_CROWN;
    const C = new Vector3(0, H + radii.y * 0.6, 0);
    this.crown = { center: C.clone(), radii: radii.clone() };
    const branched = this.complexity >= 5;

    const b = new MergeBuilder();
    // Branched trees split at the trunk top (`forkY`): every limb grows out of it.
    const forkY = H * 0.9;
    const trunkTop = branched ? forkY : H + radii.y * 0.5;
    const trunk = new StylizedTrunk(this, forkY, trunkTop, tw);
    // Light-seeking lean, from its own stream so every other draw (shapes, textures, details) stays put.
    // The crown reaches the way the trunk already sits at the fork, so trunk and crown tell the same story.
    const towardLight = trunk.leanDirection;
    const leanStrength = LEAN_STRENGTH[0] + (LEAN_STRENGTH[1] - LEAN_STRENGTH[0]) * mulberry32(this.seed ^ 0x119b7)();
    this.canopyLean = { direction: towardLight.clone(), strength: leanStrength };
    const crownRadius = (radii.x + radii.z) / 2;
    /**
     * Where a leaf clump at `p` grows on the leaning crown: all drift a little towards the light,
     * the sunny side (`side` > 0, in crown radii) reaches further out and up, the shaded side is
     * pulled gently in. Only skeleton points are moved (limb tips, clump centres); each clump's
     * core and cards are built round its moved centre, so the cards keep hiding the core.
     */
    const reachForLight = (p: Vector3) => {
      const side = ((p.x - C.x) * towardLight.x + (p.z - C.z) * towardLight.z) / crownRadius;
      const sunny = Math.max(0, side), shaded = Math.max(0, -side);
      return p.clone()
        .addScaledVector(towardLight, leanStrength * crownRadius * (LEAN_DRIFT + sunny - LEAN_SHADE * shaded))
        .addScaledVector(Y, leanStrength * radii.y * LEAN_LIFT * sunny);
    };
    // A non-rigid stretch of the single crown would pull its card shell off its blobs: move it whole.
    const singleCrownShift = towardLight.clone().multiplyScalar(leanStrength * crownRadius * SINGLE_CROWN_LEAN);
    // Leaf normals are lit round the leaning crown's middle, not the trunk axis.
    this.crown.center.add(singleCrownShift);
    const a0 = rnd() * Math.PI * 2;
    const G = this.complexity - 5; // twig generations per limb
    const limbs: Limb[] = [];
    let splitY = forkY, splitR = trunk.radiusAt(forkY);
    if (branched && this.leader) {
      ({ splitY, splitR } = this._leaderLimbs(limbs, { forkY, C, radii, a0, G, trunk }));
    }
    trunk.build(this, b, bark, this.lowPoly);
    // lowPoly limbs drop the end caps: bases sit inside the parent, tips end in a knot or a clump.
    const limb = shared(this.lowPoly ? 'stylized:limbOpen' : 'stylized:limb', () => { const g = new CylinderGeometry(0.6, 1, 1, 5, 1, this.lowPoly); g.translate(0, 0.5, 0); return g; });
    this._branches = [];
    const branch = (from, to, r, tag = 'branch', side = false) => {
      const d = to.clone().sub(from);
      if (d.lengthSq() < 1e-8) return;
      this._branches.push({ from: from.clone(), to: to.clone(), r });
      const height = d.length();
      const rotation = new Quaternion().setFromUnitVectors(Y, d.clone().normalize());
      b.add(side ? sideLimbGeometry() : limb, bark, { position: from.toArray(), quaternion: rotation, scale: [r, height, r] });
      this.addShape('cylinder', { radius: r, height }, from.clone().lerp(to, 0.5).toArray(), rotation, tag);
    };
    const blob1 = shared('stylized:blob', () => new IcosahedronGeometry(1, 1));
    const blob0 = shared('stylized:blob0', () => new IcosahedronGeometry(1, 0));
    const blob = this.lowPoly ? blob0 : blob1;
    const foliageHull = blob0.userData.hull ??= (() => {
      const vertices = blob0.attributes.position;
      const unique = new Map<string, Vector3>();
      for (let i = 0; i < vertices.count; i++) {
        const point = new Vector3().fromBufferAttribute(vertices, i);
        unique.set(point.toArray().join(','), point);
      }
      return [...unique.values()];
    })();
    // Rounded bark knot that hides the flat cut of a branch where it splits.
    const knot = (at, r, smooth = false) => b.add(smooth && !this.lowPoly ? blob1 : blob0, bark, { position: at.toArray(), scale: [r, r * 0.9, r] });
    const addBlob = (center, r, tint, yaw = 0) => {
      b.add(blob, core, { position: center.toArray(), scale: r.toArray(), yaw, tint });
      // A compact hull for each opaque core; individual leaf cards are visual only.
      const points = foliageHull.map((point: Vector3) => point.clone().multiply(r).applyAxisAngle(Y, yaw).add(center).toArray());
      this.addShape('convex', { points }, [0, 0, 0], null, 'foliage');
    };
    // Leaf clumps: { center, radii, n (cards) or size (card size) }. Each has a small dark core blob
    // deep inside a shell of leaf cards, so from every side (also from below and above) only leaves show.
    // A clump needs `needed` cards of `cardSize` to hide its core; with fewer (`cover` < 1) its core
    // grows a little, so the gaps between the leaves show dark foliage deep inside.
    const crowns = [];
    const needed = (r) => COVER * (SHELL * (r.x + r.y + r.z) / 3 / cardSize) ** 2;
    const coreScale = (cover) => (cover > 0 ? CORE + (1 - CORE) * 0.4 * (1 - Math.min(1, cover)) : 1);
    const clump = (center, r, hy, yaw) => {
      const need = needed(r);
      const n = Math.max(8, Math.ceil(need * (this.lowPoly ? LOW_POLY_COVER : 1)));
      addBlob(center, r.clone().multiplyScalar(coreScale(n / need)), this._tint(0.3 + 0.3 * hy, 0.6), yaw);
      crowns.push({ center, radii: r, n });
    };
    if (!branched) {
      const crownCenter = C.clone().add(singleCrownShift);
      for (let i = 0; i < 3; i++) {
        const a = a0 + (i / 3) * Math.PI * 2 + (rnd() - 0.5) * 0.6;
        const dir = new Vector3(Math.cos(a) * 0.8, 1, Math.sin(a) * 0.8).normalize();
        const y = H * this.rand(0.8, 0.95);
        const radius = this.leader ? sideBranchRadius(trunk.radiusAt(y), 3) : 0.09 * tw;
        branch(trunk.centerAt(y), new Vector3(0, y, 0).addScaledVector(dir, radii.y * 0.95).add(singleCrownShift), radius);
      }
      const n = Math.ceil(needed(radii) * STYLIZED_COVER[Math.min(this.complexity, 4)] * (this.lowPoly ? LOW_POLY_COVER : 1));
      const deep = coreScale(STYLIZED_COVER[Math.min(this.complexity, 4)]), dark = n > 0 ? 0.2 : 0;
      // Core: one big blob and a ring of smaller ones, darker inside the crown.
      addBlob(crownCenter, radii.clone().multiplyScalar(0.72 * deep), this._tint(0.45, 0.8 - dark));
      const blobs = 5 + (rnd() < 0.5 ? 1 : 0);
      for (let i = 0; i < blobs; i++) {
        const a = a0 + (i / blobs) * Math.PI * 2 + (rnd() - 0.5) * 0.7;
        const h = this.rand(-0.35, 0.55);
        const d = new Vector3(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
        const s = this.rand(0.42, 0.55);
        addBlob(crownCenter.clone().add(d.clone().multiply(radii).multiplyScalar(0.45 * deep)), radii.clone().multiplyScalar(s * deep), this._tint(0.5 + 0.5 * h, 0.85 - dark), a);
      }
      crowns.push({ center: crownCenter, radii, n });
      this._subCrowns = null;
    } else {
      // Limbs are drawn first, so complexity 6 forks the same limbs as complexity 5. A limb is
      // { a, h, tip, start, rad (base radius), s (clump size, 1 = a limb of the split trunk), G }.
      const twigs = this.complexity >= 6;
      if (!this.leader) {
        const n1 = rnd() < 0.5 ? 3 : 4;
        for (let i = 0; i < n1; i++) {
          const a = a0 + (i / n1) * Math.PI * 2 + (rnd() - 0.5) * 0.6;
          const h = this.rand(-0.2, 0.45);
          const ring = Math.sqrt(1 - h * h);
          const tip = C.clone().add(new Vector3(Math.cos(a) * ring, h, Math.sin(a) * ring).multiply(radii).multiplyScalar(this.rand(0.55, 0.68)));
          // Limbs sprout from the rim of the trunk top, slightly staggered in height.
          const drop = (0.95 - this.rand(0.72, 0.95)) * 0.5 * tw;
          const start = trunk.attachment(forkY - Math.min(drop, 0.22 * forkY), a, 0.05 * tw);
          limbs.push({ a, h, tip, start, rad: 0.13 * tw, s: 1, G });
        }
      }
      // Limbs keep their base on the trunk; only their leafy ends reach for the light.
      for (const L of limbs) L.tip = reachForLight(L.tip);
      knot(trunk.centerAt(splitY), splitR * (0.18 / 0.16), true);
      for (const L of limbs) {
        const k = L.rad / (0.13 * tw); // thickness of the limb's twigs and knots, 1 = split-trunk limb
        if (!twigs) {
          branch(L.start, L.tip, L.rad, 'branch', L.side);
          const r = new Vector3(radii.x * 0.5 * L.s, radii.y * 0.52 * L.s, radii.z * 0.5 * L.s).multiplyScalar(this.rand(0.9, 1.1));
          this.skip(1); // was the size of a second blob
          clump(L.tip, r, L.h, L.a);
        } else {
          const fork = L.start.clone().lerp(L.tip, this.rand(0.5, 0.65));
          branch(L.start, fork, L.rad, 'branch', L.side);
          knot(fork, 0.085 * tw * k);
          this._growTwigs(fork, L, L.G, radii, C, tw * k, branch, clump);
        }
      }
      this._subCrowns = crowns.slice();
      if (!this.leader) {
        // Inner foliage on a leader from the fork, so the crown is neither hollow between the branch
        // clumps nor lower on top than the single crown.
        const top = reachForLight(C.clone().add(new Vector3(0, 0.25 * radii.y, 0)));
        branch(trunk.centerAt(forkY - 0.05 * tw), top, 0.1 * tw);
        clump(top, radii.clone().multiplyScalar(0.65), 0.25, a0);
      } else {
        // The trunk itself ends in the top clump: no bare leader sticks out of the crown.
        const top = reachForLight(C.clone().add(new Vector3(0, 0.45 * radii.y, 0)));
        branch(trunk.centerAt(splitY - 0.05 * tw), top, splitR * 0.95, 'trunk');
        clump(top, radii.clone().multiplyScalar(0.5), 0.45, a0);
      }
    }
    b.build(this);
    this.children.forEach((m: any) => {
      if (m.material === core) {
        this._crownNormals(m.geometry, 0.7);
        m.castShadow = false;
      }
    });

    // Project the whole leaf envelope, not the small hidden cores. Twenty triangles
    // per clump give a light-direction-correct silhouette without drawing leaf cards.
    const shadowBuilder = new MergeBuilder();
    const shadowMaterial = shared('plant:shadow', () => new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    for (const crown of crowns) {
      shadowBuilder.add(blob0, shadowMaterial, { position: crown.center.toArray(), scale: crown.radii.clone().multiplyScalar(0.95).toArray() });
    }
    const beforeShadow = this.children.length;
    shadowBuilder.build(this);
    const shadowMesh = this.children[beforeShadow] as Mesh;
    shadowMesh.receiveShadow = false;
    shadowMesh.userData.shadowOnly = true;
    let shadowCount = Infinity;
    shadowMesh.onBeforeRender = () => {
      shadowCount = shadowMesh.geometry.drawRange.count;
      shadowMesh.geometry.setDrawRange(0, 0);
    };
    shadowMesh.onAfterRender = () => { shadowMesh.geometry.setDrawRange(0, shadowCount); };

    // Leaf cards fill a shell all round each clump (outer 40% of its radius): a golden-angle spiral
    // with van der Corput heights spreads any count evenly. All cards share one size (`CARD_SIZE`
    // times `leafSize`, ±15%), whatever the complexity: the single crown gets its `STYLIZED_COVER`
    // share of the cards it needs to cover its core from every side (`COVER`), branch clumps all. Every
    // clump has its own PRNG, so its first cards never move when more are added (complexity,
    // lowPoly). Each card picks one of the arrangements of the tree's leaf shape, stretched and
    // mirrored at random, so no two neighbours look alike.
    this._clumps = crowns;
    const cards = [];
    const seeds = crowns.map(() => (rnd() * 0x100000000) >>> 0);
    crowns.forEach((cr, k) => {
      const r = mulberry32(seeds[k]);
      const rand = (lo, hi) => lo + r() * (hi - lo);
      for (let i = 0; i < cr.n; i++) {
        const h = -0.97 + 1.94 * vdc(i + 1);
        const ring = Math.sqrt(1 - h * h);
        const a = a0 + i * 2.39996 + (r() - 0.5) * 0.5;
        const depth = rand(0.6, 1);
        const center = cr.center.clone().add(new Vector3(Math.cos(a) * ring, h, Math.sin(a) * ring).multiply(cr.radii).multiplyScalar(depth));
        const hy = (center.y - C.y) / radii.y;
        const tint = this._tint(0.5 + 0.5 * hy, 0.8 + 0.2 * (depth - 0.6) / 0.4, rand);
        cards.push({
          center, size: rand(0.85, 1.15) * cardSize, angle: r() * Math.PI * 2,
          clump: leafShape * CARD_GRID + Math.floor(r() * CARD_GRID), aspect: rand(0.8, 1.25), flip: r() < 0.5,
          normal: this._crownNormal(center, null, 0), tint,
        });
      }
    });
    this.cardCount = cards.length;
    if (cards.length) {
      const geo = leafCardGeometry(cards);
      this._ownedGeometries.push(geo);
      const mesh = new Mesh(geo, leafCardMaterial(leafColor));
      // The low-poly envelope above casts the crown shadow; cards stay out of shadow passes.
      mesh.castShadow = mesh.receiveShadow = false;
      this.add(mesh);
    }
  }

  /**
   * Skeleton of a leader tree, whose trunk continues through the crown: from the first fork
   * (`forkY`) the trunk climbs through 2-3 tiers of side branches to its final split. Every trunk
   * segment is `TRUNK_TAPER` as thick on top as at its base. Side branches share the cross-sectional
   * area lost by that taper, so a three-branch tier has thinner limbs than a two-branch tier. Pushes the side
   * branches and the limbs of the final split to `limbs` (fewer twig generations on the side
   * branches); returns the split height and the trunk radius there.
   */
  _leaderLimbs(limbs: Limb[], { forkY, C, radii, a0, G, trunk }: {
    forkY: number; C: Vector3; radii: Vector3; a0: number; G: number; trunk: StylizedTrunk;
  }) {
    const tiers = this.random() < 0.5 ? 2 : 3;
    const yTop = C.y + radii.y * this.rand(-0.05, 0.1);
    const ys = [forkY];
    for (let i = 1; i < tiers; i++) ys.push(forkY + ((yTop - forkY) * (i + this.rand(-0.12, 0.12))) / tiers);
    ys.push(yTop);
    this._tiers = [];
    let r = trunk.radiusAt(forkY);
    for (let i = 0; i < tiers; i++) {
      const y = ys[i], t = i / (tiers - 1); // 0 = lowest tier .. 1 = highest
      trunk.extend(ys[i + 1], r * TRUNK_TAPER);
      const k = this.random() < 0.35 ? 3 : 2;
      const stagger = Math.min(1.4 * r, 0.32 * (ys[i + 1] - y), i ? 0.32 * (y - ys[i - 1]) : Infinity);
      let len = 0;
      for (let j = 0; j < k; j++) {
        const a = a0 + i * 2.39996 + (j / k) * Math.PI * 2 + (this.random() - 0.5) * 0.7;
        const out = (0.66 - 0.24 * t) * this.rand(0.9, 1.08); // reach (crown radii): shorter towards the top
        const rise = out * ((radii.x + radii.z) / 2) * this.rand(0.45, 0.75);
        const joinY = y + stagger * (j / (k - 1) - 0.5 + this.detailRand(-0.07, 0.07));
        const localRadius = trunk.radiusAt(joinY);
        const start = trunk.attachment(joinY, a, 0.55 * localRadius);
        const tip = new Vector3(Math.cos(a) * out * radii.x, y + rise, Math.sin(a) * out * radii.z);
        limbs.push({ a, h: (tip.y - C.y) / radii.y, tip, start, rad: sideBranchRadius(localRadius, k), side: true,
          s: (0.72 - 0.2 * t) * this.rand(0.92, 1.08), G: Math.max(1, G - 1) });
        len += tip.distanceTo(start) / k;
      }
      this._tiers.push({ y, r, len });
      r *= TRUNK_TAPER;
    }
    // Final split: a few limbs into the upper crown.
    const n1 = this.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < n1; i++) {
      const a = a0 + tiers * 2.39996 + (i / n1) * Math.PI * 2 + (this.random() - 0.5) * 0.6;
      const h = this.rand(0.3, 0.65);
      const ring = Math.sqrt(1 - h * h);
      const tip = C.clone().add(new Vector3(Math.cos(a) * ring, h, Math.sin(a) * ring).multiply(radii).multiplyScalar(this.rand(0.5, 0.62)));
      const start = trunk.attachment(yTop - this.rand(0, 0.5) * r, a, 0.3 * r);
      limbs.push({ a, h, tip, start, rad: r * 0.8, s: 0.8, G });
    }
    return { splitY: yTop, splitR: r };
  }

  /**
   * Grows the twigs of one limb with an L-system and calls `crown(center, radii, hy, yaw)`
   * at every outermost twig tip. Rules (G = twig generations):
   *   A(g) -> F(g) E            if g == G
   *   A(g) -> F(g) C C?         otherwise: two children (one is kept with probability 0.45 from g = 2)
   *   C(g) -> [ T B A(g+1) ]    splits off at the parent's tip, bends sideways and up
   * Generation 1 is always the two twigs reaching to the limb's crown, one on each side.
   * Afterwards all twigs are scaled so the outermost clump reaches as far out of the crown as the
   * limb's single clump at complexity 5: more generations never shrink the crown.
   */
  _growTwigs(fork, L, G, radii, C, tw, branch, crown) {
    const side = new Vector3(-Math.sin(L.a), 0, Math.cos(L.a));
    const rnd = () => this.random();
    const shrink = 0.86 ** (G - 1);
    const rules = {
      A: ({ len, rad, g }) => {
        const out: any[] = [{ c: 'F', len, rad }];
        if (g >= G) return [...out, { c: 'E', g }];
        const n = g < 2 || rnd() > 0.45 ? 2 : 1;
        for (let i = 0; i < n; i++) out.push({ c: 'C', len, rad, g: g + 1, s: i === 0 ? 1 : -1, n });
        return out;
      },
      C: ({ len, rad, g, s, n }) => {
        const t = 0.94 + 0.06 * rnd(); // split at the parent's tip, no stub left beyond the fork
        const sd = n === 1 ? (rnd() < 0.5 ? -1 : 1) : s;
        const lat = 0.55 + 0.3 * rnd(), jit = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.3);
        return [
          { c: '[' }, { c: 'T', t },
          { c: 'B', fn: (d) => d.clone().addScaledVector(side, sd * lat).add(jit).add(new Vector3(0, 0.3 / g, 0)) },
          { c: 'A', len: len * (0.6 + 0.14 * rnd()), rad: rad * 0.72, g },
          { c: ']' },
        ];
      },
    };
    const axiom: any[] = [];
    // Each generation is ~0.67 as long as its parent: scale the first twigs so the whole series
    // (not just the first twig) reaches the limb's crown, however many generations follow.
    const reach = (1 - 0.67 ** G) / (1 - 0.67);
    for (const s of [-1, 1]) {
      const tip = L.tip.clone()
        .addScaledVector(side, s * radii.x * L.s * this.rand(0.3, 0.42))
        .add(new Vector3(0, radii.y * L.s * this.rand(-0.15, 0.2), 0));
      const d = tip.clone().sub(fork);
      axiom.push({ c: '[' }, { c: 'B', fn: () => d.clone() }, { c: 'A', len: d.length() / reach, rad: 0.075 * tw, g: 1 }, { c: ']' });
    }
    // Leaves grow where the twigs end: every outermost twig tip carries its own clump.
    const symbols = lsystem(axiom, rules, 4 * G);
    const dir = L.tip.clone().sub(L.start);
    const ends = [];
    runTurtle(symbols, fork, dir, () => {}, (sym, p) => { if (sym.c === 'E') ends.push(p.sub(fork)); });
    // Reach (in crown radii) of the clumps if all twigs are `k` times as long; complexity 5 reaches
    // `goal`: its clump (half the crown radii) round the limb tip.
    const e = new Vector3();
    const outer = (k) => Math.max(...ends.map((o) => e.copy(o).multiplyScalar(k).add(fork).sub(C).divide(radii).length())) + 0.34 * shrink * L.s;
    const goal = e.copy(L.tip).sub(C).divide(radii).length() + 0.5 * L.s;
    let lo = 0.7, hi = 1.8;
    for (let i = 0; i < 16; i++) { const k = (lo + hi) / 2; if (outer(k) < goal) lo = k; else hi = k; }
    const k = (lo + hi) / 2;
    runTurtle(symbols.map((sym) => (sym.c === 'F' ? { ...sym, len: sym.len * k } : sym)), fork, dir, (b) => branch(b.pos, b.end, b.rad));
    for (const o of ends) {
      const p = o.multiplyScalar(k).add(fork);
      const r = new Vector3(radii.x * 0.33 * L.s, radii.y * 0.36 * L.s, radii.z * 0.33 * L.s).multiplyScalar(shrink * this.rand(0.85, 1.15));
      crown(p, r, (p.y - C.y) / radii.y, L.a + p.x);
    }
  }

  /** Brightness tint: lit on top (`height01` = 1), darker below; `k` darkens the core. */
  _tint(height01, k, rand = (lo, hi) => this.rand(lo, hi)) {
    const v = k * (0.85 + 0.25 * Math.min(1, Math.max(0, height01)) + rand(-0.06, 0.06));
    return [v * rand(0.96, 1.06), v, v * rand(0.9, 1)];
  }

  /**
   * Normal at `p`: the crown ellipsoid's, mixed with the nearest branch crown's (complexity 5+, so
   * every clump gets its own lit top), then with `own` (weight 1 - `w`).
   */
  _crownNormal(p, own, w) {
    const { center: c, radii: r } = this.crown;
    const n = ellipsoidNormal(p, c, r, new Vector3());
    if (this._subCrowns) {
      let best = null, bd = Infinity;
      for (const s of this._subCrowns) {
        const d = ((p.x - s.center.x) / s.radii.x) ** 2 + ((p.y - s.center.y) / s.radii.y) ** 2 + ((p.z - s.center.z) / s.radii.z) ** 2;
        if (d < bd) { bd = d; best = s; }
      }
      n.multiplyScalar(0.55).addScaledVector(ellipsoidNormal(p, best.center, best.radii, new Vector3()), 0.45).normalize();
    }
    n.y += 0.45; // lean towards the sky: soft, painted shading instead of a black underside
    n.normalize();
    if (own && w < 1) n.multiplyScalar(w).addScaledVector(own, 1 - w).normalize();
    return n;
  }

  /** Bend a geometry's normals towards the crown (weight `w`). */
  _crownNormals(g, w) {
    const pos = g.attributes.position, nor = g.attributes.normal;
    const p = new Vector3(), own = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      const n = this._crownNormal(p.fromBufferAttribute(pos, i), own.fromBufferAttribute(nor, i), w);
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    nor.needsUpdate = true;
  }
}
