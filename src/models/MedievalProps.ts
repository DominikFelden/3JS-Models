import { IcosahedronGeometry, LatheGeometry, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three';
import { MergeBuilder, WorldModel, material, shared } from '../WorldModel.ts';
import { beam, block, cylinder, dimension, prism, solid } from './medievalParts.ts';
import type { MedievalOptions, XYZ } from './medievalParts.ts';

const iron = () => material(0x403833, true);
const sphere = () => shared('medieval:sphere', () => new SphereGeometry(1, 10, 6));
const facet = () => shared('medieval:facet', () => new IcosahedronGeometry(1));
const lathe = (profile: [number, number][]) => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 12);
const glow = () => shared('medieval:glow', () => new MeshStandardMaterial({
  color: 0xe4a24e, emissive: 0xb94f12, emissiveIntensity: 0.8, flatShading: true, roughness: 1,
}));

export class BlacksmithForge extends WorldModel {
  constructor(options: MedievalOptions & { lit?: boolean } = {}) {
    super('BlacksmithForge', options);
    const width = this.rand(1.7, 2.25), depth = this.rand(1.2, 1.5), b = new MergeBuilder();
    const stone = this.surface('stone'), brick = this.surface('brick');
    solid(this, b, stone, [0, 0.41, 0], [width, 0.82, depth], 'base');
    solid(this, b, brick, [0, 0.88, 0], [width + 0.14, 0.12, depth + 0.14], 'hearth');
    solid(this, b, brick, [0, 1.48, -depth * 0.36], [width * 0.9, 1.1, depth * 0.27], 'fireback', 0.83);
    for (const side of [-1, 1]) block(b, brick, [side * width * 0.43, 1.03, depth * 0.04], [0.19, 0.18, depth * 0.73]);
    block(b, iron(), [0, 0.955, depth * 0.04], [width * 0.7, 0.04, depth * 0.66]);
    const hood = shared('medieval:forge-hood', () => prism([[-0.5, 0], [0.5, 0], [0.19, 1], [-0.19, 1]]));
    b.add(hood, stone, { position: [0, 1.98, -depth * 0.12], scale: [width * 0.95, 0.5, depth * 0.73], uv: 'face' });
    solid(this, b, brick, [0, 2.84, -depth * 0.25], [width * 0.35, 0.74, depth * 0.41], 'chimney');
    for (let i = 0; i < 13; i++) {
      const position = [this.rand(-width * 0.3, width * 0.3), this.rand(0.98, 1.018), this.rand(-depth * 0.22, depth * 0.34)];
      const hot = options.lit !== false && i % 3 === 0;
      b.add(facet(), hot ? glow() : iron(), { position, scale: [this.rand(0.08, 0.16), 0.055, this.rand(0.08, 0.14)] });
    }
    b.build(this);
  }
}

export class BreadOven extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('BreadOven', options);
    const radius = this.rand(0.67, 0.92), base = this.rand(0.69, 0.88), height = radius * 0.92;
    const b = new MergeBuilder(), stone = this.surface('stone'), clay = this.surface('plaster', 0xb77a58);
    solid(this, b, stone, [0, base / 2, 0], [radius * 1.93, base, radius * 2.1], 'base');
    const dome = shared('medieval:oven-dome', () => new SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2));
    b.add(dome, clay, { position: [0, base, -radius * 0.08], scale: [radius, height, radius], uv: 'face', tint: this.rand(0.85, 1.1) });
    this.addShape('box', { size: [radius * 2, height, radius * 2] }, [0, base + height / 2, -radius * 0.08], null, 'dome');
    const doorway = shared('medieval:oven-doorway', () => prism([[-0.5, 0], [0.5, 0], [0.5, 0.55], [0.35, 0.86], [0, 1], [-0.35, 0.86], [-0.5, 0.55]]));
    b.add(doorway, clay, { position: [0, base, radius * 0.69], scale: [radius * 1.07, height * 0.79, radius * 0.63], uv: 'face', tint: 0.83 });
    b.add(doorway, material(0x322622, true), { position: [0, base + 0.04, radius * 1.008], scale: [radius * 0.77, height * 0.55, 0.025] });
    block(b, stone, [0, base, radius * 0.85], [radius * 1.1, 0.1, radius * 0.52]);
    b.build(this);
  }
}

