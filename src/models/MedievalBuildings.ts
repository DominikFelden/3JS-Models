import { Quaternion, Vector3 } from 'three';
import { MergeBuilder, WorldModel, material, shared } from '../WorldModel.ts';
import { beam, block, cylinder, dimension, gableRoof, prism, roofEdge, solid } from './medievalParts.ts';
import type { MedievalOptions, XYZ } from './medievalParts.ts';

export class ThatchedCottage extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('ThatchedCottage', options);
    const width = this.rand(3.2, 4), depth = this.rand(3.5, 4.5), eave = this.rand(2, 2.4), rise = this.rand(1.4, 1.8);
    const b = new MergeBuilder();
    const wood = this.surface('planks', 0x684732), plaster = this.surface('plaster');
    const straw = this.surface('grass', 0xb48b4b), stone = this.surface('stone');
    solid(this, b, stone, [0, 0.13, 0], [width + 0.08, 0.26, depth + 0.08], 'foundation');
    solid(this, b, plaster, [0, (eave + 0.26) / 2, 0], [width, eave - 0.26, depth], 'body');
    for (const x of [-width / 2, width / 2]) {
      for (const z of [-depth / 2, depth / 2]) block(b, wood, [x, (eave + 0.26) / 2, z], [0.14, eave - 0.26, 0.14]);
    }
    block(b, wood, [0, eave - 0.08, 0], [width + 0.14, 0.18, depth + 0.12]);
    gableRoof(this, b, straw, 0, eave, 0, width + 0.72, rise, depth + 0.68, this.rand(0.85, 1.1));
    const eaveLength = depth + 0.68;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        const z = ((i + 0.5) / 10 - 0.5) * eaveLength;
        const x = side * (width + 0.65) / 2;
        beam(b, straw, [x, eave + this.rand(-0.09, 0.04), z], [x * 0.68, eave + rise * 0.34, z],
          eaveLength / 10, eaveLength / 10, this.rand(0.73, 1.03));
      }
    }
    const chimneyHeight = rise + 0.4;
    solid(this, b, this.surface('brick'), [width * 0.25, eave + chimneyHeight / 2, -depth * 0.24],
      [0.46, chimneyHeight, 0.51], 'chimney');
    block(b, stone, [width * 0.25, eave + chimneyHeight, -depth * 0.24], [0.57, 0.13, 0.62]);
    this.addDoor(b, [-width * 0.2, 0, depth / 2], 0, 0.83, 1.56);
    this.addWindow(b, [width * 0.23, 1.14, depth / 2], 0, 0.54, 0.63, { shutters: 0x626947 });
    this.addWindow(b, [-width / 2, 1.14, 0], -Math.PI / 2, 0.54, 0.63);
    b.build(this);
  }
}

export class TimberBarn extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('TimberBarn', options);
    const width = this.rand(4.5, 5.3), depth = this.rand(5.5, 6.7), height = this.rand(2.7, 3.2), rise = this.rand(1.7, 2.3);
    const b = new MergeBuilder();
    const timber = this.surface('planks'), frame = this.surface('planks', 0x58402c);
    solid(this, b, this.surface('stone'), [0, 0.18, 0], [width + 0.1, 0.36, depth + 0.12], 'foundation');
    solid(this, b, timber, [0, (height + 0.36) / 2, 0], [width, height - 0.36, depth], 'body', this.rand(0.84, 1.04));
    gableRoof(this, b, this.surface('shingle'), 0, height, 0, width + 0.55, rise, depth + 0.6);
    roofEdge(b, frame, height, width + 0.55, rise, depth + 0.61, 0.14);
    for (const x of [-width / 2, width / 2]) {
      for (const z of [-depth / 2, 0, depth / 2]) block(b, frame, [x, height / 2, z], [0.19, height, 0.18]);
    }
    const front = depth / 2 + 0.11, panel = width * 0.23, doorHeight = height * 0.76;
    for (const side of [-1, 1]) {
      const x = side * (panel / 2 + 0.02);
      block(b, frame, [x, doorHeight / 2 + 0.14, front], [panel, doorHeight, 0.16]);
      for (const y of [0.34, doorHeight - 0.06]) block(b, timber, [x, y, front + 0.1], [panel, 0.14, 0.1]);
      beam(b, timber, [side * 0.1, 0.34, front + 0.1], [side * (panel - 0.08), doorHeight - 0.06, front + 0.1], 0.12);
      block(b, material(0x302a25, true), [side * 0.15, doorHeight * 0.56, front + 0.11], [0.09, 0.15, 0.08]);
    }
    this.addWindow(b, [0, height + rise * 0.28, (depth + 0.6) / 2], 0, 0.47, 0.54);
    b.build(this);
  }
}

