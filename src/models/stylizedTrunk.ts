import { BufferGeometry, Float32BufferAttribute, Quaternion, Vector3, type MeshStandardMaterial } from 'three';
import type { MergeBuilder, WorldModel } from '../WorldModel.ts';

const UP = new Vector3(0, 1, 0);
const TURN = Math.PI * 2;
const FIRST_SHAFT_RING = 2; // ground, root knuckle, then shaft sections
type Section = { center: Vector3; radius: number };

/** One spine for the bark, branch attachments and colliders. Heights are model-local. */
export class StylizedTrunk {
  private readonly bend: Vector3;
  private readonly lean: Vector3;
  private readonly shaft: Section[] = [];
  private readonly roots: { angle: number; halfWidth: number; reach: number; sweep: number }[];
  private readonly baseRadius: number;
  private readonly flareHeight: number;
  private readonly forkY: number;

  constructor(model: WorldModel, forkY: number, trunkTop: number, thickness: number) {
    this.forkY = forkY;
    const radius = this.baseRadius = 0.26 * thickness;
    const stout = Math.min(1, Math.max(0, (radius / forkY - 0.075) / 0.13));
    this.flareHeight = Math.min(0.32 * forkY, radius * (1.1 + 1.1 * stout));

    const yaw = model.detailRand(0, TURN);
    const offset = Math.min(0.12 * forkY, 0.75 * radius) * model.detailRand(0.65, 1);
    this.bend = new Vector3(Math.cos(yaw) * offset, 0.54 * forkY, Math.sin(yaw) * offset);
    const turn = yaw + model.detailRand(1.8, 3.6);
    const slope = offset / forkY * model.detailRand(0.7, 1.4);
    this.lean = new Vector3(Math.cos(turn) * slope, 1, Math.sin(turn) * slope);
    this.extend(this.flareHeight, radius);
    this.extend(this.bend.y, 0.21 * thickness);
    this.extend(trunkTop, 0.16 * thickness);

    const count = model.detailInt(3, 5), step = TURN / count;
    const phase = model.detailRand(0, TURN);
    this.roots = Array.from({ length: count }, (_, i) => ({
      angle: phase + step * (i + model.detailRand(-0.12, 0.12)),
      halfWidth: step * model.detailRand(0.19, 0.29),
      reach: radius * (0.55 + 1.25 * stout) * model.detailRand(0.78, 1.22),
      sweep: step * model.detailRand(-0.13, 0.13),
    }));
  }

  /** Horizontal unit direction from the trunk's foot to its top (the crown reaches the same way). */
  get leanDirection() {
    const top = this.centerAt(this.forkY);
    const direction = new Vector3(top.x, 0, top.z);
    return direction.lengthSq() > 1e-12 ? direction.normalize() : new Vector3(1, 0, 0);
  }

  centerAt(y: number) {
    return y <= this.bend.y
      ? this.bend.clone().multiplyScalar(y / this.bend.y)
      : this.bend.clone().addScaledVector(this.lean, y - this.bend.y);
  }

  attachment(y: number, azimuth: number, offset: number) {
    const center = this.centerAt(y);
    return center.set(center.x + Math.cos(azimuth) * offset, y, center.z + Math.sin(azimuth) * offset);
  }

  extend(y: number, radius: number) {
    this.shaft.push({ center: this.centerAt(y), radius });
  }

  radiusAt(y: number) {
    for (let i = 1; i < this.shaft.length; i++) {
      const a = this.shaft[i - 1], b = this.shaft[i];
      if (y <= b.center.y) return a.radius + (b.radius - a.radius) * Math.max(0, (y - a.center.y) / (b.center.y - a.center.y));
    }
    return this.shaft[this.shaft.length - 1].radius;
  }