export class GrainSack extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('GrainSack', options);
    const r = this.rand(0.27, 0.38), h = this.rand(0.49, 0.72), b = new MergeBuilder();
    const cloth = this.surface('cloth', 0xc3a17c);
    const sack = shared('medieval:sack', () => lathe([[0, 0], [0.73, 0], [1, 0.19], [0.94, 0.56], [0.63, 0.79], [0.29, 0.87], [0.36, 0.96], [0.27, 1], [0, 0.98]]));
    const yaw = this.rand(0, Math.PI * 2);
    b.add(sack, cloth, { scale: [r, h, r * 0.86], yaw, uv: 'native', tint: this.rand(0.8, 1.12) });
    b.add(cylinder(), material(0x796044, true), { position: [0, h * 0.875, 0], scale: [r * 0.35, 0.034, r * 0.31], yaw });
    this.addShape('cylinder', { radius: r, height: h }, [0, h / 2, 0], null, 'sack');
    b.build(this);
  }
}

export class Haystack extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('Haystack', options);
    const r = this.rand(0.72, 1.03), h = this.rand(1.05, 1.57), b = new MergeBuilder();
    const straw = this.surface('grass', 0xc5a05c);
    const pile = shared('medieval:haystack', () => lathe([[0, 0], [0.86, 0], [1, 0.18], [0.92, 0.49], [0.64, 0.73], [0.28, 0.91], [0, 1]]));
    b.add(pile, straw, { scale: [r, h, r * 0.87], yaw: this.rand(0, Math.PI), uv: 'face', tint: this.rand(0.87, 1.1) });
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI * 2 / 9;
      const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.84;
      beam(b, straw, [x * 0.92, h * 0.08, z * 0.92], [x * 0.77, h * this.rand(0.51, 0.64), z * 0.77], 0.15, 0.08, this.rand(0.79, 1.09));
    }
    this.addShape('cylinder', { radius: r, height: h * 0.67 }, [0, h * 0.335, 0], null, 'hay');
    b.build(this);
  }
}

export class FlowerPlanter extends WorldModel {
  constructor(options: MedievalOptions & { flowers?: number } = {}) {
    super('FlowerPlanter', options);
    const w = this.rand(1.06, 1.42), d = this.rand(0.42, 0.58), h = 0.37, b = new MergeBuilder();
    const wood = this.surface('planks'), soil = material(0x554133, true), base = 0.11;
    solid(this, b, wood, [0, base / 2, 0], [w, base, d], 'base');
    for (const side of [-1, 1]) {
      solid(this, b, wood, [0, (base + h) / 2, side * (d / 2 - 0.045)], [w, h - base, 0.09], 'rim');
      solid(this, b, wood, [side * (w / 2 - 0.045), (base + h) / 2, 0], [0.09, h - base, d - 0.18], 'rim');
    }
    block(b, soil, [0, 0.25, 0], [w - 0.17, 0.12, d - 0.17]);
    const stem = material(0x547445, true), palette = [0xe8c268, 0xdb855f, 0xa977ad, 0xede0b4];
    const petals = material(palette[Math.floor(this.rand(0, palette.length))], true);
    const count = WorldModel.clampInt(options.flowers, 3, 10, 7);
    for (let i = 0; i < count; i++) {
      const x = ((i + 0.5) / count - 0.5) * (w - 0.22), z = this.rand(-d * 0.24, d * 0.24);
      const end: XYZ = [x + this.rand(-0.06, 0.06), this.rand(0.47, 0.72), z + this.rand(-0.05, 0.05)];
      beam(b, stem, [x, 0.3, z], end, 0.024);
      b.add(facet(), stem, { position: [x + 0.06, end[1] - 0.12, z], scale: [0.095, 0.034, 0.047], yaw: i });
      b.add(facet(), petals, { position: end, scale: [0.075, 0.052, 0.075], yaw: i });
    }
    b.build(this);
  }
}

