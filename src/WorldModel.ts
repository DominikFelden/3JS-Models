import {
  Group, Mesh, Vector3, Quaternion, Euler, Matrix4, BoxGeometry, CylinderGeometry, MeshStandardMaterial,
  Float32BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pooledMaterial, pickVariant, TEXTURE_VARIANTS } from './textures/pool.ts';
import { projectUV, offsetUV } from './textures/uv.ts';

const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _pq = new Quaternion();
const _yAxis = new Vector3(0, 1, 0);

/**
 * Small deterministic PRNG (mulberry32). Returns a function giving floats in
 * [0, 1). The same seed always yields the same sequence.
 */
export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Cache of shared geometries/materials. `factory` runs once per key, so every
 * instance of a model reuses the same GPU buffers (important for web games).
 */
const cache = new Map();
export function shared(key, factory) {
  if (!cache.has(key)) cache.set(key, factory());
  return cache.get(key);
}

/**
 * Flat-shaded material cache keyed by colour. With `vertexColors` the
 * MergeBuilder bakes per-part colour variation and ground grime into the mesh
 * (pass `tint` / `grime` to `MergeBuilder.add`).
 */
export function material(color, flatShading = false, vertexColors = false) {
  return shared(`mat:${color}:${flatShading}:${vertexColors}`, () => new MeshStandardMaterial({ color, flatShading, roughness: 1, vertexColors }));
}

/**
 * Material wearing one of the pooled, hand-drawn textures (see `src/textures`).
 * `kind` is a texture kind ('bark', 'brick', ...), `variant` one of its
 * TEXTURE_VARIANTS ready-made textures (use `pickVariant` / `WorldModel.variant`).
 * Pass `color` only to recolour; omit it to keep the variant's own colourway.
 * Vertex colours carry the per-part tint of `MergeBuilder`. The same arguments
 * always return the same shared material.
 */
export function surfaceMaterial(kind, variant, color = null, vertexColors = true) {
  return pooledMaterial(kind, variant, { color, flatShading: true, vertexColors, roughness: 0.95 });
}

/** Window glass: slightly emissive so windows stay visible in shadow. */
export function glassMaterial(lit = false) {
  return shared(lit ? 'mat:glass:lit' : 'mat:glass', () => new MeshStandardMaterial(lit
    ? { color: 0x6b5a3a, emissive: 0xb07a2a, emissiveIntensity: 0.7, roughness: 0.4 }
    : { color: 0x2a3f55, emissive: 0x1a2a3a, roughness: 0.15, metalness: 0.3 }));
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Collects many transformed copies of (shared) geometries and merges them into
 * ONE mesh per material. A tree with 300 branches therefore costs only 2 draw
 * calls (bark + leaves). The merged geometry is owned by the model and freed
 * by `WorldModel.dispose()`.
 */
export class MergeBuilder {
  declare _m: any;
  declare _parts: any;
  constructor() {
    this._parts = new Map(); // material -> [BufferGeometry]
    this._m = new Matrix4();
  }

  /**
   * Add a transformed copy of `geometry`.
   * opts: position [x,y,z], scale [x,y,z], yaw (radians around Y) or
   * quaternion (THREE.Quaternion). If both are given, quaternion wins.
   * Extras for textured / vertex-coloured materials:
   *  - tint:  brightness number or [r,g,b] multiplier baked into vertex colours,
   *           or a function (x, y, z) => number | [r,g,b] of the model-space
   *           vertex position (strata, darker tunnel depths, ...)
   *  - grime: darken (and slightly green) the lowest ~2.5 units, like dirt and moss
   *  - uv:    how a pooled texture is laid on this part so it keeps a constant
   *           world size: 'face' | 'world' (projected from the triangles) or
   *           'box' | 'cyl' | 'cone' | 'sphere' (native UVs of that primitive,
   *           rescaled) or 'native' (the geometry's own UVs). Default: the
   *           mapping of the texture kind.
   *  - detail: pattern density factor, 2 draws the texture at half the size
   *           (for small models such as a bush). Default 1.
   */
  add(geometry, mat, { position = [0, 0, 0], scale = [1, 1, 1], yaw = 0, quaternion = null, tint = 1, grime = false, uv = null, detail = 1 }: any = {}) {
    const q = quaternion ?? _q.setFromAxisAngle(_yAxis, yaw);
    this._m.compose(_p.set(...(position as [number, number, number])), q, _s.set(...(scale as [number, number, number])));
    let g = geometry.clone();
    const map = mat.userData.mapping;
    const mode = map && mat.map ? (uv ?? map.uv) : null;
    const projected = mode === 'face' || mode === 'world';
    const tile = map ? map.tile / detail : 1;
    if (map && !mode) g.deleteAttribute('uv'); // no texture available (Node): UVs would only cost memory
    else if (mode && mode !== 'native' && !projected && g.attributes.uv) this._scaleUV(g, geometry, mode, scale, tile);
    g.applyMatrix4(this._m);
    if (mode && (projected || !g.attributes.uv)) g = projectUV(g, mode === 'face' ? 'face' : 'world', tile);
    if (mat.vertexColors) this._colour(g, tint, grime);
    if (!this._parts.has(mat)) this._parts.set(mat, []);
    this._parts.get(mat).push(g);
  }

  /** Rescale the native UVs of a primitive so one texture repeat is `T` world units wide. */
  _scaleUV(g, source, mode, [sx, sy, sz], T) {
    const uv = g.attributes.uv;
    if (mode === 'box') {
      // BoxGeometry: 4 vertices per face in the order +x, -x, +y, -y, +z, -z.
      const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
      for (let i = 0; i < uv.count; i++) {
        const [du, dv] = dims[Math.min(5, i >> 2)];
        uv.setXY(i, uv.getX(i) * du / T, uv.getY(i) * dv / T);
      }
      return;
    }
    // Cylinder / cone / sphere: u runs around, v along. Whole repeats around the
    // circumference close the seam; thin twigs get one (finer) repeat instead of
    // a random sliver of the picture.
    const bb = source.boundingBox ?? (source.computeBoundingBox(), source.boundingBox);
    const r0 = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), h0 = bb.max.y - bb.min.y;
    const r = r0 * (sx + sz) / 2, circ = 2 * Math.PI * r;
    const n = Math.max(1, Math.round(circ / T)), t = circ / n;
    const along = mode === 'sphere' ? Math.PI * h0 / 2 * sy : mode === 'cone' ? Math.hypot(h0 * sy, r) : h0 * sy;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * n, uv.getY(i) * along / t);
  }

  _colour(g, tint, grime) {
    const fn = typeof tint === 'function' ? tint : null;
    let t = typeof tint === 'number' ? [tint, tint, tint] : tint;
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      if (fn) {
        const v = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
        t = typeof v === 'number' ? [v, v, v] : v;
      }
      const k = grime ? 0.7 + 0.3 * smooth(0, 2.5, pos.getY(i)) : 1;
      const low = 1 - k;
      col[i * 3] = t[0] * k;
      col[i * 3 + 1] = t[1] * (k + low * 0.3);
      col[i * 3 + 2] = t[2] * k * (1 - low * 0.3);
    }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
  }

  /** Merge each material group and add the resulting meshes to `model`. */
  build(model) {
    for (const [mat, geoms] of this._parts) {
      // mergeGeometries needs all-indexed or all-non-indexed input.
      const mixed = geoms.some((g) => !g.index) && geoms.some((g) => g.index);
      const list = mixed ? geoms.map((g) => (g.index ? g.toNonIndexed() : g)) : geoms;
      const merged = mergeGeometries(list, false);
      geoms.forEach((g) => g.dispose());
      if (!merged) continue;
      const map = mat.userData.mapping;
      if (map && mat.map) {
        // Each model shows another part of the shared picture.
        const rnd = mulberry32((model.seed ^ map.hash) >>> 0);
        offsetUV(merged, rnd() * map.shift[0], rnd() * map.shift[1]);
      }
      model._ownedGeometries.push(merged);
      const mesh = new Mesh(merged, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      model.add(mesh);
    }
    this._parts.clear();
  }
}

