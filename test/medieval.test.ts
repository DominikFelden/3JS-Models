import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import {
  ThatchedCottage, TimberBarn, StiltedGranary, StoneChapel, VillageTavern, VillageGatehouse, Watermill,
  BlacksmithForge, BreadOven, GrainSack, Haystack, FlowerPlanter, QuenchBarrel, WaterTrough,
  Wheelbarrow, LampPost, WallSconce, WoodenGate, WheatPatch, VillageGroundTile,
  type WorldModel,
} from '../src/index.ts';
import { models } from '../src/registry.ts';

const medieval = [
  ThatchedCottage, TimberBarn, StiltedGranary, StoneChapel, VillageTavern, VillageGatehouse, Watermill,
  BlacksmithForge, BreadOven, GrainSack, Haystack, FlowerPlanter, QuenchBarrel, WaterTrough,
  Wheelbarrow, LampPost, WallSconce, WoodenGate, WheatPatch, VillageGroundTile,
];

function signature(model: WorldModel) {
  const hash = createHash('sha256');
  for (const mesh of model.children) {
    if (!(mesh instanceof Mesh)) continue;
    const array = mesh.geometry.attributes.position.array;
    hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  return hash.digest('hex');
}

test('medieval viewer models have repeatable, varied low-poly geometry and colliders', () => {
  const names = new Set(medieval.map((Model) => Model.name));
  const entries = models.filter((entry) => names.has(entry.name.replaceAll(' ', '')));
  assert.equal(entries.length, medieval.length);

  for (const entry of entries) {
    const a = entry.create({ seed: 72 }), b = entry.create({ seed: 72 }), variant = entry.create({ seed: 4 });
    try {
      const bounds = new Box3().setFromObject(a);
      assert.ok([...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite), entry.name);
      // The reused door frame sinks 6 cm into the ground to meet the doorstep.
      assert.ok(bounds.min.y > -0.061 && bounds.min.y < 0.055, `${entry.name} sits at ground or mounting height`);
      assert.ok(a.children.length > 0 && a.children.length <= 14, `${entry.name} material batches`);
      let triangles = 0;
      for (const mesh of a.children) {
        assert.ok(mesh instanceof Mesh);
        const { geometry } = mesh;
        assert.ok(geometry.attributes.position.array.every(Number.isFinite), entry.name);
        triangles += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
      }
      assert.ok(triangles > 0 && triangles <= 1500, `${entry.name}: ${triangles} triangles`);
      assert.equal(signature(a), signature(b), entry.name);
      assert.notEqual(signature(a) + JSON.stringify(a.textureVariants()), signature(variant) + JSON.stringify(variant.textureVariants()), entry.name);
      assert.ok(a.getColliders().length > 0, entry.name);
      assert.deepEqual(a.getColliders(), b.getColliders(), entry.name);
    } finally {
      a.dispose(); b.dispose(); variant.dispose();
    }
  }
});

test('lit forge embers and lanterns emit; their unlit variants do not', () => {
  const models = [
    new BlacksmithForge({ seed: 42 }),
    new BlacksmithForge({ seed: 42, lit: false }),
    new LampPost({ seed: 42 }),
    new LampPost({ seed: 42, lit: false }),
    new WallSconce({ seed: 42 }),
    new WallSconce({ seed: 42, lit: false }),
  ];
  try {
    const hasEmission = (model: WorldModel) => model.children.some((mesh) => mesh instanceof Mesh
      && (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        .some((material) => material instanceof MeshStandardMaterial && material.emissive.getHex() !== 0));
    for (const lit of [models[0], models[2], models[4]]) assert.equal(hasEmission(lit), true, lit.name);
    for (const unlit of [models[1], models[3], models[5]]) assert.equal(hasEmission(unlit), false, unlit.name);
  } finally {
    models.forEach((model) => model.dispose());
  }
});

test('gatehouse has an unobstructed central passage from both ends', () => {
  const gate = new VillageGatehouse({ seed: 42, opening: 3 });
  try {
    gate.updateMatrixWorld(true);
    for (const side of [-1, 1]) {
      const hit = (x: number, y: number) => new Raycaster(new Vector3(x, y, side * 8), new Vector3(0, 0, -side))
        .intersectObject(gate, true).length > 0;
      assert.equal(hit(0, 1.65), false);
      assert.equal(hit(2, 1.65), true);
      assert.equal(hit(0, 3.65), true);
    }
    for (const collider of gate.getColliders()) {
      if (collider.type === 'convex') assert.ok(collider.points.every((point) => point[1] > 1.65));
      else if (collider.type === 'box') {
        assert.ok(Math.abs(collider.position[0]) - collider.size[0] / 2 >= 1.5 - 1e-8
          || collider.position[1] - collider.size[1] / 2 > 1.65);
      }
    }
  } finally {
    gate.dispose();
  }
});

test('static gate poses change collider rotation and empty troughs omit water', () => {
  const open = new WoodenGate({ seed: 42, open: true }), closed = new WoodenGate({ seed: 42 });
  const empty = new WaterTrough({ seed: 42, filled: false }), filled = new WaterTrough({ seed: 42 });
  try {
    const rail = closed.getColliderTags().indexOf('rail');
    assert.notDeepEqual(open.getColliders()[rail].quaternion, closed.getColliders()[rail].quaternion);
    assert.equal(filled.children.length, empty.children.length + 1);
    assert.deepEqual(filled.getColliders(), empty.getColliders());
  } finally {
    open.dispose(); closed.dispose(); empty.dispose(); filled.dispose();
  }
});