export class QuenchBarrel extends WorldModel {
  constructor(options: MedievalOptions & { filled?: boolean } = {}) {
    super('QuenchBarrel', options);
    const r = this.rand(0.34, 0.46), h = this.rand(0.68, 0.89), b = new MergeBuilder();
    const wood = this.surface('planks');
    const shell = shared('medieval:open-barrel', () => lathe([[0, 0], [0.84, 0], [1, 0.45], [0.87, 1], [0.72, 1], [0.83, 0.45], [0.72, 0.11], [0, 0.11]]));
    b.add(shell, wood, { scale: [r, h, r], uv: 'native', tint: this.rand(0.82, 1.09) });
    const band = shared('medieval:barrel-band', () => lathe([[0.90, 0], [1, 0], [1, 1], [0.90, 1]]));
    for (const [y, taper] of [[0.16, 0.93], [0.78, 0.96]]) {
      b.add(band, iron(), { position: [0, h * y, 0], scale: [r * taper + 0.023, 0.065, r * taper + 0.023] });
    }
    if (options.filled !== false) b.add(cylinder(), this.surface('water'), { position: [0, h * 0.81, 0], scale: [r * 0.78, 0.028, r * 0.78], uv: 'face' });
    this.addShape('cylinder', { radius: r, height: h }, [0, h / 2, 0], null, 'barrel');
    b.build(this);
  }
}

export class WaterTrough extends WorldModel {
  constructor(options: MedievalOptions & { length?: number; filled?: boolean } = {}) {
    super('WaterTrough', options);
    const l = dimension(options.length, 1.8, 1, 3.5) * this.rand(0.91, 1.07), w = this.rand(0.57, 0.74), h = 0.48;
    const b = new MergeBuilder(), wood = this.surface('planks'), stone = this.surface('stone');
    for (const side of [-1, 1]) {
      solid(this, b, stone, [side * l * 0.32, 0.085, 0], [0.21, 0.17, w + 0.13], 'foot');
      solid(this, b, wood, [side * (l / 2 - 0.048), h / 2 + 0.076, 0], [0.096, h - 0.15, w], 'end');
      solid(this, b, wood, [0, h / 2 + 0.076, side * (w / 2 - 0.05)], [l - 0.192, h - 0.15, 0.1], 'side');
    }
    solid(this, b, wood, [0, 0.2, 0], [l, 0.09, w], 'bottom');
    if (options.filled !== false) block(b, this.surface('water'), [0, h - 0.12, 0], [l - 0.186, 0.015, w - 0.195]);
    b.build(this);
  }
}

export class Wheelbarrow extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('Wheelbarrow', options);
    const w = this.rand(0.57, 0.72), length = this.rand(0.83, 1.05), r = this.rand(0.17, 0.23);
    const b = new MergeBuilder(), wood = this.surface('planks'), z = length / 2 + 0.21;
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.15);
    solid(this, b, wood, [0, 0.35, 0], [w, 0.1, length], 'tray', this.rand(0.83, 1.08), tilt);
    for (const side of [-1, 1]) {
      block(b, wood, [side * (w / 2 + 0.01), 0.49, 0], [0.09, 0.25, length], 1, tilt);
      beam(b, wood, [side * w * 0.28, r, z], [side * w * 0.68, 0.49, -length * 0.92], 0.067);
      solid(this, b, wood, [side * w * 0.36, 0.17, -length * 0.32], [0.082, 0.34, 0.09], 'leg');
    }
    for (const side of [-1, 1]) block(b, wood, [0, 0.49 + side * length * 0.075, side * length / 2], [w, 0.25, 0.09]);
    const axle = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const rim = shared('medieval:wheelbarrow-rim', () => new TorusGeometry(0.85, 0.15, 5, 12).rotateY(Math.PI / 2));
    b.add(rim, iron(), { position: [0, r, z], scale: [r * 0.9, r, r] });
    b.add(cylinder(), wood, { position: [0, r, z], scale: [r * 0.29, w * 0.65, r * 0.29], quaternion: axle, uv: 'cyl' });
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      beam(b, wood, [0, r, z], [0, r + r * Math.cos(a) * 0.87, z + r * Math.sin(a) * 0.87], 0.037);
    }
    this.addShape('cylinder', { radius: r, height: r * 0.28 }, [0, r, z], axle, 'wheel');
    b.build(this);
  }
}