  build(model: WorldModel, builder: MergeBuilder, bark: MeshStandardMaterial, lowPoly: boolean) {
    const angles = this.roots.flatMap(({ angle, halfWidth }, i) => {
      const previous = i ? this.roots[i - 1].angle : this.roots[this.roots.length - 1].angle - TURN;
      return [(previous + angle) / 2, angle - halfWidth, angle, angle + halfWidth];
    });
    const point = (center: Vector3, angle: number, r: number) =>
      new Vector3(center.x + r * Math.sin(angle), center.y, center.z + r * Math.cos(angle));

    // Four spokes per root: a recessed valley, then two flanks around a raised crest.
    // The flanks converge towards the toe, so it tapers in width as well as height.
    const rootRing = (foot: boolean) => angles.map((angle, j) => {
      const root = this.roots[Math.floor(j / 4)], valley = j % 4 === 0, crest = j % 4 === 2;
      if (valley) {
        const y = foot ? 0 : this.flareHeight * 0.21;
        return point(this.centerAt(y), angle, this.baseRadius * (foot ? 1.08 : 1.03));
      }
      const y = foot ? 0 : this.flareHeight * (crest ? 0.38 : 0.21);
      const reach = foot ? (crest ? 1 : 0.66) : (crest ? 0.46 : 0.24);
      const direction = root.angle + (angle - root.angle) * (foot ? 0.5 : 0.8) + root.sweep * (foot ? 1 : 0.4);
      return point(this.centerAt(y), direction, this.baseRadius + root.reach * reach);
    });
    const rings = [rootRing(true), rootRing(false), ...this.shaft.map(({ center, radius }) =>
      angles.map((angle) => point(center, angle, radius)))];
    const levels = rings.map((_, i) => i).filter((i) => !lowPoly || i !== 1);
    const geometry = this.barkGeometry(rings, levels, angles, bark.userData.mapping.tile);
    builder.add(geometry, bark, { uv: 'native' });
    geometry.dispose();
    this.addColliders(model, rings, levels);
  }

  private barkGeometry(rings: Vector3[][], levels: number[], angles: number[], tileSize: number) {
    // Anchor the wrap at the shaft, then walk down each ridge and up the leader. The root
    // flare neither restarts the grain nor changes its scale on the trunk above it.
    const circumference = TURN * this.baseRadius;
    const wraps = Math.max(1, Math.round(circumference / tileSize));
    const tile = circumference / wraps;
    const sides = angles.length;
    const v = rings.map(() => new Float32Array(sides));
    for (const direction of [-1, 1]) {
      for (let row = FIRST_SHAFT_RING + direction; row >= 0 && row < rings.length; row += direction) {
        const prev = row - direction;
        for (let j = 0; j < sides; j++) v[row][j] = v[prev][j] + direction * rings[row][j].distanceTo(rings[prev][j]) / tile;
      }
    }
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
    const around = new Vector3(), along = new Vector3();
    for (const [band, row] of levels.entries()) {
      for (let j = 0; j <= sides; j++) {
        const spoke = j % sides, ring = rings[row];
        positions.push(...ring[spoke].toArray());
        around.subVectors(ring[(j + 1) % sides], ring[(j + sides - 1) % sides]);
        along.subVectors(rings[Math.min(row + 1, rings.length - 1)][spoke], rings[Math.max(0, row - 1)][spoke]);
        normals.push(...around.cross(along).normalize().toArray());
        uvs.push(j === sides ? wraps : (angles[spoke] - angles[0]) / TURN * wraps, v[row][spoke]);
        if (band && j < sides) {
          const lower = (band - 1) * (sides + 1) + j, upper = lower + sides + 1;
          indices.push(lower, lower + 1, upper, lower + 1, upper + 1, upper);
        }
      }
    }
    for (const top of [false, true]) {
      const row = top ? rings.length - 1 : 0;
      const center = positions.length / 3;
      for (const p of [this.centerAt(rings[row][0].y), ...rings[row]]) {
        positions.push(...p.toArray());
        normals.push(0, top ? 1 : -1, 0);
        uvs.push(p.x / tile, p.z / tile);
      }
      for (let j = 0; j < sides; j++) {
        const a = center + 1 + j, b = center + 1 + (j + 1) % sides;
        indices.push(center, top ? a : b, top ? b : a);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  private addColliders(model: WorldModel, rings: Vector3[][], levels: number[]) {
    for (let i = 1; i < this.shaft.length; i++) {
      const a = this.shaft[i - 1], b = this.shaft[i], axis = b.center.clone().sub(a.center);
      model.addShape('cylinder', { radius: a.radius, height: axis.length() }, a.center.clone().lerp(b.center, 0.5).toArray(),
        new Quaternion().setFromUnitVectors(UP, axis.normalize()), 'trunk');
    }
    // A convex hub reaches only the valleys; the shoulder and toe of each root have
    // separate hulls so a collision query does not fill the hollows between them.
    const sides = rings[0].length;
    for (let i = 1; levels[i] <= FIRST_SHAFT_RING; i++) {
      const pair = [rings[levels[i - 1]], rings[levels[i]]];
      const hull = (points: Vector3[]) => model.addShape('convex', { points: points.map((p) => p.toArray()) }, [0, 0, 0], null, 'trunk');
      hull(pair.flatMap((ring) => ring.filter((_, j) => j % 4 === 0)));
      for (let j = 0; j < sides; j += 4) {
        hull(pair.flatMap((ring) => [ring[j], ring[j + 1], ring[j + 3], ring[(j + 4) % sides]]));
        hull(pair.flatMap((ring) => ring.slice(j + 1, j + 4)));
      }
    }
  }
}
