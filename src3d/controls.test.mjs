import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createControls } from './controls.js';

function fixture(t, colliders = [], x = 0, z = 8) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { defaultView: win });
  const canvas = Object.assign(new EventTarget(), { ownerDocument: doc });
  const scene = new Scene();
  const player = new Group();
  player.position.set(x, 0, z);
  scene.add(player);
  const camera = new PerspectiveCamera(55, 16 / 9, 0.05, 100);
  const controls = createControls({ canvas, camera, player, colliders });
  t.after(controls.dispose);
  function send(target, type, fields = {}) {
    return target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
  }
  function key(code, repeat = false) {
    return send(win, 'keydown', { code, repeat });
  }
  function run(seconds, fps = 60) {
    let speed;
    for (let i = 0; i < Math.round(seconds * fps); i++) speed = controls.update(1 / fps);
    return speed;
  }
  return { ...controls, run, send, key, camera, scene, player, pos: player.position, canvas, doc, win };
}

function near(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be near ${expected}`);
}

test('walk to Mali, stop at a thin counter, slide east and reach the café at 2 fps', t => {
  const f = fixture(t, [
    { minX: -2, maxX: 2, minZ: 0.49, maxZ: 0.5 },
    { minX: 6, maxX: 10, minZ: -4.5, maxZ: -4.49 },
  ]);
  f.key('KeyW');
  const first = f.update(1 / 60);
  assert.ok(first > 0 && first < f.run(1));
  f.run(4, 2);
  near(f.pos.z, 0.82);
  near(f.run(1, 2), 0);
  f.key('ArrowRight');
  f.run(1, 2);
  near(f.pos.z, 0.82);
  assert.ok(f.pos.x > 1);
  f.send(f.win, 'keyup', { code: 'KeyW' });
  f.run(4.25, 4);
  near(f.pos.x, 8, 0.2);
  f.send(f.win, 'keyup', { code: 'ArrowRight' });
  f.key('ArrowUp');
  f.run(4, 2);
  near(f.pos.z, -4.17);
  near(f.pos.x, 8, 0.2);
});

test('diagonals match straight-line pace and cannot escape a blocked corner', t => {
  const a = fixture(t);
  const b = fixture(t);
  a.key('ArrowUp');
  b.key('KeyW');
  b.key('KeyD');
  near(a.run(2), b.run(2, 2));
  near(a.pos.distanceTo(new Vector3(0, 0, 8)), b.pos.distanceTo(new Vector3(0, 0, 8)));
  b.run(30, 2);
  near(b.pos.x, 11.68);
  near(b.pos.z, -13.68);
  const c = fixture(t, [
    { minX: -4, maxX: 4, minZ: 6, maxZ: 6.01 },
    { minX: 2, maxX: 2.01, minZ: 5, maxZ: 10 },
  ]);
  c.key('KeyD');
  c.key('KeyW');
  near(c.run(10, 2), 0);
  near(c.pos.x, 1.68);
  near(c.pos.z, 6.33);
});

test('drag turns the view, movement and avatar together', t => {
  const f = fixture(t);
  const pointer = { button: 0, pointerId: 2, clientX: 0, clientY: 0 };
  f.send(f.canvas, 'pointerdown', pointer);
  f.send(f.canvas, 'pointermove', { ...pointer, clientX: Math.PI * 100 });
  f.send(f.canvas, 'pointerup', pointer);
  f.send(f.canvas, 'pointermove', pointer);
  f.key('ArrowUp');
  f.run(2);
  near(f.pos.z, 8);
  assert.ok(f.pos.x > 2 && f.camera.position.x < f.pos.x);
  near(f.player.rotation.y, Math.PI / 2);
});

test('focus eases over the shoulder, drops held keys and releases at the same spot', t => {
  const f = fixture(t);
  const npc = new Group();
  f.key('KeyW');
  f.run(1);
  const before = f.pos.clone();
  npc.position.copy(before).add(new Vector3(2, 0, 0));
  const start = f.camera.position.clone();
  f.focus(npc);
  f.key('ArrowDown');
  near(f.update(1 / 60), 0);
  const shift = start.distanceTo(f.camera.position);
  assert.ok(shift > 0 && shift < 1);
  f.run(2);
  const face = npc.position.clone().add(new Vector3(0, 1.53, 0));
  assert.ok(f.camera.getWorldDirection(new Vector3()).angleTo(face.sub(f.camera.position)) < 0.05);
  assert.ok(f.camera.position.z > before.z + 0.5);
  f.key('Escape');
  f.focus(null);
  f.key('KeyW', true);
  f.key('ArrowDown', true);
  near(f.run(2), 0);
  near(f.pos.distanceTo(before), 0);
  assert.ok(f.camera.position.x < before.x - 3);
  f.key('KeyW');
  assert.ok(f.run(1) > 0);
});

test('speech, editing, blur, visibility, Escape and teardown never leave movement active', t => {
  const f = fixture(t);
  assert.equal(f.key('Space'), true);
  for (const cancel of [
    () => f.send(f.win, 'blur'),
    () => f.send(f.doc, 'visibilitychange'),
    () => f.key('Escape'),
    () => {
      Object.assign(f.doc, { isContentEditable: true });
      f.send(f.doc, 'focusin');
      Object.assign(f.win, { closest: () => true });
      assert.equal(f.key('ArrowLeft'), true);
      delete f.win.closest;
    },
  ]) {
    f.key('KeyD');
    assert.ok(f.run(0.25) > 0);
    cancel();
    f.key('KeyD', true);
    near(f.run(0.5), 0);
  }
  f.dispose();
  assert.equal(f.key('ArrowUp'), true);
  near(f.run(1), 0);
});

test('camera retracts for footprints and overhead meshes and eases back after clearing', t => {
  const wall = fixture(t, [{ minX: -1, maxX: 1, minZ: 9, maxZ: 9.1 }]);
  assert.ok(wall.camera.position.z < 9);
  const f = fixture(t);
  const roof = new Mesh(new BoxGeometry(3, 0.1, 3));
  roof.position.set(0, 2.1, 10);
  f.scene.add(roof);
  f.scene.updateMatrixWorld();
  f.update(1 / 60);
  assert.ok(f.camera.position.y < 2.05);
  const close = f.camera.position.z;
  roof.visible = false;
  f.update(1 / 60);
  assert.ok(f.camera.position.z > close && f.camera.position.z < 11);
  f.run(3);
  near(f.camera.position.z, 11.6);
});