/**
 * Base class of all world models (trees, rocks, bushes, houses, castles).
 *
 * Options (all optional):
 *  - position: {x,y,z} or [x,y,z]   world position of the model's base centre
 *  - rotation: number (yaw in radians around Y) or {x,y,z} Euler angles (radians)
 *  - size:     uniform scale factor (1 = default size). Uniform only, so that
 *              cylinders stay cylinders and spheres stay spheres.
 *  - seed:     integer. Drives all randomness of the model. Same seed + same
 *              options = identical model. Default: a fresh random seed, so
 *              two models never look exactly the same. Read it back from
 *              `model.seed` to rebuild the same model later.
 *  - complexity: integer >= 0 (only used by models that support it: trees,
 *              castles). 0 = simplest form. Clamped per model.
 *  - textures: pins texture variants, {kind: 0..4}, e.g. `{ bark: 2, brick: 0 }`.
 *              By default every model picks one of the shared, ready-made
 *              textures per kind from its seed (see `src/textures`).
 *
 * Geometry exposure: each model registers simple analytic shapes via
 * `addShape()`. `getColliders()` returns them in WORLD space, so physics /
 * collision code can use them without knowing anything about the model.
 * No physics is implemented here.
 */
export class WorldModel extends Group {
  declare _detailRandom: any;
  declare _doors: any;
  declare _ownVariants: any;
  declare _ownedGeometries: any;
  declare _pickRandom: any;
  declare _shapes: any;
  declare _variants: any;
  declare _windows: any;
  declare options: any;
  declare random: any;
  declare seed: any;
  constructor(name, options: any = {}) {
    super();
    this.name = name;
    this.options = options;
    this.seed = (options.seed ?? Math.floor(Math.random() * 4294967296)) >>> 0;
    this.random = mulberry32(this.seed); // per-instance PRNG, call as this.random()
    this._pickRandom = mulberry32(this.seed ^ 0x7e57ed); // texture picks, so they never change a model's shape
    this._detailRandom = mulberry32(this.seed ^ 0xde7a115); // decorations, see detailRand()
    this._variants = {};          // texture kind -> picked variant
    this._ownVariants = {};       // same, drawn from per-kind streams (see ownVariant)
    this._shapes = [];            // collision shapes in model-local space
    this._windows = [];           // window descriptions in model-local space
    this._doors = [];             // door descriptions in model-local space
    this._ownedGeometries = [];   // non-shared geometries, freed by dispose()
    const { position, rotation, size = 1 } = options;
    if (position) Array.isArray(position) ? this.position.set(...(position as [number, number, number])) : this.position.copy(position);
    if (typeof rotation === 'number') this.rotation.y = rotation;
    else if (rotation) this.rotation.copy(rotation.isEuler ? rotation : new Euler(rotation.x || 0, rotation.y || 0, rotation.z || 0));
    this.scale.setScalar(size);
  }

  /** Random float in [min, max) from this model's PRNG. */
  rand(min = 0, max = 1) {
    return min + (max - min) * this.random();
  }

  /**
   * Advance the PRNG by `n` draws and ignore them. Marks the spots where a
   * random choice (a colour) moved to the texture pool, so every seed still
   * builds the same shapes as before.
   */
  skip(n = 1) {
    for (let i = 0; i < n; i++) this.random();
  }

  /**
   * Random float in [min, max) from the model's *detail* stream: a second
   * PRNG seeded from the same seed. Decorations added after a model was first
   * released (trims, flower boxes, banners, extra planks, ...) draw from here.
   * That never moves `this.random()`, so a stored seed keeps building the same
   * base shape and colliders, while the new details still vary per seed and
   * repeat exactly for the same seed.
   */
  detailRand(min = 0, max = 1) {
    return min + (max - min) * this._detailRandom();
  }

  /** True with probability `p`, from the detail stream (see `detailRand`). */
  detailChance(p) {
    return this._detailRandom() < p;
  }

  /** Integer in [min, max], both inclusive, from the detail stream. */
  detailInt(min, max) {
    return min + Math.floor(this._detailRandom() * (max - min + 1));
  }

  /** One entry of `list`, picked from the detail stream. */
  detailPick(list) {
    return list[Math.floor(this._detailRandom() * list.length)];
  }

