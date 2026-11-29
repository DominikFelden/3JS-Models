import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Mesh, Quaternion, Raycaster, Vector3 } from 'three';
import { PalisadeWall, PalisadeGate, LogStore, type WorldModel } from '../src/index.ts';
import { models } from '../src/registry.ts';

const HOMESTEAD = ['Palisade Wall', 'Palisade Gate', 'Log Store'];

function signature(model: WorldModel) {
  const hash = createHash('sha256');
  for (const mesh of model.children) {
    if (!(mesh instanceof Mesh)) continue;
    const array = mesh.geometry.attributes.position.array;
    hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  hash.update(JSON.stringify(model.getColliders()));
  return hash.digest('hex');
}

function triangles(model: WorldModel) {
  let count = 0;
  model.traverse((node) => {
    if (node instanceof Mesh) count += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
  });
  return count;
}

/** Exact point tests for box and cylinder colliders; convex hulls use their bounding box (conservative). */
function insideCollider(c: any, point: Vector3) {
  if (c.type === 'convex') {
    const min = [0, 1, 2].map((i) => Math.min(...c.points.map((p) => p[i])));
    const max = [0, 1, 2].map((i) => Math.max(...c.points.map((p) => p[i])));
    return point.toArray().every((v, i) => v >= min[i] && v <= max[i]);
  }
  const local = point.clone().sub(new Vector3(...c.position)).applyQuaternion(new Quaternion(...c.quaternion).invert());
  if (c.type === 'box') return local.toArray().every((v, i) => Math.abs(v) <= c.size[i] / 2);
  return Math.abs(local.y) <= c.height / 2 && Math.hypot(local.x, local.z) <= c.radius;
}

test('homestead viewer models are repeatable, vary per seed, stay on budget and stand on the ground', () => {
  const entries = models.filter((entry) => HOMESTEAD.includes(entry.name));
  assert.equal(entries.length, HOMESTEAD.length);
  for (const entry of entries) {
    const a = entry.create({ seed: 72 }), b = entry.create({ seed: 72 });
    assert.equal(signature(a), signature(b), `${entry.name} is deterministic`);
    const variants = new Set([1, 2, 3, 4, 5].map((seed) => signature(entry.create({ seed }))));
    assert.equal(variants.size, 5, `${entry.name} differs per seed`);
    for (const seed of [1, 2, 3, 4, 5]) {
      const model = entry.create({ seed });
      const meshes = model.children.filter((child) => child instanceof Mesh).length;
      assert.ok(triangles(model) <= 3500 && meshes <= 10, `${entry.name} ${seed}: ${triangles(model)} triangles, ${meshes} meshes`);
      // Mesh bounds: getBounds() is deliberately conservative (bounding spheres). Posts sink up to 6 cm.
      const { min } = new Box3().setFromObject(model);
      assert.ok(model.getColliders().length > 0 && min.y > -0.061 && min.y < 0.06, `${entry.name} ${seed} rests on y = 0 (${min.y})`);
    }
  }
});

test('palisade segments grow along X with their length', () => {
  for (const seed of [1, 2, 3]) {
    const width = (length: number) => {
      const { min, max } = new Box3().setFromObject(new PalisadeWall({ seed, length }));
      return max.x - min.x;
    };
    assert.ok(Math.abs(width(8) - width(4) - 4) < 0.05, `seed ${seed}`);
    assert.equal(width(40), width(10), 'length is clamped');
  }
});

test('an open palisade gate leaves its passage free of meshes and colliders', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const open = new PalisadeGate({ seed, open: true }), shut = new PalisadeGate({ seed });
    const { width, height } = open.passage;
    assert.ok(open.passage.open && height > 2 && shut.passage.height === 0);
    const colliders = open.getColliders();
    const ray = new Raycaster();
    for (const x of [-0.35, 0, 0.35].map((f) => f * width)) {
      for (const y of [0.3, 1, height - 0.2]) {
        for (const z of [-0.4, 0, 0.4]) {
          const point = new Vector3(x, y, z);
          assert.ok(!colliders.some((c) => insideCollider(c, point)), `seed ${seed}: collider at ${point.toArray()}`);
        }
        ray.set(new Vector3(x, y, 6), new Vector3(0, 0, -1));
        assert.equal(ray.intersectObject(open, true).length, 0, `seed ${seed}: open passage blocked at ${x}, ${y}`);
      }
    }
    ray.set(new Vector3(0, 1, 6), new Vector3(0, 0, -1));
    assert.ok(ray.intersectObject(shut, true).length > 0, `seed ${seed}: shut leaf closes the passage`);
  }
});

test('log store fill sets how high the firewood is stacked', () => {
  for (const seed of [1, 2, 3]) {
    const empty = new LogStore({ seed, fill: 0 }).stack, full = new LogStore({ seed, fill: 1 }).stack;
    assert.ok(empty.top < 0.2 && full.top > 1, `seed ${seed}: ${empty.top} .. ${full.top}`);
    assert.equal(new LogStore({ seed, fill: 7 }).stack.fill, 1);
  }
});
