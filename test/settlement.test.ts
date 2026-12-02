// @ts-nocheck -- tests poke at untyped internals
import { test } from 'node:test';
import assert from 'node:assert';
import { Vector3, Quaternion, Raycaster } from 'three';
import { Well, Windmill, Watchtower, Bridge, Fence, Signpost, MarketStall, Tent, Mine } from '../src/models/Settlement.ts';

const ALL = { Well, Windmill, Watchtower, Bridge, Fence, Signpost, MarketStall, Tent, Mine };
const sig = (m) => JSON.stringify(m.getColliders());

for (const [name, Cls] of Object.entries(ALL)) {
  test(`${name}: deterministic, seeded, has colliders and finite bounds`, () => {
    const a = new Cls({ seed: 7 }), b = new Cls({ seed: 7 });
    assert.strictEqual(a.seed, 7);
    assert.strictEqual(a.name, name);
    assert.strictEqual(sig(a), sig(b));
    assert.ok(a.getColliders().length > 0);
    assert.ok(a.children.length > 0);
    const bd = a.getBounds();
    assert.ok(bd.max.every(Number.isFinite) && bd.min.every(Number.isFinite));
    a.dispose(); b.dispose();
  });
  test(`${name}: seeds vary and position/size apply`, () => {
    const look = (m) => JSON.stringify(m.getColliders()) + m.children.map((c) => c.geometry?.attributes.color?.array.reduce((a, v) => a + v, 0)).join();
    const sigs = new Set([1, 2, 3, 4, 5].map((s) => look(new Cls({ seed: s }))));
    assert.ok(sigs.size > 1);
    const m = new Cls({ seed: 1, position: [10, 0, 5], size: 2 });
    assert.strictEqual(m.position.x, 10);
    assert.strictEqual(m.scale.x, 2);
  });
}

test('Windmill sails rotate via setSailAngle / animate', () => {
  const m = new Windmill({ seed: 3, sails: 6 });
  assert.strictEqual(m.sailCount, 6);
  assert.ok(m.sails.children.length > 0 && m.sails.parent === m);
  const i = m.getColliderTags().indexOf('sail-spar');
  const first = m.getColliders()[i];
  m.setSailAngle(Math.PI / 2);
  const rotated = m.getColliders()[i];
  assert.ok(Math.abs(rotated.position[1] - m.sails.position.y) < 1e-6);
  assert.ok(Math.abs(rotated.position[0] + first.position[1] - m.sails.position.y) < 1e-6);
  m.setSailAngle(1);
  assert.strictEqual(m.sails.rotation.z, 1);
  m.animate(0.5, 2);
  assert.ok(Math.abs(m.sails.rotation.z - 2) < 1e-9);
});

test('Windmill openings have continuous masonry into the tapered wall and a supported, clear rotor', () => {
  for (const height of [4, 7, 12]) for (const seed of [1, 7, 18]) {
    const mill = new Windmill({ height, seed, sails: 8 });
    const colliders = mill.getColliders(), tags = mill.getColliderTags();
    const tower = colliders[tags.indexOf('tower')];
    const masonry = colliders.filter((_, index) => tags[index] === 'opening-masonry');
    assert.equal(masonry.length, 3);
    const openings = [...mill._doors, ...mill._windows];
    masonry.forEach((mount, index) => {
      const { yaw, position } = openings[index];
      const outward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      for (const point of mount.points.slice(0, 2).concat(mount.points.slice(4, 6))) {
        const radius = tower.radius * (1 - 0.35 * point[1] / tower.height);
        assert.ok(Math.hypot(point[0], point[2]) < radius * Math.cos(Math.PI / 10), 'back corners penetrate every tower facet');
      }
      const ray = new Raycaster(new Vector3(...position).addScaledVector(outward, 0.002), outward.clone().negate(), 0, 0.01);
      assert.ok(ray.intersectObjects(mill.children.filter((m) => m.isMesh)).length > 0, 'no air between the opening and masonry');
    });
    const axle = colliders[tags.indexOf('axle')];
    assert.ok(axle.position[2] - axle.height / 2 < tower.radius * 0.65, 'axle begins inside the cap');
    assert.ok(axle.position[2] + axle.height / 2 >= mill.sails.position.z - 1e-6, 'axle reaches the hub');
    assert.ok(tags.includes('bearing'));
    for (const angle of [0, Math.PI / 8, Math.PI / 2, Math.PI]) {
      mill.setSailAngle(angle);
      for (const collider of mill.getColliders().filter((_, index) => ['sail', 'sail-spar'].includes(tags[index]))) {
        const half = new Vector3(...collider.size).multiplyScalar(0.5);
        for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
          const point = half.clone().multiply(new Vector3(x, y, z)).applyQuaternion(new Quaternion(...collider.quaternion)).add(new Vector3(...collider.position));
          assert.ok(point.z > tower.radius + 0.4, 'rotating sails clear even the door step');
          assert.ok(point.y > 0, 'blade tips clear the ground');
        }
      }
    }
    mill.dispose();
  }
});

