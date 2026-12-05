import { BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, ExtrudeGeometry, Shape, Vector2 } from 'three';
import { Vector3, Quaternion } from 'three';
import type { Material } from 'three';
import { solid } from './medievalParts.ts';
import type { MedievalOptions, XYZ } from './medievalParts.ts';

const up = () => new Vector3(0, 1, 0);
import { WorldModel, MergeBuilder, shared, material } from '../WorldModel.ts';

/**
 * Small building / plant parts. Each is a standalone WorldModel (so it can be
 * inspected in the viewer) that sits on y = 0, centred on x/z, and can also be
 * used as a building block of bigger models. All options are optional.
 * Stone, brick, plaster, planks and shingles wear pooled hand-drawn textures that
 * the seed picks (`textures: {kind: 0..4}` pins one).
 */

/** Texture kinds a `Wall` can be made of. */
const WALL_SURFACES = ['stone', 'brick', 'cobble', 'plaster', 'planks', 'mossy'];

const box = () => shared('part:box', () => new BoxGeometry(1, 1, 1));
const cyl = () => shared('part:cyl', () => new CylinderGeometry(1, 1, 1, 12));
const cone = () => shared('part:cone', () => new ConeGeometry(1, 1, 8));
const ball = () => shared('part:ball', () => new SphereGeometry(1, 8, 6));
/** Triangular prism along Z (gable roof): base width 1, apex height 1, length 1, base on y = 0. */
const prism = () => shared('part:prism', () => {
  const g = new ExtrudeGeometry(new Shape([new Vector2(-0.5, 0), new Vector2(0.5, 0), new Vector2(0, 1)]), { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  g.computeVertexNormals();
  return g;
});

/** Straight stone/brick/plaster wall segment with a coping stone on top. `surface`: stone, brick, cobble, plaster, planks or mossy. */
export class Wall extends WorldModel {
  constructor({ width = 4, height = 2.5, depth = 0.4, surface = 'stone', ...o }: any = {}) {
    super('Wall', o);
    const b = new MergeBuilder();
    const m = this.surface(WALL_SURFACES.includes(surface) ? surface : 'stone');
    b.add(box(), m, { position: [0, height / 2, 0], scale: [width, height, depth], tint: this.rand(0.92, 1.05) });
    b.add(box(), this.surface('stone'), { position: [0, height + 0.05, 0], scale: [width + 0.1, 0.1, depth + 0.1] });
    b.build(this);
    this.addShape('box', { size: [width, height, depth] }, [0, height / 2, 0], null, 'wall');
  }
}

/** Planked door with iron straps, in a wall panel. */
export class Door extends WorldModel {
  constructor({ width = 0.9, height = 1.7, arched = false, ...o }: any = {}) {
    super('Door', o);
    const b = new MergeBuilder();
    const w = width + 1.2, h = height + 0.7;
    b.add(box(), this.surface('plaster'), { position: [0, h / 2, 0], scale: [w, h, 0.3] });
    this.addDoor(b, [0, 0, 0.15], 0, width, height, { arched });
    b.build(this);
    this.addShape('box', { size: [w, h, 0.3] }, [0, h / 2, 0], null, 'wall');
  }
}

/** Framed window with glass, sill and optional shutters, in a wall panel. */
export class Window extends WorldModel {
  constructor({ width = 0.8, height = 1.1, arched = false, shutters = true, ...o }: any = {}) {
    super('Window', o);
    const b = new MergeBuilder();
    const w = width + 1.2, h = height + 1.2;
    b.add(box(), this.surface('plaster'), { position: [0, h / 2, 0], scale: [w, h, 0.3] });
    this.addWindow(b, [0, h / 2, 0.15], 0, width, height, { arched, shutters: shutters ? 0x4f6b4a : null });
    b.build(this);
    this.addShape('box', { size: [w, h, 0.3] }, [0, h / 2, 0], null, 'wall');
  }
}

/** Tall glass door that leads out to a balcony, in a wall panel. */
export class GlassDoor extends WorldModel {
  constructor({ width = 0.7, height = 1.5, ...o }: any = {}) {
    super('Glass Door', o);
    const b = new MergeBuilder();
    const w = width + 1.6, h = height + 0.8;
    b.add(box(), this.surface('plaster'), { position: [0, h / 2, 0], scale: [w, h, 0.3] });
    this.addWindow(b, [0, 0.05 + height / 2, 0.15], 0, width, height, { glassDoor: true });
    b.build(this);
    this.addShape('box', { size: [w, h, 0.3] }, [0, h / 2, 0], null, 'wall');
  }
}

/** Round pillar with base, shaft and capital. */
export class Column extends WorldModel {
  constructor({ height = 3, radius = 0.3, ...o }: any = {}) {
    super('Column', o);
    const b = new MergeBuilder();
    const stone = this.surface('plaster');
    b.add(box(), stone, { position: [0, 0.1, 0], scale: [radius * 3, 0.2, radius * 3] });
    b.add(cyl(), stone, { position: [0, 0.2 + (height - 0.5) / 2, 0], scale: [radius, height - 0.5, radius], uv: 'cyl' });
    b.add(cyl(), stone, { position: [0, 0.25, 0], scale: [radius * 1.3, 0.1, radius * 1.3], uv: 'cyl' });
    b.add(box(), stone, { position: [0, height - 0.15, 0], scale: [radius * 3, 0.3, radius * 3] });
    b.build(this);
    this.addShape('cylinder', { radius, height }, [0, height / 2, 0], null, 'column');
  }
}

/** Roof. `type`: 'gable' | 'hip' (pyramid) | 'flat'. Sits on a footprint of width x depth. */
export class Roof extends WorldModel {
  constructor({ type = 'gable', width = 5, depth = 4, height = 1.8, ...o }: any = {}) {
    super('Roof', o);
    const b = new MergeBuilder();
    const tiles = this.surface('shingle');
    if (type === 'hip') {
      const g = shared('part:pyramid', () => { const c = new ConeGeometry(0.7071, 1, 4); c.rotateY(Math.PI / 4); return c; });
      b.add(g, tiles, { position: [0, height / 2, 0], scale: [width * 1.1, height, depth * 1.1] });
    } else if (type === 'flat') {
      b.add(box(), tiles, { position: [0, 0.15, 0], scale: [width, 0.3, depth] });
      this.addShape('box', { size: [width, 0.3, depth] }, [0, 0.15, 0], null, 'roof');
      for (const [sx, sz, w, d] of [[0, 1, width, 0.15], [0, -1, width, 0.15], [1, 0, 0.15, depth], [-1, 0, 0.15, depth]]) {
        const position = [sx * width / 2, 0.45, sz * depth / 2], size = [w, 0.3, d];
        b.add(box(), this.surface('stone'), { position, scale: size });
        this.addShape('box', { size }, position, null, 'parapet');
      }
    } else {
      b.add(prism(), tiles, { position: [0, 0, 0], scale: [width * 1.1, height, depth * 1.1] });
    }
    b.build(this);
    if (type !== 'flat') {
      const x = width * 0.55, z = depth * 0.55;
      const points = [[-x, 0, -z], [-x, 0, z], [x, 0, -z], [x, 0, z]];
      if (type === 'hip') points.push([0, height, 0]);
      else points.push([0, height, -z], [0, height, z]);
      this.addShape('convex', { points }, [0, 0, 0], null, 'roof');
    }
  }
}

/** Brick chimney with a cap and a flue opening. */
export class Chimney extends WorldModel {
  constructor({ height = 2.2, width = 0.7, ...o }: any = {}) {
    super('Chimney', o);
    const b = new MergeBuilder();
    b.add(box(), this.surface('brick'), { position: [0, height / 2, 0], scale: [width, height, width] });
    const stone = this.surface('stone');
    b.add(box(), stone, { position: [0, height + 0.06, 0], scale: [width + 0.2, 0.12, width + 0.2] });
    b.add(box(), material(0x1c1a19, true), { position: [0, height + 0.125, 0], scale: [width * 0.55, 0.02, width * 0.55] });
    b.build(this);
    this.addShape('box', { size: [width, height, width] }, [0, height / 2, 0], null, 'chimney');
    this.addShape('box', { size: [width + 0.2, 0.12, width + 0.2] }, [0, height + 0.06, 0], null, 'cap');
  }
}

export interface StairsOptions extends MedievalOptions {
  steps?: number;
  width?: number;
  rise?: number;
  run?: number;
  material?: 'wood' | 'stone';
  railing?: boolean;
  railingMaterial?: 'wood' | 'stone';
}

/** Straight flight rising towards -Z, with masonry or open timber steps and optional side railings. */
export class Stairs extends WorldModel {
  constructor({
    steps = 7, width = 1.4, rise = 0.2, run = 0.35,
    material: stepMaterial = 'stone', railing = false, railingMaterial = 'wood', ...o
  }: StairsOptions = {}) {
    super('Stairs', o);
    if (!Number.isSafeInteger(steps) || steps < 1) throw new RangeError('Stairs steps must be a positive integer');
    for (const [name, value] of Object.entries({ width, rise, run })) {
      if (!Number.isFinite(value) || value <= 0) throw new RangeError(`Stairs ${name} must be positive and finite`);
    }
    if (stepMaterial !== 'wood' && stepMaterial !== 'stone') throw new RangeError('Stairs material must be wood or stone');
    if (railingMaterial !== 'wood' && railingMaterial !== 'stone') throw new RangeError('Stairs railingMaterial must be wood or stone');
    if (typeof railing !== 'boolean') throw new TypeError('Stairs railing must be a boolean');
    const b = new MergeBuilder();
    const surface = this.surface(stepMaterial === 'wood' ? 'planks' : 'stone');
    const treadThickness = Math.min(0.06, rise * 0.3);
    const timberWidth = Math.min(this.detailRand(0.1, 0.14), width * 0.12, rise * 0.45, run * 0.35);
    const sideX = width / 2 + timberWidth / 2;
    const addPart = (mat: Material, position: XYZ, size: XYZ, tag: string, quaternion?: Quaternion) =>
      solid(this, b, mat, position, size, tag, this.detailRand(0.9, 1.05), quaternion);
    const addBeam = (mat: Material, from: XYZ, to: XYZ, thickness: number, depth: number, tag: string) => {
      const start = new Vector3(...from), end = new Vector3(...to);
      const direction = end.clone().sub(start);
      const length = direction.length();
      const quaternion = new Quaternion().setFromUnitVectors(up(), direction.normalize());
      addPart(mat, start.add(end).multiplyScalar(0.5).toArray(), [thickness, length, depth], tag, quaternion);
    };
    for (let i = 0; i < steps; i++) {
      const h = rise * (i + 1);
      const thickness = stepMaterial === 'wood' ? treadThickness : h;
      const position = [0, h - thickness / 2, -i * run], size = [width, thickness, run];
      b.add(box(), surface, { position, scale: size, tint: this.rand(0.93, 1.05) });
      this.addShape('box', { size }, position, null, 'stairs');
    }
    if (stepMaterial === 'wood') {
      const firstY = rise - treadThickness / 2;
      const lastY = steps * rise - treadThickness / 2;
      const lastZ = -(steps - 1) * run;
      for (const x of [-sideX, sideX]) {
        if (steps === 1) {
          addPart(surface, [x, firstY, 0], [timberWidth, timberWidth, run], 'stringer');
        } else {
          addBeam(surface, [x, firstY, 0], [x, lastY, lastZ], timberWidth, timberWidth, 'stringer');
        }
        for (const i of steps === 1 ? [0] : [0, steps - 1]) {
          const height = (i + 1) * rise - treadThickness;
          addPart(surface, [x, height / 2, -i * run], [timberWidth, height, timberWidth], 'leg');
        }
      }
      if (steps > 1) {
        for (const side of [-1, 1]) {
          addBeam(surface, [side * sideX, timberWidth / 2, lastZ],
            [-side * sideX, lastY - timberWidth / 2, lastZ], timberWidth * 0.6, timberWidth * 0.6, 'brace');
        }
      }
    }
    if (railing) {
      const railSurface = this.surface(railingMaterial === 'wood' ? 'planks' : 'stone');
      const railHeight = 0.9;
      const postWidth = Math.min(railingMaterial === 'wood' ? 0.09 : 0.16, width * 0.15, run * 0.5);
      const railWidth = postWidth * 0.75;
      const railX = stepMaterial === 'wood' ? sideX : width / 2 - postWidth / 2;
      // Post spacing stays bounded even on long flights; both landings remain open.
      const postIntervals = Math.max(1, Math.min(steps - 1, Math.ceil((steps - 1) * run / 0.7)));
      for (const x of [-railX, railX]) {
        for (let i = 0; i <= postIntervals; i++) {
          if (steps === 1 && i > 0) continue;
          const step = Math.round(i * (steps - 1) / postIntervals);
          const base = (step + 1) * rise;
          addPart(railSurface, [x, base + railHeight / 2, -step * run], [postWidth, railHeight, postWidth], 'railing-post');
        }
        for (const height of [railHeight * 0.4, railHeight]) {
          if (steps === 1) {
            addPart(railSurface, [x, rise + height, 0], [railWidth, railWidth, run], 'railing');
          } else {
            addBeam(railSurface, [x, rise + height, 0], [x, steps * rise + height, -(steps - 1) * run],
              railWidth, railWidth, 'railing');
          }
        }
      }
    }
    b.build(this);
  }
}

/** Wooden railing along X with posts, a handrail and balusters. */
export class Railing extends WorldModel {
  constructor({ length = 3, height = 1, ...o }: any = {}) {
    super('Railing', o);
    const b = new MergeBuilder();
    const wood = this.surface('planks');
    for (const x of [-length / 2, length / 2]) b.add(box(), wood, { position: [x, height / 2, 0], scale: [0.12, height, 0.12] });
    b.add(box(), wood, { position: [0, height, 0], scale: [length + 0.12, 0.08, 0.14] });
    b.add(box(), wood, { position: [0, 0.12, 0], scale: [length, 0.06, 0.08] });
    const n = Math.max(1, Math.round(length / 0.2));
    for (let i = 1; i < n; i++) {
      b.add(box(), wood, { position: [-length / 2 + (i * length) / n, height / 2, 0], scale: [0.04, height - 0.1, 0.04], tint: this.rand(0.9, 1.05) });
    }
    b.build(this);
    this.addShape('box', { size: [length + 0.12, height + 0.04, 0.14] }, [0, (height + 0.04) / 2, 0], null, 'railing');
  }
}

/** Balcony: a slab on corbels with a railing on three sides (open towards -Z, the wall side). */
export class Balcony extends WorldModel {
  constructor({ width = 2.4, depth = 1.2, height = 2, ...o }: any = {}) {
    super('Balcony', o);
    const b = new MergeBuilder();
    const stone = this.surface('stone');
    const wood = this.surface('planks');
    b.add(box(), stone, { position: [0, height, depth / 2], scale: [width, 0.15, depth] });
    this.addShape('box', { size: [width, 0.15, depth] }, [0, height, depth / 2], null, 'floor');
    for (const x of [-width * 0.35, width * 0.35]) {
      const position = [x, height - 0.3, depth * 0.35], size = [0.2, 0.45, depth * 0.7];
      b.add(box(), stone, { position, scale: size });
      this.addShape('box', { size }, position, null, 'corbel');
    }
    const wallPosition = [0, height / 2 + 0.6, -0.1], wallSize = [width + 0.6, height + 1.2, 0.2];
    b.add(box(), this.surface('plaster'), { position: wallPosition, scale: wallSize });
    this.addShape('box', { size: wallSize }, wallPosition, null, 'wall');
    const rail = (x, z, len, yaw) => {
      const h = 0.95, base = height + 0.075;
      b.add(box(), wood, { position: [x, base + h, z], scale: [len, 0.07, 0.1], yaw });
      const railHeight = h + 0.035;
      this.addShape('box', { size: [len + 0.1, railHeight, 0.1] }, [x, base + railHeight / 2, z], new Quaternion().setFromAxisAngle(up(), yaw), 'railing');
      const n = Math.max(1, Math.round(len / 0.2));
      for (let i = 0; i <= n; i++) {
        const t = -len / 2 + (i * len) / n;
        b.add(box(), wood, {
          position: [x + Math.cos(yaw) * t, base + h / 2, z - Math.sin(yaw) * t],
          scale: [i % 5 === 0 ? 0.1 : 0.04, h, i % 5 === 0 ? 0.1 : 0.04],
        });
      }
    };
    rail(0, depth - 0.05, width, 0);
    rail(-width / 2 + 0.05, depth / 2, depth, Math.PI / 2);
    rail(width / 2 - 0.05, depth / 2, depth, Math.PI / 2);
    b.build(this);
  }
}

/** A tuft of grass blades. `blades` count. */
export class Grass extends WorldModel {
  constructor({ blades = 14, ...o }: any = {}) {
    super('Grass', o);
    const b = new MergeBuilder();
    const g = shared('part:blade', () => { const c = new ConeGeometry(0.5, 1, 3); c.translate(0, 0.5, 0); return c; });
    const green = material(0x5fa34a, true, true);
    for (let i = 0; i < blades; i++) {
      const a = this.rand(0, Math.PI * 2), r = this.rand(0, 0.18), h = this.rand(0.25, 0.55);
      const k = this.rand(0.8, 1.2);
      b.add(g, green, { position: [Math.cos(a) * r, 0, Math.sin(a) * r], scale: [0.035, h, 0.012], yaw: a, tint: [k * 0.9, k, k * 0.8] });
    }
    b.build(this);
    this.addShape('cylinder', { radius: 0.2, height: 0.5 }, [0, 0.25, 0], null, 'grass');
  }
}

/** Bird's nest: a ring of twigs with eggs. `eggs` count. */
export class BirdsNest extends WorldModel {
  constructor({ eggs = 3, ...o }: any = {}) {
    super('BirdsNest', o);
    const b = new MergeBuilder();
    const twig = material(0x6e5233, true, true), straw = material(0xb89a5a, true, true);
    const up = new Vector3(0, 1, 0);
    // Woven bowl: rings of short twigs, each tilted to follow the bowl wall.
    const layers = 5;
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1), y = 0.015 + t * 0.075, r = 0.075 + 0.075 * Math.sqrt(t);
      const n = 9 + l * 3;
      for (let i = 0; i < n; i++) {
        const a = ((i + this.rand(-0.3, 0.3)) / n) * Math.PI * 2 + l;
        const len = this.rand(0.09, 0.15), lean = this.rand(-0.5, 0.5);
        const tan = new Vector3(-Math.sin(a), lean * 0.4, Math.cos(a)).normalize();
        const q = new Quaternion().setFromUnitVectors(up, tan);
        b.add(cyl(), i % 4 ? twig : straw, {
          position: [Math.cos(a) * r, y + this.rand(-0.008, 0.008), Math.sin(a) * r],
          scale: [0.006, len, 0.006], quaternion: q, tint: this.rand(0.65, 1.2),
        });
      }
    }
    // A few stray twigs poking out of the rim.
    for (let i = 0; i < 6; i++) {
      const a = this.rand(0, Math.PI * 2);
      const dir = new Vector3(Math.cos(a), this.rand(-0.1, 0.5), Math.sin(a)).normalize();
      const q = new Quaternion().setFromUnitVectors(up, dir);
      b.add(cyl(), twig, { position: [Math.cos(a) * 0.15, 0.08, Math.sin(a) * 0.15], scale: [0.005, this.rand(0.06, 0.1), 0.005], quaternion: q, tint: 0.8 });
    }
    // Soft lining and the cup floor.
    b.add(ball(), material(0x5a4228, true), { position: [0, 0.035, 0], scale: [0.1, 0.03, 0.1] });
    b.add(ball(), straw, { position: [0, 0.01, 0], scale: [0.11, 0.02, 0.11], tint: 0.7 });
    const egg = material(0x9fd0d8, true);
    for (let i = 0; i < eggs; i++) {
      const a = (i / eggs) * Math.PI * 2 + 0.4, rr = eggs > 1 ? 0.03 : 0;
      const q = new Quaternion().setFromAxisAngle(new Vector3(Math.sin(a), 0, -Math.cos(a)), 1.2);
      b.add(ball(), egg, {
        position: [Math.cos(a) * rr, 0.07, Math.sin(a) * rr], scale: [0.022, 0.03, 0.022], quaternion: q,
        tint: (x, y, z) => (Math.sin(x * 900) * Math.sin(y * 700 + z * 800) > 0.85 ? 0.45 : 1),
      });
    }
    b.build(this);
    this.addShape('sphere', { radius: 0.18 }, [0, 0.08, 0], null, 'nest');
  }
}

