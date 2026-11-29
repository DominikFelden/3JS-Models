import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Quaternion, Shape, Vector2, Vector3 } from 'three';
import type { Euler, Material } from 'three';
import { MergeBuilder, shared, WorldModel } from '../WorldModel.ts';

export type XYZ = [number, number, number];
export interface MedievalOptions {
  seed?: number;
  size?: number;
  position?: XYZ | { x: number; y: number; z: number };
  rotation?: number | Euler | { x?: number; y?: number; z?: number };
  textures?: Record<string, number>;
}
export const box = () => shared('medieval:box', () => new BoxGeometry(1, 1, 1));
export const cylinder = () => shared('medieval:cylinder', () => new CylinderGeometry(1, 1, 1, 12));

export function dimension(value: number | undefined, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function block(b: MergeBuilder, mat: Material, position: XYZ, size: XYZ, tint = 1, quaternion?: Quaternion) {
  b.add(box(), mat, { position, scale: size, tint, quaternion, uv: 'face' });
}

export function solid(model: WorldModel, b: MergeBuilder, mat: Material, position: XYZ, size: XYZ, tag: string, tint = 1, quaternion?: Quaternion) {
  block(b, mat, position, size, tint, quaternion);
  model.addShape('box', { size }, position, quaternion, tag);
}

export function beam(b: MergeBuilder, mat: Material, from: XYZ, to: XYZ, thickness: number, depth = thickness, tint = 1) {
  const start = new Vector3(...from), end = new Vector3(...to);
  const axis = end.clone().sub(start);
  const length = axis.length();
  const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
  block(b, mat, start.add(end).multiplyScalar(0.5).toArray(), [thickness, length, depth], tint, rotation);
}

export function prism(outline: [number, number][]) {
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

const gable = () => shared('medieval:gable', () => prism([[-0.5, 0], [0.5, 0], [0, 1]]));

export function gableRoof(model: WorldModel, b: MergeBuilder, mat: Material, x: number, y: number, z: number,
  width: number, rise: number, depth: number, tint = 1) {
  b.add(gable(), mat, { position: [x, y, z], scale: [width, rise, depth], uv: 'face', tint });
  const points = [-1, 1].flatMap((side) => {
    const end = z + side * depth / 2;
    return [[x - width / 2, y, end], [x + width / 2, y, end], [x, y + rise, end]];
  });
  model.addShape('convex', { points }, [0, 0, 0], null, 'roof');
}

export function roofEdge(b: MergeBuilder, mat: Material, y: number, width: number, rise: number, depth: number, thickness: number) {
  for (const z of [-depth / 2, depth / 2]) {
    for (const side of [-1, 1]) beam(b, mat, [side * width / 2, y, z], [0, y + rise, z], thickness);
  }
}