  /**
   * Per-part colour variation for `MergeBuilder.add({ tint })`: an [r, g, b]
   * multiplier near 1 (brightness ± `spread` plus a slight warm/cool shift),
   * from the detail stream. Tints are baked into vertex colours, so unlike a
   * new material colour they cost no extra material or draw call.
   */
  detailTint(spread = 0.1) {
    const brightness = 1 + this.detailRand(-spread, spread);
    const warmth = this.detailRand(-spread, spread) * 0.4;
    return [brightness * (1 + warmth), brightness, brightness * (1 - warmth)];
  }

  /** Clamp an integer option into [min, max]; non-numbers give `fallback`. */
  static clampInt(value, min, max, fallback) {
    const v = Number.isFinite(value) ? Math.round(value) : fallback;
    return Math.min(max, Math.max(min, v));
  }

  /**
   * Texture variant (0 .. TEXTURE_VARIANTS - 1) this model wears for `kind`:
   * picked from the shared pool by the seed (same seed, same textures), or
   * pinned with `options.textures`. Stays the same for the whole model.
   * `allowed` limits the random pick to some variants (a pin still wins).
   */
  variant(kind, allowed = null) {
    if (!(kind in this._variants)) {
      const picked = pickVariant(kind, this._pickRandom, allowed); // always drawn, so pinning one kind keeps the others
      const forced = this.options.textures?.[kind];
      this._variants[kind] = Number.isInteger(forced) && forced >= 0 && forced < TEXTURE_VARIANTS ? forced : picked;
    }
    return this._variants[kind];
  }

  /**
   * Like `variant`, but drawn from a stream of its own (seed + kind), so the
   * pick never moves the other kinds' picks. For parts added late (doors, windows).
   */
  ownVariant(kind, allowed = null) {
    if (!(kind in this._ownVariants)) {
      let h = this.seed ^ 0x51ed270b;
      for (let i = 0; i < kind.length; i++) h = Math.imul(h ^ kind.charCodeAt(i), 16777619);
      const picked = pickVariant(kind, mulberry32(h >>> 0), allowed);
      const forced = this.options.textures?.[kind];
      this._ownVariants[kind] = Number.isInteger(forced) && forced >= 0 && forced < TEXTURE_VARIANTS ? forced : picked;
    }
    return this._ownVariants[kind];
  }

  /** Material of `kind` in the model's own-stream variant (see `ownVariant`), optionally recoloured. */
  ownSurface(kind, color = null, options: any = {}) {
    return pooledMaterial(kind, this.ownVariant(kind), { color, flatShading: true, vertexColors: true, roughness: 0.95, ...options });
  }

  /** Shared textured material of `kind` in this model's variant (see `surfaceMaterial`). */
  surface(kind, color = null, vertexColors = true, allowed = null) {
    return surfaceMaterial(kind, this.variant(kind, allowed), color, vertexColors);
  }

  /** The textures this model wears as `{kind: variant}`, e.g. `{ bark: 2, foliage: 0 }`. */
  textureVariants() {
    return { ...this._ownVariants, ...this._variants };
  }

  /** Add a visual mesh using shared geometry and material. */
  addMesh(geometry, mat, position = [0, 0, 0], scale = [1, 1, 1]) {
    const m = new Mesh(geometry, mat);
    m.position.set(...(position as [number, number, number]));
    m.scale.set(...(scale as [number, number, number]));
    m.castShadow = m.receiveShadow = true;
    this.add(m);
    return m;
  }

  /**
   * Register a collision shape in local space (before the model's own
   * transform). `rotation` is an optional Quaternion relative to the model.
   * `tag` is a free label (e.g. 'trunk', 'branch', 'wall') returned by
   * `getColliderTags()`; it defaults to the shape type.
   *  - cylinder: {radius, height}   (axis = local Y, centred)
   *  - box:      {size:[x,y,z]}     (full extents, centred)
   *  - sphere:   {radius}
   *  - cone:     {radius, height}   (axis = local Y, centred)
   *  - convex:   {points:[[x,y,z],...]} (convex hull vertices; position/rotation unused)
   */
  addShape(type, data, position = [0, 0, 0], rotation = null, tag = type) {
    this._shapes.push({ type, data, position, rotation, tag });
  }

  /**
   * Geometric info in world space. Each entry:
   * { type, position:[x,y,z], quaternion:[x,y,z,w], ...dimensions }
   * Dimensions are already multiplied by `size`. Convex shapes return
   * world-space `points` and an identity quaternion. Own shapes come first,
   * followed by those of descendant WorldModels in scene-graph order.
   */
  getColliders() {
    this.updateWorldMatrix(true, false);
    const colliders: ReturnType<WorldModel['_ownColliders']> = [];
    this.traverse((node) => {
      if (!(node instanceof WorldModel) || !node._shapes.length) return;
      if (node !== this) node.updateWorldMatrix(true, false);
      for (const collider of node._ownColliders()) colliders.push(collider);
    });
    return colliders;
  }

  private _ownColliders() {
    const orientation = new Quaternion();
    const origin = new Vector3();
    this.matrixWorld.decompose(origin, orientation, _s);
    const k = _s.x; // uniform scale
    return this._shapes.map(({ type, data, position, rotation }) => {
      if (type === 'convex') {
        const points = data.points.map((pt) => new Vector3(...pt).applyMatrix4(this.matrixWorld).toArray());
        return { type, position: origin.toArray(), quaternion: [0, 0, 0, 1], points };
      }
      const pos = new Vector3(...position).applyMatrix4(this.matrixWorld);
      const q = orientation.clone();
      if (rotation) q.multiply(rotation);
      const out: any = { type, position: pos.toArray(), quaternion: q.toArray() };
      if (data.radius !== undefined) out.radius = data.radius * k;
      if (data.height !== undefined) out.height = data.height * k;
      if (data.size) out.size = data.size.map((v) => v * k);
      return out;
    });
  }

  /** Labels matching the order of getColliders(). */
  getColliderTags() {
    const tags: string[] = [];
    this.traverse((node) => {
      if (node instanceof WorldModel) for (const shape of node._shapes) tags.push(shape.tag);
    });
    return tags;
  }