export class StiltedGranary extends WorldModel {
  constructor(options: MedievalOptions & { clearance?: number } = {}) {
    super('StiltedGranary', options);
    const width = this.rand(2.3, 2.8), depth = this.rand(2.6, 3.2);
    const floor = dimension(options.clearance, 0.9, 0.55, 1.4), height = this.rand(1.45, 1.85);
    const b = new MergeBuilder();
    const wood = this.surface('planks'), trim = this.surface('planks', 0x654730), stone = this.surface('stone');
    for (const x of [-width * 0.37, width * 0.37]) {
      for (const z of [-depth * 0.35, depth * 0.35]) {
        solid(this, b, stone, [x, 0.12, z], [0.43, 0.24, 0.43], 'footing');
        solid(this, b, trim, [x, (floor + 0.24) / 2, z], [0.21, floor - 0.24, 0.21], 'stilt');
        block(b, stone, [x, floor - 0.08, z], [0.4, 0.12, 0.4]);
      }
    }
    solid(this, b, wood, [0, floor + height / 2, 0], [width, height, depth], 'storehouse');
    block(b, trim, [0, floor, 0], [width + 0.17, 0.18, depth + 0.22]);
    gableRoof(this, b, this.surface('shingle'), 0, floor + height, 0, width + 0.4, this.rand(0.65, 1.0), depth + 0.44);
    this.addDoor(b, [0, floor + 0.04, depth / 2], 0, 0.68, 1.14);
    const bottom = depth / 2 + floor * 0.75;
    for (const x of [-0.38, 0.38]) beam(b, trim, [x, 0.04, bottom], [x, floor + 0.12, depth / 2 + 0.11], 0.1);
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      solid(this, b, wood, [0, (floor + 0.08) * t + 0.04, bottom + (depth / 2 + 0.11 - bottom) * t],
        [0.77, 0.08, 0.17], 'rung');
    }
    b.build(this);
  }
}

export class StoneChapel extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('StoneChapel', options);
    const width = this.rand(3.4, 4.1), depth = this.rand(5, 6), height = this.rand(2.65, 3.25);
    const b = new MergeBuilder();
    const stone = this.surface('stone'), roof = this.surface('shingle', 0x768086);
    solid(this, b, stone, [0, height / 2, 0], [width, height, depth], 'nave');
    gableRoof(this, b, roof, 0, height, 0, width + 0.35, height * 0.52, depth + 0.32);
    for (const side of [-1, 1]) {
      for (const z of [-depth * 0.35, 0, depth * 0.35]) {
        solid(this, b, stone, [side * width / 2, height * 0.33, z], [0.46, height * 0.66, 0.46], 'buttress', 0.88);
      }
      for (const z of [-depth * 0.17, depth * 0.17]) this.addWindow(b, [side * width / 2, height * 0.62, z], side * Math.PI / 2, 0.48, 1.15, { arched: true });
    }
    const towerWidth = width * 0.47, towerDepth = 1.55, towerZ = depth / 2 + 0.45, towerHeight = height * 1.55;
    solid(this, b, stone, [0, towerHeight / 2, towerZ], [towerWidth, towerHeight, towerDepth], 'tower', 1.05);
    block(b, stone, [0, towerHeight - 0.11, towerZ], [towerWidth + 0.2, 0.22, towerDepth + 0.17]);
    gableRoof(this, b, roof, 0, towerHeight, towerZ, towerWidth + 0.27, 0.95, towerDepth + 0.24);
    const front = towerZ + towerDepth / 2;
    this.addDoor(b, [0, 0, front], 0, 0.95, 1.78, { arched: true });
    this.addWindow(b, [0, towerHeight - 0.82, front], 0, 0.55, 0.93, { arched: true });
    block(b, stone, [0, towerHeight + 1.17, towerZ], [0.12, 0.47, 0.12]);
    block(b, stone, [0, towerHeight + 1.23, towerZ], [0.35, 0.1, 0.11]);
    b.build(this);
  }
}