function lantern(b: MergeBuilder, y: number, z: number, lit: boolean) {
  const frame = iron(), width = 0.26, height = 0.31;
  block(b, frame, [0, y - 0.17, z], [width + 0.05, 0.06, width + 0.05]);
  const cap = shared('medieval:lantern-cap', () => lathe([[0.7, 0], [1, 0.14], [0.52, 0.75], [0.22, 1], [0, 1]]));
  b.add(cap, frame, { position: [0, y + 0.145, z], scale: [0.22, 0.15, 0.22], yaw: Math.PI / 4 });
  block(b, lit ? glow() : material(0x645c48, true), [0, y, z], [width, height, width]);
  for (const x of [-width / 2, width / 2]) {
    for (const dz of [-width / 2, width / 2]) block(b, frame, [x, y, z + dz], [0.037, height, 0.037]);
  }
}

export class LampPost extends WorldModel {
  constructor(options: MedievalOptions & { lit?: boolean } = {}) {
    super('LampPost', options);
    const h = this.rand(2.04, 2.52), z = this.rand(0.47, 0.65), b = new MergeBuilder();
    const wood = this.surface('planks', 0x76513a);
    solid(this, b, this.surface('stone'), [0, 0.15, 0], [0.37, 0.3, 0.37], 'foot');
    solid(this, b, wood, [0, h / 2, 0], [0.17, h, 0.18], 'post');
    solid(this, b, wood, [0, h - 0.16, z / 2], [0.11, 0.13, z + 0.2], 'arm');
    beam(b, wood, [0, h - 0.58, 0], [0, h - 0.16, z * 0.82], 0.073);
    lantern(b, h - 0.53, z, options.lit !== false);
    this.addShape('box', { size: [0.31, 0.49, 0.31] }, [0, h - 0.49, z], null, 'lantern');
    b.build(this);
  }
}

/** Place the base against a wall at the desired height; lantern extends toward +Z. */
export class WallSconce extends WorldModel {
  constructor(options: MedievalOptions & { lit?: boolean } = {}) {
    super('WallSconce', options);
    const b = new MergeBuilder(), z = this.rand(0.29, 0.42), y = 0.29;
    solid(this, b, this.surface('planks', 0x73513a), [0, 0.29, 0.047], [0.25, 0.51, 0.094], 'plate');
    beam(b, iron(), [0, 0.41, 0.09], [0, 0.68, z], 0.047);
    lantern(b, y, z, options.lit !== false);
    this.addShape('box', { size: [0.31, 0.49, 0.31] }, [0, y + 0.04, z], null, 'lantern');
    b.build(this);
  }
}