/** Flower: stem, leaves and a ring of petals around a centre. `petals` count. */
export class Flower extends WorldModel {
  declare seed: any;
  constructor({ petals = 8, height = 0.5, color = null, ...o }: any = {}) {
    super('Flower', o);
    const colour = color ?? [0xe8453c, 0xf2d13a, 0xd96bd0, 0xf5f5f0, 0x6b8cf0][this.seed % 5];
    const b = new MergeBuilder();
    const green = material(0x4c8f3a, true, true);
    b.add(cyl(), green, { position: [0, height / 2, 0], scale: [0.01, height, 0.01], tint: (x, y) => 0.8 + 0.3 * (y / height) });
    for (let i = 0; i < 2; i++) {
      const a = i * Math.PI + 0.6, y = height * (0.25 + i * 0.15);
      const q = new Quaternion().setFromAxisAngle(up(), -a).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.45));
      b.add(ball(), green, { position: [Math.cos(a) * 0.055, y + 0.02, Math.sin(a) * 0.055], scale: [0.065, 0.008, 0.022], quaternion: q, tint: 0.9 });
    }
    b.add(ball(), green, { position: [0, height - 0.012, 0], scale: [0.025, 0.02, 0.025] }); // sepal cup
    const petal = material(colour, true);
    // Two layers of petals, cupped upward, the inner ring smaller and tilted more.
    for (const [layer, r, len, tilt, k] of [[0, 0.065, 0.06, 0.3, 1], [1, 0.04, 0.042, 0.7, 0.5]]) {
      for (let i = 0; i < petals; i++) {
        const a = ((i + k) / petals) * Math.PI * 2;
        const q = new Quaternion().setFromAxisAngle(up(), -a).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), tilt));
        b.add(ball(), petal, {
          position: [Math.cos(a) * r, height + 0.005 + layer * 0.012 + Math.sin(tilt) * r * 0.5, Math.sin(a) * r], scale: [len, 0.008, 0.024], quaternion: q,
          tint: (x, y, z) => 0.8 + 0.35 * Math.min(1, Math.hypot(x, z) / 0.12),
        });
      }
    }
    b.add(ball(), material(0xe0a21b, true), { position: [0, height + 0.02, 0], scale: [0.026, 0.02, 0.026] });
    b.build(this);
    this.addShape('cylinder', { radius: 0.1, height }, [0, height / 2, 0], null, 'flower');
  }
}