export class VillageTavern extends WorldModel {
  constructor(options: MedievalOptions = {}) {
    super('VillageTavern', options);
    const width = this.rand(4.7, 5.7), depth = this.rand(3.7, 4.5), groundFloor = 2.15, upper = this.rand(1.65, 2.1);
    const top = groundFloor + upper;
    const b = new MergeBuilder();
    const stone = this.surface('stone'), plaster = this.surface('plaster'), wood = this.surface('planks', 0x644331);
    solid(this, b, stone, [0, groundFloor / 2, 0], [width - 0.3, groundFloor, depth], 'ground-floor');
    solid(this, b, plaster, [0, groundFloor + upper / 2, 0], [width, upper, depth + 0.34], 'upper-floor', this.rand(0.9, 1.06));
    const front = (depth + 0.34) / 2;
    for (const z of [-front, front]) {
      for (const y of [groundFloor, top - 0.05]) block(b, wood, [0, y, z], [width + 0.13, 0.15, 0.16]);
      for (const x of [-width / 2, 0, width / 2]) block(b, wood, [x, groundFloor + upper / 2, z], [0.14, upper, 0.15]);
      for (const side of [-1, 1]) beam(b, wood, [side * width * 0.28, groundFloor, z], [side * width * 0.5, top, z], 0.13);
    }
    const rise = this.rand(1.2, 1.7);
    gableRoof(this, b, this.surface('shingle'), 0, top, 0, width + 0.55, rise, depth + 0.8);
    this.addDoor(b, [0, 0, depth / 2], 0, 1.08, 1.72, { arched: true });
    for (const side of [-1, 1]) {
      this.addWindow(b, [side * width * 0.29, 1.08, depth / 2], 0, 0.84, 0.7);
      this.addWindow(b, [side * width * 0.25, groundFloor + upper / 2, front], 0, 0.64, 0.8, { shutters: 0x704237 });
    }
    const signX = width * 0.38, signZ = front + 0.53;
    beam(b, wood, [signX, top - 0.36, front - 0.07], [signX, top - 0.36, signZ + 0.16], 0.09);
    const iron = material(0x39322a, true);
    for (const z of [signZ - 0.15, signZ + 0.15]) beam(b, iron, [signX, top - 0.38, z], [signX, top - 0.59, z], 0.025);
    solid(this, b, wood, [signX, top - 0.83, signZ], [0.13, 0.52, 0.52], 'sign');
    const brass = material(0xb98646, true);
    for (const side of [-1, 1]) block(b, brass, [signX + side * 0.071, top - 0.82, signZ], [0.014, 0.25, 0.16]);
    b.build(this);
  }
}

const ARCH_STEPS = 8;
const archSegment = (index: number) => {
  // Convex strips above the opening leave the same clearance for visuals and physics.
  const point = (i: number): [number, number] => [-Math.cos(i * Math.PI / ARCH_STEPS), Math.sin(i * Math.PI / ARCH_STEPS)];
  const left = point(index), right = point(index + 1);
  return [left, right, [right[0], 1.27], [left[0], 1.27]] satisfies [number, number][];
};