/** Farm gate. `open` fixes the panel at 75 degrees rather than animating it. */
export class WoodenGate extends WorldModel {
  constructor(options: MedievalOptions & { width?: number; open?: boolean } = {}) {
    super('WoodenGate', options);
    const w = dimension(options.width, 2.15, 1.2, 3.4), h = this.rand(1.04, 1.29);
    const b = new MergeBuilder(), wood = this.surface('planks'), trim = this.surface('planks', 0x755539);
    for (const x of [-w / 2, w / 2]) {
      solid(this, b, trim, [x, h / 2, 0], [0.19, h, 0.19], 'post');
      block(b, trim, [x, h + 0.04, 0], [0.23, 0.08, 0.23]);
    }
    const yaw = options.open ? -Math.PI * 5 / 12 : 0;
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
    const panelWidth = w - 0.27;
    const place = (x: number, y: number, z = 0): XYZ => [
      -w / 2 + 0.135 + x * Math.cos(yaw) + z * Math.sin(yaw), y, -x * Math.sin(yaw) + z * Math.cos(yaw),
    ];
    for (const y of [0.25, h * 0.54, h - 0.17]) solid(this, b, wood, place(panelWidth / 2, y), [panelWidth, 0.11, 0.09], 'rail', this.rand(0.82, 1.09), rotation);
    beam(b, wood, place(0.07, 0.25), place(panelWidth - 0.07, h - 0.17), 0.088);
    for (const x of [0.07, panelWidth - 0.07]) block(b, trim, place(x, h / 2), [0.12, h - 0.23, 0.1], 1, rotation);
    for (const y of [0.25, h - 0.17]) block(b, iron(), place(0.095, y, 0.058), [0.18, 0.067, 0.04], 1, rotation);
    b.build(this);
  }
}

export class WheatPatch extends WorldModel {
  constructor(options: MedievalOptions & { stalks?: number } = {}) {
    super('WheatPatch', options);
    const b = new MergeBuilder(), grass = material(0xa58c4d, true), grain = material(0xd0ad62, true);
    const count = WorldModel.clampInt(options.stalks, 4, 24, 12), width = this.rand(0.61, 0.85);
    for (let i = 0; i < count; i++) {
      const a = i * 2.399963, r = width * Math.sqrt((i + 0.5) / count) * 0.5;
      const x = r * Math.sin(a), z = r * Math.cos(a), h = this.rand(0.43, 0.69);
      const top: XYZ = [x * 1.19, h, z * 1.19];
      beam(b, grass, [x, 0.007, z], top, 0.016);
      b.add(facet(), grain, { position: top, scale: [0.043, 0.082, 0.041], yaw: a });
      beam(b, grain, top, [x * 1.26, h + 0.12, z * 1.26], 0.009);
    }
    this.addShape('cylinder', { radius: width * 0.62, height: 0.75 }, [0, 0.375, 0], null, 'crop');
    b.build(this);
  }
}

export const VILLAGE_GROUND_SURFACES = ['dirt', 'grass', 'cobble'] as const;
export class VillageGroundTile extends WorldModel {
  constructor(options: MedievalOptions & { width?: number; surface?: typeof VILLAGE_GROUND_SURFACES[number] } = {}) {
    super('VillageGroundTile', options);
    const width = dimension(options.width, 2, 0.75, 5), b = new MergeBuilder();
    const surface = options.surface === 'grass' || options.surface === 'cobble' ? options.surface : 'dirt';
    const top = surface === 'dirt' ? this.surface('grass', 0x957556) : this.surface(surface);
    const side = this.surface('rock', 0x8c705d);
    solid(this, b, side, [0, 0.07, 0], [width, 0.14, width], 'tile', this.rand(0.87, 1.1));
    solid(this, b, top, [0, 0.15, 0], [width, 0.02, width], 'surface', this.rand(0.84, 1.08));
    if (surface === 'cobble') {
      for (let i = 0; i < 7; i++) {
        const x = this.rand(-0.34, 0.34) * width, z = this.rand(-0.34, 0.34) * width;
        b.add(sphere(), top, { position: [x, 0.16, z], scale: [width * 0.07, 0.021, width * 0.046], uv: 'face', yaw: this.rand(0, Math.PI), tint: this.rand(0.82, 1.17) });
      }
    }
    b.build(this);
  }
}
