import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Scene, Texture, Vector3 } from 'three';
import { mountProps } from './props.js';

function anchor(type, position = [0, 0, 0], yaw = 0) {
  return { type, position, yaw };
}

function model(x = 1, y = 1, z = 1) {
  const mesh = new Mesh(new BoxGeometry(x, y, z), new MeshStandardMaterial());
  mesh.position.set(3, -2, 5);
  return new Group().add(mesh);
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);
}

test('repeated placements share a load and GPU resources, released once', async () => {
  const scene = new Scene();
  const tree = model();
  const { geometry, material } = tree.children[0];
  const disposed = [];
  const bitmap = { close: () => disposed.push('image') };
  material.map = new Texture(bitmap);
  material.normalMap = material.map;
  for (const [name, resource] of Object.entries({ geometry, material, map: material.map })) {
    resource.addEventListener('dispose', () => disposed.push(name));
  }
  const anchors = [anchor('palm', [-5, 0, 2]), anchor('palm', [6, 0.1, -7], 1)];
  const requests = [];
  const cleanup = mountProps(scene, anchors, {
    async loadAsync(url) {
      requests.push(url);
      return { scene: tree };
    },
  });
  assert.equal(typeof cleanup, 'function');
  await setImmediate();
  assert.deepEqual(requests, ['/assets/district/palm.glb']);
  const trees = scene.getObjectsByProperty('name', 'palm');
  assert.equal(trees.length, 2);
  trees.forEach((prop, i) => {
    const { position: [x, y, z], yaw } = anchors[i];
    assert.equal(prop.rotation.y, yaw);
    assert.equal(prop.getObjectByProperty('isMesh', true).geometry, geometry);
    const box = new Box3().setFromObject(prop);
    near(box.min.y, y);
    near(box.max.y, y + 4.2);
    near(box.getCenter(new Vector3()).x, x);
    near(box.getCenter(new Vector3()).z, z);
  });
  cleanup();
  cleanup();
  assert.deepEqual(disposed.sort(), ['geometry', 'image', 'map', 'material']);
  assert.equal(scene.children.length, 0);
});

test('private 404s keep the blockout and load the real credited cup on a tabletop', async t => {
  const scene = new Scene();
  const anchors = ['palm', 'stall', 'lamp', 'fern', 'ramen', '../private', 'constructor'].map(type => anchor(type));
  const table = new Mesh(new BoxGeometry(1, 0.8, 1));
  table.position.set(7, 0.4, -5);
  scene.add(table);
  const surface = new Box3().setFromObject(table).max.y;
  const requests = [];
  const cup = await readFile(new URL('../assets/cafe/cup.glb', import.meta.url));
  // Node has no browser image decoder. Parse the real mesh and embedded texture bytes.
  globalThis.self = globalThis;
  globalThis.ProgressEvent = Event;
  globalThis.createImageBitmap = async () => ({ close() {} });
  t.after(() => {
    delete globalThis.self;
    delete globalThis.ProgressEvent;
    delete globalThis.createImageBitmap;
  });
  const BrowserRequest = globalThis.Request;
  const fetch = globalThis.fetch;
  globalThis.Request = class extends BrowserRequest {
    constructor(url, options) {
      super(new URL(url, 'http://localhost'), options);
    }
  };
  t.mock.method(globalThis, 'fetch', async request => {
    if (typeof request === 'string' && request.startsWith('blob:')) return fetch(request);
    const url = new URL(request.url).pathname;
    requests.push(url);
    return url === '/assets/cafe/cup.glb' ? new Response(cup) : new Response(null, { status: 404 });
  });
  t.after(() => { globalThis.Request = BrowserRequest; });
  const cleanup = mountProps(scene, [...anchors, anchor('cafePair', [7, surface, -5])]);
  await t.waitFor(() => assert.ok(scene.getObjectByName('cafePair')));
  assert.deepEqual(requests, [
    '/assets/district/palm.glb', '/assets/district/stall.glb', '/assets/district/lamp.glb',
    '/assets/district/fern.glb', '/assets/district/ramen.glb',
    '/assets/cafe/cafe-pair.glb', '/assets/cafe/cup.glb',
  ]);
  const bounds = new Box3().setFromObject(scene.getObjectByName('cafePair'), true);
  near(bounds.min.y, surface);
  near(bounds.max.y, surface + 0.12);
  cleanup();
  assert.deepEqual(scene.children, [table]);
});