  /**
   * Place a box in the local frame of a wall face. `u` runs along the wall,
   * `n` is the offset along the outward normal (box centre), `y` is world
   * height. `yaw` is the face direction (see addWindow).
   */
  _facePart(builder, geo, mat, origin, yaw, [u, y, n], scale) {
    const px = origin[0] + Math.cos(yaw) * u + Math.sin(yaw) * n;
    const pz = origin[2] - Math.sin(yaw) * u + Math.cos(yaw) * n;
    builder.add(geo, mat, { position: [px, y, pz], scale, yaw });
  }

  /**
   * Register a window (visual + exposed data): recessed glass in a wooden
   * frame with mullions and a sill. `yaw` is the direction the window faces:
   * the outward normal is (sin yaw, 0, cos yaw), so yaw 0 faces +Z.
   * `position` is the centre of the window on the wall surface.
   * opts: arched (round top, for castles), shutters (colour), sill (colour),
   * glassDoor (tall double door: no sill, `position` is its centre).
   * Style options (picked from the seed when omitted, the same for every
   * window of a model): glazing 'cross' | 'lattice' (leaded diamonds) | 'grid',
   * header 'stone' | 'timber' | 'plain' | 'none' (lintel, keystone or arch
   * stones above the frame), flowerBox (true / false), plain (true: only the
   * bare frame, glass, sill and shutters).
   * About a quarter of the windows are lit warmly (random per window).
   */
  addWindow(builder, position, yaw, width = 0.6, height = 0.8, opts: any = {}) {
    const { arched = false, shutters = null, glassDoor = false, plain = false } = opts;
    const box = shared('window:box', () => new BoxGeometry(1, 1, 1));
    const disc = shared('window:disc', () => {
      const g = new CylinderGeometry(1, 1, 1, 10);
      g.rotateX(Math.PI / 2); // axis along Z
      return g;
    });
    // Cheap decoration shapes, built once and shared with addDoor (same cache keys).
    const quad = shared('opening:quad', () => {
      const g = new BoxGeometry(1, 1, 0);
      g.setIndex(Array.from(g.index.array).slice(24, 30)); // only the +Z face: a flat square facing out (2 triangles)
      g.clearGroups();
      return g.toNonIndexed();
    });
    const slab = shared('opening:slab', () => {
      const g = new BoxGeometry(1, 1, 1);
      g.setIndex(Array.from(g.index.array).slice(0, 30)); // no -Z face: a block set against the wall (10 triangles)
      g.clearGroups();
      return g.toNonIndexed();
    });
    // Open 4-sided pyramid standing on its base: leaf tufts (4 triangles).
    const spike = shared('opening:spike', () => new CylinderGeometry(0, 0.5, 1, 4, 1, true).translate(0, 0.5, 0));
    // The same pyramid lying with its tip pointing out of the wall: blossoms, studs (4 triangles).
    const stud = shared('opening:stud', () => new CylinderGeometry(0, 0.5, 1, 4, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2));
    // One stone of a 7-stone round arch, centred on the top: a flattened cone segment between
    // radius 0.6 and 1 facing +Z (2 triangles). Rolled around Z it gives the other stones.
    const wedge = shared('opening:wedge', () => {
      const span = (Math.PI / 7) * 0.9;
      return new CylinderGeometry(0.6, 1, 1, 1, 1, true, Math.PI - span / 2, span).rotateX(Math.PI / 2).scale(1, 1, 0.001);
    });
    // Flat half ring (hood moulding over a round head), radius 0.85 to 1 (16 triangles).
    const band = shared('opening:band', () => new CylinderGeometry(0.85, 1, 1, 8, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 1, 0.001));

    const lit = this.random() < 0.25; // the only base-stream draw: the decorations below never move it
    const wood = this.ownSurface('planks', 0x4a3322);
    const sillColor = typeof opts.sill === 'number' ? opts.sill : 0xa9a49a;
    const sill = this.ownSurface('stone', sillColor);
    const glass = lit
      ? this.ownSurface('lamp', null, { roughness: 0.4, glow: 0.8 })
      : this.ownSurface('glass', null, { roughness: 0.15, metalness: 0.3, glow: 0.35 });
    const r = width / 2, fw = 0.08;
    // Rectangular part; the arch (if any) replaces the top `r` of the height.
    const rh = arched ? height - r : height;
    const yc = position[1] - (arched ? r / 2 : 0);
    const yb = position[1] - height / 2, ya = yb + rh; // bottom of the glass, top of its rectangle (= arch centre)
    const F = (g, m, u, y, n, sx, sy, sz) => this._facePart(builder, g, m, position, yaw, [u, y, n], [sx, sy, sz]);
    // Like F, plus `turn` (around the vertical, for a shutter standing ajar), `roll` (within the
    // wall plane, for diagonals) and a vertex `tint` (colour variety without extra materials).
    const zAxis = new Vector3(0, 0, 1);
    const put = (g, m, u, y, n, sx, sy, sz, { turn = 0, roll = 0, tint = 1 }: any = {}) => {
      const quaternion = new Quaternion().setFromAxisAngle(_yAxis, yaw + turn);
      if (roll) quaternion.multiply(new Quaternion().setFromAxisAngle(zAxis, roll));
      const at = [position[0] + Math.cos(yaw) * u + Math.sin(yaw) * n, y, position[2] - Math.sin(yaw) * u + Math.cos(yaw) * n];
      builder.add(g, m, { position: at, scale: [sx, sy, sz], quaternion, tint, uv: 'face' });
    };

    // Styles come from small private streams derived from the seed (like `ownVariant`), never from
    // `this.random()` or the model's detail stream, so they moved no other part of any building:
    //  - the trim family: one draw shared with addDoor, so window and door heads match;
    //  - `look`: the rest of the building-wide style, re-created on every call, so all windows of
    //    a model share it;
    //  - `own`: this window's own variation, keyed by its index on the model.
    const trim = ['stone', 'stone', 'timber', 'timber', 'plain'][Math.floor(mulberry32((this.seed ^ 0x7a1e5eed) >>> 0)() * 5)];
    const look = mulberry32((this.seed ^ 0x3c6ef372) >>> 0);
    const glazingRoll = look(), shutterRoll = look(), flowerRoll = look(), ajarRoll = look(), keyRoll = look(), kickRoll = look();
    const own = mulberry32((this.seed ^ Math.imul(this._windows.length + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0);
    const stoneTint = 0.9 + own() * 0.2, ajarPick = own(), ajarAngle = 0.35 + own() * 0.55;
    const flowerPick = own(), bloomA = own(), bloomB = own(), growth = own();

    const glazings = glassDoor ? ['cross', 'grid', 'lattice'] : ['cross', 'lattice', 'lattice', 'grid'];
    const glazing = plain ? 'cross' : opts.glazing ?? glazings[Math.floor(glazingRoll * glazings.length)];
    const header = plain ? 'none' : opts.header ?? trim;
    // Some buildings never have flower boxes, the others on a share of their windows.
    const flowerChance = [0, 0, 0.4, 0.75][Math.floor(flowerRoll * 4)];
    const flowerBox = !plain && !glassDoor && (opts.flowerBox ?? (!arched && flowerPick < flowerChance));

    F(box, wood, 0, yc, 0.06, width + fw * 2, rh + fw * 2, 0.12);          // frame, front at 0.12
    F(box, glass, 0, yc, 0.065, width, rh, 0.12);                          // glass, front at 0.125 (just proud of the frame)
    if (arched) {
      F(disc, wood, 0, ya, 0.06, r + fw, r + fw, 0.12);
      F(disc, glass, 0, ya, 0.065, r, r, 0.12);
    }

    // Glazing bars. Thin ones are single quads just in front of the glass, in the frame wood
    // darkened by the tint (lead / iron), so they cost no extra draw call.
    const leadTint = 0.35;
    if (glazing === 'cross' || glazing === 'grid') F(box, wood, 0, position[1], 0.065, 0.035, height, 0.13); // vertical mullion
    if (glazing === 'cross') F(box, wood, 0, position[1] - height * (glassDoor ? -0.25 : 0.1), 0.065, width, 0.035, 0.13); // transom
    if (glazing === 'grid') {
      const rows = Math.max(2, Math.round(rh / 0.26));
      for (let i = 1; i < rows || (arched && i === rows); i++) put(quad, wood, 0, yb + (rh * i) / rows, 0.128, width, 0.022, 1);
    }
    if (glazing === 'lattice') {
      // Leaded diamond panes: two mirrored families of diagonal cames, clipped to the glass
      // rectangle. Came i of family `dir` is the line v = mid + i * rise + dir * slope * u
      // (v measured up from the bottom of the glass).
      const across = Math.max(2, Math.round(width / 0.2)), slope = 1.4;
      const rise = (width / across) * slope;                     // height of one diamond
      const reach = Math.floor((rh / 2 + slope * r) / rise);
      for (const dir of [1, -1]) for (let i = -reach; i <= reach; i++) {
        const c = rh / 2 + i * rise;
        const ua = -c / (dir * slope), ub = (rh - c) / (dir * slope);
        const u0 = Math.max(-r, Math.min(ua, ub)), u1 = Math.min(r, Math.max(ua, ub));
        if (u1 - u0 < 0.03) continue;
        const v0 = c + dir * slope * u0, v1 = c + dir * slope * u1;
        put(quad, wood, (u0 + u1) / 2, yb + (v0 + v1) / 2, 0.128, Math.hypot(u1 - u0, v1 - v0), 0.014, 1, { roll: Math.atan2(v1 - v0, u1 - u0), tint: leadTint });
      }
      if (arched) {
        // The round head gets a bar on the springing line and a fan of three spokes.
        put(quad, wood, 0, ya, 0.128, width, 0.02, 1, { tint: leadTint });
        for (const angle of [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]) {
          put(quad, wood, Math.cos(angle) * r * 0.48, ya + Math.sin(angle) * r * 0.48, 0.128, r * 0.92, 0.016, 1, { roll: angle, tint: leadTint });
        }
      }
    }
    // Glass doors: lower wooden kick panels on some buildings (French doors).
    if (glassDoor && !plain && kickRoll < 0.5) put(slab, wood, 0, yb + rh * 0.14, 0.127, width, rh * 0.28, 0.01, { tint: 0.95 });
    if (!glassDoor) F(box, sill, 0, yb - 0.05, 0.1, width + 0.3, 0.07, 0.2);

    // Head above the frame, embedded ~4 cm into the wall so it also meets curved walls.
    if (header !== 'none' && !arched) {
      const span = width + fw * 2, top = ya + fw;
      if (header === 'stone') {
        put(slab, sill, 0, top + 0.07, 0.03, span + 0.16, 0.14, 0.14, { tint: stoneTint });        // lintel
        if (keyRoll < 0.5 && !flowerBox) put(slab, sill, 0, top + 0.08, 0.045, 0.13, 0.19, 0.17, { tint: stoneTint * 0.92 }); // keystone
      } else if (header === 'timber') {
        put(slab, wood, 0, top + 0.065, 0.035, span + 0.3, 0.13, 0.15, { tint: 0.72 });              // header beam
        for (const side of [-1, 1]) put(quad, wood, side * (span / 2 + 0.08), top + 0.065, 0.113, 0.035, 0.035, 1, { tint: 0.4 }); // pegs
      } else put(slab, wood, 0, top + 0.025, 0.08, span + 0.08, 0.05, 0.16, { tint: 0.9 });          // drip cap
    } else if (header !== 'none') {
      // Round heads: a ring of arch stones (wide windows), a hood moulding or just a keystone.
      const inner = r + fw, outer = inner + Math.min(0.16, 0.06 + width * 0.18);
      if (header === 'stone' && width >= 0.35) {
        for (let i = 0; i < 7; i++) {
          if (i !== 3) put(wedge, sill, 0, ya, 0.02, outer, outer, 1, { roll: ((i - 3) * Math.PI) / 7, tint: stoneTint * (0.88 + ((i * 3) % 5) * 0.06) });
        }
      } else if (header === 'plain') put(band, sill, 0, ya, 0.02, inner + 0.08, inner + 0.08, 1, { tint: stoneTint });
      if (header !== 'plain') {
        const low = ya + inner - 0.05, high = ya + outer + 0.03;
        put(slab, sill, 0, (low + high) / 2, 0.035, Math.max(0.09, width * 0.24), high - low, 0.15, { tint: stoneTint * 0.92 });
      }
    }

    if (shutters) {
      const sm = this.ownSurface('planks', shutters), sw = width * 0.5, sh = rh + fw * 2;
      const shutterStyle = plain ? 'none' : ['planked', 'braced', 'louvred', 'cutout'][Math.floor(shutterRoll * 4)];
      // On some buildings one shutter here and there stands ajar, swung out around its hinge.
      const ajarSide = !plain && ajarRoll < 0.6 && ajarPick < 0.3 ? (ajarPick < 0.15 ? -1 : 1) : 0;
      for (const side of [-1, 1]) {
        const angle = side === ajarSide ? ajarAngle : 0;
        const cos = Math.cos(angle), sin = Math.sin(angle), hinge = side * (width / 2 + fw);
        // Shutter frame: s along the shutter from its hinge, d in front of its middle plane.
        const S = (g, s, y, d, sx, sy, sz, roll = 0, tint = 1) => put(g, sm, hinge + side * (s * cos - d * sin), y, 0.05 + s * sin + d * cos, sx, sy, sz, { turn: -side * angle, roll: side * roll, tint });
        S(box, sw / 2, yc, 0, sw, sh, 0.08);
        if (shutterStyle === 'planked') {
          for (const k of [1 / 3, 2 / 3]) S(quad, sw * k, yc, 0.043, 0.012, sh - 0.06, 1, 0, 0.55);
        } else if (shutterStyle === 'braced') {
          // Two battens and a diagonal brace rising away from the hinge.
          for (const k of [-0.3, 0.3]) S(quad, sw / 2, yc + sh * k, 0.043, sw * 0.86, 0.065, 1, 0, 0.78);
          S(quad, sw / 2, yc, 0.046, Math.hypot(sw * 0.6, sh * 0.5), 0.055, 1, Math.atan2(sh * 0.5, sw * 0.6), 0.7);
        } else if (shutterStyle === 'louvred') {
          for (let k = 1; k <= 3; k++) S(quad, sw / 2, yc - sh / 2 + (sh * k) / 4, 0.043, sw - 0.04, 0.02, 1, 0, 0.5);
        } else if (shutterStyle === 'cutout') {
          S(quad, sw / 2, yc + sh * 0.24, 0.043, Math.min(0.08, sw * 0.3), Math.min(0.08, sw * 0.3), 1, Math.PI / 4, 0.2); // diamond cutout
          S(quad, sw / 2, yc - sh * 0.3, 0.043, sw * 0.86, 0.06, 1, 0, 0.78);                                        // batten
        }
      }
    }

    if (flowerBox) {
      // A planter hung under the sill, with leaf tufts and blossoms in front of it. The plants
      // use the sill's stone material, recoloured by the vertex tint (wanted colour / sill
      // colour, in linear RGB), so a flower box costs no extra material or draw call.
      const linear = (hex) => [16, 8, 0].map((shift) => {
        const c = ((hex >> shift) & 255) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      const sillLinear = linear(sillColor);
      const paint = (hex) => linear(hex).map((c, i) => Math.min(3, c / Math.max(0.03, sillLinear[i])));
      const flowers = [0xd9434f, 0xe98fb5, 0xf2c94c, 0xf5f1e6, 0x9372cf, 0xe8833a];
      const blossoms = [paint(flowers[Math.floor(bloomA * flowers.length)]), paint(flowers[Math.floor(bloomB * flowers.length)])];
      const leaves = paint(0x3b6428), top = yb - 0.085; // underside of the sill = top of the planter
      put(slab, shutters ? this.ownSurface('planks', shutters) : wood, 0, top - 0.07, 0.15, width + 0.12, 0.14, 0.26, { tint: 0.85 + flowerPick * 0.3 });
      // A low leafy mound along the box, two taller tufts leaning out at the ends, and four
      // blossoms: pyramids pointing at the viewer (a diamond of four shaded facets, like petals).
      put(spike, sill, 0, top, 0.235, width + 0.02, 0.13, 0.1, { tint: leaves });
      for (const side of [-1, 1]) {
        const tall = 0.15 + ((growth * 7 + side * 0.37 + 1) % 1) * 0.08;
        put(spike, sill, side * width * 0.32, top, 0.245, 0.13, tall, 0.09, { roll: -side * 0.3, tint: leaves.map((c) => c * 0.85) });
      }
      for (let k = 0; k < 4; k++) {
        const u = (k - 1.5) * width * 0.25, lift = 0.06 + ((growth * 5 + k * 0.31) % 1) * 0.07;
        put(stud, sill, u, top + lift, 0.265, 0.095, 0.095, 0.04, { tint: blossoms[k % 2] });
      }
    }
    this._windows.push({ position: [...position], yaw, width, height, lit });
  }

  /**
   * Door on a wall face, `position` = centre of the door foot on
   * the wall surface. Planked leaf with iron fittings, a framing
   * surround, a collidable stone step, and an optional round top.
   * opts: arched, frame (surround colour), wood (leaf colour). Style options
   * (picked from the seed when omitted, the same for every door of a model):
   * style 'strap' | 'ledged' | 'studded' | 'grille' | 'panelled',
   * header 'stone' | 'timber' | 'plain' | 'none' (matches the windows' heads
   * by default), plain (true: the bare leaf with two straps and a handle).
   */
  addDoor(builder, position, yaw, width = 0.8, height = 1.5, opts: any = {}) {
    const { arched = false, frame = 0x8a857b, wood = 0x5a3b22, plain = false } = opts;
    const box = shared('window:box', () => new BoxGeometry(1, 1, 1));
    const disc = shared('window:disc', () => {
      const g = new CylinderGeometry(1, 1, 1, 10);
      g.rotateX(Math.PI / 2);
      return g;
    });
    // Decoration shapes shared with addWindow (same cache keys and factories).
    const quad = shared('opening:quad', () => {
      const g = new BoxGeometry(1, 1, 0);
      g.setIndex(Array.from(g.index.array).slice(24, 30)); // only the +Z face (2 triangles)
      g.clearGroups();
      return g.toNonIndexed();
    });
    const slab = shared('opening:slab', () => {
      const g = new BoxGeometry(1, 1, 1);
      g.setIndex(Array.from(g.index.array).slice(0, 30)); // no -Z face (10 triangles)
      g.clearGroups();
      return g.toNonIndexed();
    });
    const wedge = shared('opening:wedge', () => {
      const span = (Math.PI / 7) * 0.9;
      return new CylinderGeometry(0.6, 1, 1, 1, 1, true, Math.PI - span / 2, span).rotateX(Math.PI / 2).scale(1, 1, 0.001);
    });
    // Rivet / stud: open 4-sided pyramid with its base on the leaf and its tip pointing out (4 triangles).
    const stud = shared('opening:stud', () => new CylinderGeometry(0, 0.5, 1, 4, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2));
    // Ring pull: flat hexagonal ring facing out (12 triangles).
    const ring = shared('opening:ring', () => new CylinderGeometry(0.72, 1, 1, 6, 1, true).rotateX(Math.PI / 2).scale(1, 1, 0.001));

    const leaf = this.ownSurface('planks', wood), dark = material(0x25211e, true), surround = this.ownSurface('stone', frame);
    const r = width / 2, fw = 0.12;
    const rh = arched ? height - r : height;
    const y0 = position[1], ya = y0 + rh; // door foot, top of the rectangular part (= arch centre)
    const F = (g, m, u, y, n, sx, sy, sz) => this._facePart(builder, g, m, position, yaw, [u, y, n], [sx, sy, sz]);
    // Like F, plus `roll` within the wall plane (diagonals) and a vertex `tint` (see addWindow).
    const zAxis = new Vector3(0, 0, 1);
    const put = (g, m, u, y, n, sx, sy, sz, { roll = 0, tint = 1 }: any = {}) => {
      const quaternion = new Quaternion().setFromAxisAngle(_yAxis, yaw);
      if (roll) quaternion.multiply(new Quaternion().setFromAxisAngle(zAxis, roll));
      const at = [position[0] + Math.cos(yaw) * u + Math.sin(yaw) * n, y, position[2] - Math.sin(yaw) * u + Math.cos(yaw) * n];
      builder.add(g, m, { position: at, scale: [sx, sy, sz], quaternion, tint, uv: 'face' });
    };

    F(box, surround, 0, y0 + rh / 2, 0.07, width + fw * 2, rh + fw, 0.14);
    F(box, leaf, 0, y0 + rh / 2, 0.08, width, rh, 0.14);      // leaf, front at 0.15 (proud of the surround)
    if (arched) {
      F(disc, surround, 0, ya, 0.07, r + fw, r + fw, 0.14);
      F(disc, leaf, 0, ya, 0.08, r, r, 0.14);
    }

    if (plain) {
      for (let i = -1; i <= 1; i += 2) F(box, dark, i * width * 0.17, y0 + rh / 2, 0.09, 0.02, rh, 0.14); // plank gaps
      for (const f of [0.2, 0.75]) F(box, dark, 0, y0 + rh * f, 0.165, width, 0.07, 0.04); // iron straps
      F(box, dark, width * 0.32, y0 + height * 0.45, 0.19, 0.07, 0.07, 0.06);           // handle
    } else {
      // Private seed-derived streams as in addWindow: the trim family (same draw as the windows,
      // so heads match), the building-wide door look, and this door's own variation.
      const trim = ['stone', 'stone', 'timber', 'timber', 'plain'][Math.floor(mulberry32((this.seed ^ 0x7a1e5eed) >>> 0)() * 5)];
      const look = mulberry32((this.seed ^ 0xa54ff53a) >>> 0);
      const styleRoll = look(), keyRoll = look();
      const own = mulberry32((this.seed ^ Math.imul(this._doors.length + 1, 0x85ebca6b) ^ 0x27d4eb2f) >>> 0);
      const hinge = own() < 0.5 ? -1 : 1, knockerPick = own(), stoneTint = 0.9 + own() * 0.2;
      const styles = arched ? ['strap', 'strap', 'studded', 'ledged', 'grille'] : ['strap', 'ledged', 'studded', 'grille', 'panelled'];
      const style = opts.style ?? styles[Math.floor(styleRoll * styles.length)];
      const header = opts.header ?? trim;
      const latchU = -hinge * (r - 0.12); // handles sit on the side away from the hinges

      // Board seams (thin dark quads on the leaf), running up into the round head if there is one.
      if (style !== 'panelled') {
        const planks = Math.max(3, Math.round(width / 0.18));
        for (let i = 1; i < planks; i++) {
          const u = -r + (width * i) / planks;
          const top = rh + (arched ? Math.sqrt(Math.max(0, (r * 0.94) ** 2 - u * u)) : 0);
          put(quad, dark, u, y0 + top / 2, 0.153, 0.014, top, 1);
        }
      }
      // Iron strap hinge from the hinge edge across most of the leaf: spear tip and two nail heads.
      const strap = (f, nails = true) => {
        const y = y0 + rh * f, length = width * 0.72;
        put(slab, dark, hinge * (r - length / 2), y, 0.156, length, 0.055, 0.012);
        put(quad, dark, hinge * (r - length), y, 0.164, 0.075, 0.075, 1, { roll: Math.PI / 4 });
        if (nails) for (const k of [0.2, 0.55]) put(quad, surround, hinge * (r - length * k), y, 0.165, 0.022, 0.022, 1, { tint: 0.55 });
      };
      // Ring pull (or knocker) hanging from a pyramid boss.
      const ringPull = (u, y) => {
        put(stud, dark, u, y, 0.15, 0.06, 0.06, 0.035, { roll: Math.PI / 4 });
        put(ring, dark, u, y - 0.06, 0.158, 0.06, 0.06, 1);
      };

      if (style === 'strap') {
        for (const f of height > 1.9 ? [0.15, 0.5, 0.85] : [0.2, 0.75]) strap(f);
        if (knockerPick < 0.35) ringPull(0, y0 + rh * 0.66);
        else ringPull(latchU, y0 + rh * 0.47);
      } else if (style === 'studded') {
        for (const f of [0.18, 0.82]) strap(f, false);
        for (const f of [0.4, 0.6]) for (const k of [-0.36, -0.12, 0.12, 0.36]) {
          put(stud, dark, k * width, y0 + rh * f, 0.15, 0.065, 0.065, 0.035, { roll: Math.PI / 4 });
        }
        ringPull(latchU, y0 + rh * 0.5);
      } else if (style === 'ledged') {
        // Ledge-and-brace door: two battens and a diagonal brace whose low end is on the hinge side.
        const low = y0 + rh * 0.2, high = y0 + rh * 0.78;
        for (const y of [low, high]) {
          put(slab, leaf, 0, y, 0.165, width - 0.06, 0.11, 0.03, { tint: 0.8 });
          for (const side of [-1, 1]) put(quad, surround, side * (r - 0.09), y, 0.183, 0.022, 0.022, 1, { tint: 0.55 }); // nails
        }
        const du = width - 0.26, dy = high - low - 0.11;
        put(slab, leaf, 0, (low + high) / 2, 0.162, Math.hypot(du, dy), 0.1, 0.028, { roll: -hinge * Math.atan2(dy, du), tint: 0.72 });
        put(slab, dark, latchU, y0 + rh * 0.5, 0.165, 0.03, 0.17, 0.03);               // grip
        put(quad, dark, latchU + hinge * 0.06, y0 + rh * 0.5 + 0.11, 0.1515, 0.16, 0.025, 1); // latch bar
      } else if (style === 'grille') {
        for (const f of [0.15, 0.86]) strap(f);
        // Small barred speaking window at eye height.
        const gy = y0 + Math.min(rh * 0.64, 1.45);
        put(slab, leaf, 0, gy, 0.16, 0.3, 0.24, 0.02, { tint: 0.7 });
        put(quad, dark, 0, gy, 0.174, 0.2, 0.15, 1);
        for (const k of [-1, 0, 1]) put(quad, surround, k * 0.055, gy, 0.177, 0.014, 0.15, 1, { tint: 0.6 });
        ringPull(latchU, y0 + rh * 0.45);
      } else {
        // Panelled: four fielded panels between the stiles and rails (the leaf itself). Each is a
        // dark quad (the bevel in shadow) with a lighter, slightly smaller field in front, which
        // reads as a raised panel for 4 triangles. Then a knob and sometimes a knocker.
        const pw = (width - 0.24) / 2;
        for (const [f, tall] of [[0.27, 0.36], [0.72, 0.42]]) for (const side of [-1, 1]) {
          const u = side * (pw / 2 + 0.04), y = y0 + rh * f, ph = rh * tall;
          put(quad, leaf, u, y, 0.152, pw, ph, 1, { tint: 0.55 });
          put(quad, leaf, u, y, 0.155, pw - 0.07, ph - 0.07, 1, { tint: 1.08 });
        }
        put(stud, dark, latchU, y0 + rh * 0.48, 0.15, 0.06, 0.06, 0.05, { roll: Math.PI / 4 });
        if (knockerPick < 0.5) ringPull(0, y0 + rh * 0.6);
      }

      // Head over the surround, embedded ~4 cm into the wall.
      if (header !== 'none' && !arched) {
        const span = width + fw * 2, top = ya + fw / 2;
        if (header === 'stone') {
          put(slab, surround, 0, top + 0.085, 0.06, span + 0.16, 0.17, 0.2, { tint: stoneTint });          // lintel
          if (keyRoll < 0.5) put(slab, surround, 0, top + 0.095, 0.075, 0.16, 0.23, 0.23, { tint: stoneTint * 0.92 }); // keystone
        } else if (header === 'timber') {
          put(slab, leaf, 0, top + 0.075, 0.06, span + 0.5, 0.15, 0.2, { tint: 0.68 });                     // beam
          for (const side of [-1, 1]) put(quad, dark, side * (span / 2 + 0.13), top + 0.075, 0.163, 0.04, 0.04, 1); // pegs
        } else put(slab, surround, 0, top + 0.03, 0.1, span + 0.12, 0.06, 0.22, { tint: stoneTint });          // drip moulding
      } else if (header !== 'none') {
        const inner = r + fw, outer = inner + 0.16;
        if (header === 'stone') {
          for (let i = 0; i < 7; i++) {
            if (i !== 3) put(wedge, surround, 0, ya, 0.02, outer, outer, 1, { roll: ((i - 3) * Math.PI) / 7, tint: stoneTint * (0.88 + ((i * 3) % 5) * 0.06) });
          }
        }
        const low = ya + inner - 0.06, high = ya + outer + 0.04;
        put(slab, surround, 0, (low + high) / 2, 0.07, 0.17, high - low, 0.22, { tint: stoneTint * 0.92 }); // keystone
      }
    }
    F(box, surround, 0, y0 + 0.04, 0.2, width + 0.5, 0.08, 0.4);                        // step
    this.addShape('box', { size: [width + 0.5, 0.08, 0.4] },
      [position[0] + Math.sin(yaw) * 0.2, y0 + 0.04, position[2] + Math.cos(yaw) * 0.2],
      new Quaternion().setFromAxisAngle(_yAxis, yaw), 'doorstep');
    this._doors.push({ position: [...position], yaw, width, height });
  }

  /**
   * Windows in world space: [{ position:[x,y,z], normal:[x,y,z], width, height, lit }].
   * `normal` points out of the wall. Useful e.g. for lighting or AI.
   */
  getWindows() {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(_p, _pq, _s);
    const k = _s.x;
    return this._windows.map((w) => ({
      position: new Vector3(...w.position).applyMatrix4(this.matrixWorld).toArray(),
      normal: new Vector3(Math.sin(w.yaw), 0, Math.cos(w.yaw)).applyQuaternion(_pq).toArray(),
      width: w.width * k,
      height: w.height * k,
      lit: w.lit,
    }));
  }

  /** Free GPU memory of this model's own (merged) geometries. Shared ones stay. */
  dispose() {
    this._ownedGeometries.forEach((g) => g.dispose());
    this._ownedGeometries.length = 0;
  }

  /** Axis-aligned world bounding box of all shapes, as {min:[x,y,z], max:[x,y,z]}. */
  getBounds() {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const c of this.getColliders()) {
      let pts;
      if (c.type === 'convex') pts = c.points;
      else {
        // Conservative: use bounding sphere of the shape's extents.
        const r = c.radius !== undefined
          ? Math.hypot(c.radius, (c.height || 0) / 2)
          : Math.hypot(...c.size) / 2;
        pts = [[c.position[0] - r, c.position[1] - r, c.position[2] - r],
               [c.position[0] + r, c.position[1] + r, c.position[2] + r]];
      }
      for (const pt of pts) for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], pt[i]); max[i] = Math.max(max[i], pt[i]);
      }
    }
    return { min, max };
  }
}