test('Watchtower ladder reaches the platform edge through an unobstructed railing gap', () => {
  for (const stone of [false, true]) for (const height of [3, 6, 12]) {
    const tower = new Watchtower({ seed: 7, height, stone });
    const colliders = tower.getColliders(), tags = tower.getColliderTags();
    const platform = colliders[tags.indexOf('platform')];
    const deckEdge = platform.size[2] / 2;
    const rails = colliders.filter((_, index) => tags[index] === 'ladder-rail');
    assert.equal(rails.length, 2);
    assert.ok(rails.every((rail) => rail.position[2] - rail.size[2] / 2 > deckEdge), 'ladder is outside the overhang');
    assert.ok(rails.every((rail) => rail.position[1] + rail.size[1] / 2 > platform.position[1] + 0.8), 'handholds above deck');
    const rungs = colliders.filter((_, index) => tags[index] === 'ladder-rung');
    assert.ok(Math.abs(rungs.at(-1).position[1] - platform.position[1]) < 1e-6, 'last rung reaches deck height');
    for (const rail of colliders.filter((_, index) => tags[index] === 'railing' || tags[index] === 'post')) {
      if (rail.position[2] < deckEdge - 0.12) continue;
      assert.ok(Math.abs(rail.position[0]) - rail.size[0] / 2 >= 0.4 - 1e-6, '80 cm opening above ladder');
    }
    tower.dispose();
  }
});

test('Bridge length, Fence styles, Well roof, Mine frame', () => {
  const br = new Bridge({ seed: 1, length: 12, width: 3 });
  assert.ok(br.getBounds().max[2] - br.getBounds().min[2] >= 12);
  assert.ok(br.getColliderTags().includes('deck'));
  for (const style of ['picket', 'rail', 'stone']) {
    const f = new Fence({ seed: 1, style, length: 4 });
    assert.strictEqual(f.style, style);
    assert.strictEqual(f.getColliderTags().filter((t) => t === 'fence').length, 1);
  }
  assert.ok(new Well({ seed: 1 }).getColliderTags().includes('post'));
  assert.ok(!new Well({ seed: 1, roofed: false }).getColliderTags().includes('post'));
  assert.ok(new Mine({ seed: 1 }).getColliderTags().includes('lintel'));
  assert.ok(new Watchtower({ seed: 1, stone: true }).getColliderTags().includes('shaft'));
});

test('Tent styles and options are honoured', () => {
  assert.strictEqual(new Tent({ seed: 1, style: 'round' }).style, 'round');
  assert.strictEqual(new Tent({ seed: 1, style: 'ridge' }).style, 'ridge');
  assert.strictEqual(new Signpost({ seed: 1, boards: 9 }).children.length > 0, true);
  assert.ok(new MarketStall({ seed: 1, awningColor: 0xff0000 }).getColliderTags().includes('awning'));
});