/** +Z faces the entrance; the passage is open at both ends. */
export class VillageGatehouse extends WorldModel {
  constructor(options: MedievalOptions & { opening?: number } = {}) {
    super('VillageGatehouse', options);
    const radius = dimension(options.opening, 2.6, 1.7, 4) / 2, spring = this.rand(1.75, 2.05);
    const jamb = this.rand(1.1, 1.4), depth = this.rand(2.15, 2.65), archTop = spring + radius * 1.27;
    const width = 2 * (radius + jamb), b = new MergeBuilder(), stone = this.surface('stone');
    for (const side of [-1, 1]) solid(this, b, stone, [side * (radius + jamb / 2), archTop / 2, 0],
      [jamb, archTop, depth], 'jamb', this.rand(0.83, 1.02));
    for (let i = 0; i < ARCH_STEPS; i++) {
      const outline = archSegment(i);
      const geo = shared(`medieval:arch:${i}`, () => prism(outline));
      b.add(geo, stone, { position: [0, spring, 0], scale: [radius, radius, depth], uv: 'face', tint: this.rand(0.91, 1.1) });
      this.addShape('convex', {
        points: [-depth / 2, depth / 2].flatMap((z) => outline.map(([x, y]) => [x * radius, spring + y * radius, z])),
      }, [0, 0, 0], null, 'arch');
    }
    const roomHeight = 1.32, room = this.surface('plaster'), timber = this.surface('planks', 0x684831);
    solid(this, b, room, [0, archTop + roomHeight / 2, 0], [width + 0.2, roomHeight, depth + 0.22], 'upper-floor');
    for (const side of [-1, 1]) {
      const z = side * (depth + 0.22) / 2;
      block(b, timber, [0, archTop + 0.11, z], [width + 0.26, 0.18, 0.15]);
      for (const x of [-width / 2, width / 2]) block(b, timber, [x, archTop + roomHeight / 2, z], [0.15, roomHeight, 0.15]);
      this.addWindow(b, [0, archTop + roomHeight / 2, z], side === 1 ? 0 : Math.PI, 0.64, 0.7);
    }
    gableRoof(this, b, this.surface('shingle'), 0, archTop + roomHeight, 0, width + 0.58, 1.27, depth + 0.61);
    b.build(this);
  }
}

/** Fixed waterwheel beside a millhouse. No animation or water surface. */
export class Watermill extends WorldModel {
  constructor(options: MedievalOptions & { paddles?: number } = {}) {
    super('Watermill', options);
    const width = this.rand(3.2, 3.9), depth = this.rand(3.45, 4.1), height = this.rand(2.4, 2.8);
    const b = new MergeBuilder(), stone = this.surface('stone'), wood = this.surface('planks');
    solid(this, b, stone, [0, 0.32, 0], [width + 0.1, 0.64, depth + 0.11], 'foundation');
    solid(this, b, this.surface('plaster'), [0, (height + 0.64) / 2, 0], [width, height - 0.64, depth], 'body');
    gableRoof(this, b, this.surface('shingle'), 0, height, 0, width + 0.52, 1.35, depth + 0.52);
    this.addDoor(b, [0, 0, depth / 2], 0, 0.87, 1.63);
    this.addWindow(b, [-width / 2, 1.55, 0], -Math.PI / 2, 0.64, 0.72);
    const axleX = width / 2 + 0.6, radius = this.rand(1.1, 1.37), axleY = radius + 0.12, wheelWidth = 0.56;
    const paddles = WorldModel.clampInt(options.paddles, 8, 14, 10);
    const axleRotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    b.add(cylinder(), wood, { position: [axleX - 0.18, axleY, 0], scale: [0.16, 1.37, 0.16], quaternion: axleRotation, uv: 'cyl' });
    const phase = this.rand(0, Math.PI * 2);
    const rim = (angle: number, x: number): XYZ => [x, axleY + radius * Math.cos(angle), radius * Math.sin(angle)];
    for (let i = 0; i < paddles; i++) {
      const angle = phase + i * Math.PI * 2 / paddles, next = angle + Math.PI * 2 / paddles;
      for (const x of [axleX - wheelWidth / 2, axleX + wheelWidth / 2]) {
        beam(b, wood, rim(angle, x), rim(next, x), 0.13, 0.13, this.rand(0.77, 1.04));
        if (i % 2 === 0) beam(b, wood, [x, axleY, 0], rim(angle, x), 0.14);
      }
      const paddleRotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
      block(b, wood, rim(angle, axleX), [wheelWidth + 0.12, 0.2, 0.095], this.rand(0.8, 1.08), paddleRotation);
    }
    this.addShape('cylinder', { radius: radius + 0.1, height: wheelWidth + 0.12 }, [axleX, axleY, 0], axleRotation, 'wheel');
    b.build(this);
  }
}
