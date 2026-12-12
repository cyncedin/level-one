import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Raycaster, Scene, Vector3 } from 'three';
import { createActor } from './actor.js';

const kinds = ['player', 'mali', 'barista'];
const position = (root, name) => root.getObjectByName(name).getWorldPosition(new Vector3());
const floor = (root, side) => new Box3().setFromObject(root.getObjectByName(side + ' sole'), true).min.y;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} should be near ${b}`);

function advance(actor, input, frames = 90) {
  for (let i = 0; i < frames; i++) actor.update(1 / 60, input);
  actor.root.updateMatrixWorld(true);
}

test('three distinct grounded silhouettes, with the backpack facing the follow camera', () => {
  const actors = kinds.map(createActor);
  for (const actor of actors) {
    advance(actor, {});
    near(floor(actor.root, 'left'), 0);
    near(floor(actor.root, 'right'), 0);
    const height = new Box3().setFromObject(actor.root, true).max.y;
    assert.ok(height > 1.7 && height < 2);
  }
  const [player, mali, barista] = actors.map(a => a.root);
  assert.ok(position(player, 'backpack').z > 0 && position(player, 'nose').z < 0);
  assert.ok(position(mali, 'bun').y > position(barista, 'cap').y);
  assert.ok(position(mali, 'right shoulder').x < position(barista, 'right shoulder').x);
  assert.ok(mali.getObjectByName('sash') && barista.getObjectByName('apron'));
  for (const actor of actors) actor.dispose();
});

test('alternating stance soles stay planted in world space with opposing arm swing', () => {
  const actor = createActor('player');
  const { root } = actor;
  const input = { state: 'walk', speed: 1.28 };
  advance(actor, input, 120);
  for (let frame = 0; frame < 60; frame++) {
    const stance = frame < 30 ? 'left' : 'right';
    const swing = frame < 30 ? 'right' : 'left';
    const before = position(root, stance + ' sole');
    root.position.z -= input.speed / 60;
    advance(actor, input, 1);
    near(floor(root, stance), 0);
    near(position(root, stance + ' sole').z, before.z);
    assert.ok(floor(root, swing) >= -1e-6);
    if (frame % 30 === 14) assert.ok(floor(root, swing) > 0.12);
    if (frame % 30 === 0) {
      assert.ok(position(root, stance + ' hand').z > position(root, swing + ' hand').z);
    }
  }
  advance(actor, { state: 'idle' });
  near(floor(root, 'left'), 0);
  near(floor(root, 'right'), 0);
  near(root.rotation.y, Math.PI);
  actor.dispose();
});

for (const kind of ['mali', 'barista']) {
  test(kind + ' tracks nearby world targets within limits and keeps facial features visible', () => {
    const actor = createActor(kind);
    const { root } = actor;
    root.position.set(8, 0, -6);
    const head = root.getObjectByName('head');
    const facing = () => head.getWorldDirection(new Vector3());
    const target = new Vector3(10, 0, -4.5);
    advance(actor, { target });
    near(facing().x, 0.8);
    assert.deepEqual(target.toArray(), [10, 0, -4.5]);
    near(root.rotation.y, 0);
    for (const state of ['idle', 'listen', 'think', 'speak']) {
      advance(actor, { target, state });
      const camera = target.clone().setY(1.65);
      for (const feature of ['eye', 'mouth']) {
        const ray = new Raycaster(camera, position(root, feature).sub(camera).normalize());
        assert.equal(ray.intersectObject(root)[0].object.name, feature);
      }
    }
    advance(actor, { target: new Vector3(6, 0, -6) });
    assert.ok(facing().x < -0.9 && facing().z > 0.2);
    advance(actor, { target: new Vector3(10, 0, -4.49) });
    near(facing().x, 0);
    advance(actor, { target });
    advance(actor, { target: null });
    near(facing().x, 0);
    actor.dispose();
  });
}

test('breathing, listening and thinking blend, speech closes on both end and interruption', () => {
  const actor = createActor('mali');
  const { root } = actor;
  const head = root.getObjectByName('head');
  const mouth = root.getObjectByName('mouth');
  const closed = mouth.scale.y;
  const rest = position(root, 'head').y;
  advance(actor, {}, 30);
  assert.ok(position(root, 'head').y > rest + 0.01);
  advance(actor, { state: 'listen' }, 1);
  assert.ok(head.rotation.z > 0 && head.rotation.z < 0.05);
  advance(actor, { state: 'listen' });
  assert.ok(head.rotation.z > 0.15);
  advance(actor, { state: 'think' });
  assert.ok(position(root, 'right hand').distanceTo(position(root, 'mouth')) < 0.2);
  for (const next of ['idle', 'listen']) {
    const openings = [];
    const gestures = [];
    for (let i = 0; i < 90; i++) {
      advance(actor, { state: 'speak' }, 1);
      openings.push(mouth.scale.y);
      gestures.push(position(root, 'left hand').y);
    }
    assert.ok(Math.max(...openings) - Math.min(...openings) > 0.04);
    assert.ok(Math.max(...gestures) - Math.min(...gestures) > 0.15);
    advance(actor, { state: next }, 1);
    near(mouth.scale.y, closed);
    advance(actor, { state: next });
    near(mouth.scale.y, closed);
    assert.ok(position(root, 'left hand').y < 0.9);
  }
  actor.dispose();
});

test('repeated teardown removes rigs and disposes each owned resource once', () => {
  const scene = new Scene();
  for (let i = 0; i < 3; i++) {
    const actors = kinds.map(createActor);
    const resources = new Set();
    let disposed = 0;
    for (const actor of actors) {
      scene.add(actor.root);
      actor.root.traverse(mesh => {
        if (mesh.isMesh) resources.add(mesh.geometry).add(mesh.material);
      });
    }
    for (const resource of resources) resource.addEventListener('dispose', () => disposed++);
    for (const actor of actors) {
      actor.dispose();
      actor.dispose();
      actor.update(0.1, { state: 'speak' });
      assert.equal(actor.root.children.length, 0);
    }
    assert.equal(scene.children.length, 0);
    assert.equal(disposed, resources.size);
  }
});