test('travel stall faces the approach, food fits surfaces and a hanging lantern has support', async () => {
  const scene = new Scene();
  const assets = new Map([
    ['/assets/district/stall.glb', model(0.7, 1, 0.99)],
    ['/assets/district/lamp.glb', model(0.53, 1, 0.53)],
    ['/assets/district/ramen.glb', model(1, 0.7, 1)],
    ['/assets/cafe/cafe-pair.glb', model(1.5, 1, 1)],
  ]);
  const cleanup = mountProps(scene, [
    anchor('stall', [-4, 0, -1]), anchor('lamp', [2.99, 2.68, -0.35]),
    anchor('ramen', [1, 0.95, 0]), anchor('cafePair', [7, 0.8, -5]),
  ], { async loadAsync(url) { return { scene: assets.get(url) }; } });
  await setImmediate();
  const bounds = name => new Box3().setFromObject(scene.getObjectByName(name));
  scene.updateMatrixWorld();
  const stall = scene.getObjectByName('stall').getObjectByProperty('isMesh', true);
  near(new Vector3(1, 0, 0).transformDirection(stall.matrixWorld).z, 1);
  near(bounds('lamp').min.y, 2.12);
  near(bounds('lamp').max.y, 2.68);
  near(bounds('ramen').min.y, 0.95);
  near(bounds('ramen').getSize(new Vector3()).x, 0.26);
  near(bounds('cafePair').min.y, 0.8);
  near(bounds('cafePair').getSize(new Vector3()).x, 0.18);
  cleanup();
});

test('the travel streetlamp stands under the garland with its heads across the span', async () => {
  const scene = new Scene();
  const lamp = model(0.207, 1, 0.52);
  const cleanup = mountProps(scene, [anchor('lamp', [2.99, 2.68, -0.35])], {
    async loadAsync() { return { scene: lamp }; },
  });
  await setImmediate();
  const prop = scene.getObjectByName('lamp');
  const box = new Box3().setFromObject(prop, true);
  near(box.min.y, 0);
  near(box.max.y, 2.4);
  near(box.getCenter(new Vector3()).x, 2.99);
  near(box.getCenter(new Vector3()).z, -0.35);
  near(box.getSize(new Vector3()).x, 0.52 * 2.4);
  assert.ok(box.max.z < 0, 'leave the eastbound walk clear');
  assert.equal(prop.getObjectByProperty('isMesh', true).material.emissive.getHex(), 0);
  cleanup();
});

test('paper lanterns hang by the loop and share a gently glowing amber material', async () => {
  const scene = new Scene();
  const lantern = model(0.535, 1, 0.53);
  const anchors = [anchor('lamp', [2.99, 2.68, -0.35]), anchor('lamp', [5, 3, -2], 0.4)];
  const cleanup = mountProps(scene, anchors, {
    async loadAsync() { return { scene: lantern }; },
  });
  await setImmediate();
  const lamps = scene.getObjectsByProperty('name', 'lamp');
  assert.equal(lamps.length, 2);
  for (const [i, lamp] of lamps.entries()) {
    const [x, y, z] = anchors[i].position;
    const box = new Box3().setFromObject(lamp, true);
    near(box.max.y, y);
    near(box.min.y, y - 0.56);
    near(box.getCenter(new Vector3()).x, x);
    near(box.getCenter(new Vector3()).z, z);
    const { material } = lamp.getObjectByProperty('isMesh', true);
    assert.equal(material, lantern.children[0].material);
    const { r, g, b } = material.emissive;
    assert.ok(r > g && g > b && b >= 0);
    assert.ok(r * material.emissiveIntensity > 0 && r * material.emissiveIntensity < 0.3);
  }
  cleanup();
});

test('both stall pivots face east inside the reserved side stall footprint', async () => {
  for (const baked of [false, true]) {
    const scene = new Scene();
    const stall = baked ? model(0.726, 1, 0.944) : model(0.7, 1, 0.993);
    if (baked) stall.children[0].rotation.y = -Math.PI / 2;
    const cleanup = mountProps(scene, [anchor('stall', [-6, 0, 2], Math.PI / 2)], {
      async loadAsync() { return { scene: stall }; },
    });
    await setImmediate();
    const prop = scene.getObjectByName('stall');
    const box = new Box3().setFromObject(prop, true);
    near(box.min.y, 0);
    assert.ok(box.min.x >= -7.3 && box.max.x <= -4.7);
    assert.ok(box.min.z >= 0.1 && box.max.z <= 3.9);
    const counter = prop.getObjectByProperty('isMesh', true);
    near(new Vector3(1, 0, 0).transformDirection(counter.matrixWorld).x, 1);
    cleanup();
  }
});

test('destroyed scenes discard late arrivals and never start a cup retry', async () => {
  const scene = new Scene();
  const late = Promise.withResolvers();
  const failed = Promise.withResolvers();
  const requests = [];
  const tree = model();
  let released = false;
  tree.children[0].geometry.addEventListener('dispose', () => { released = true; });
  const cleanup = mountProps(scene, [anchor('palm'), anchor('cafePair')], {
    loadAsync(url) {
      requests.push(url);
      return url.includes('palm') ? late.promise : failed.promise;
    },
  });
  cleanup();
  late.resolve({ scene: tree });
  failed.reject(new Error('404'));
  await setImmediate();
  assert.equal(released, true);
  assert.equal(scene.children.length, 0);
  assert.deepEqual(requests, ['/assets/district/palm.glb', '/assets/cafe/cafe-pair.glb']);
});
