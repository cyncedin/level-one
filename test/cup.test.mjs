import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { cup } from '../public/cup.js';

test('only the verified, self-contained MEXTY cup and its credit ship', () => {
  const dir = new URL('../assets/cafe/', import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), ['CREDITS.md', 'cup.glb']);
  const data = readFileSync(new URL('cup.glb', dir));
  assert.equal(data.length, 469828);
  assert.equal(data.toString('ascii', 0, 4), 'glTF');
  assert.equal(data.readUInt32LE(4), 2);
  assert.equal(data.readUInt32LE(8), data.length);
  assert.equal(createHash('sha256').update(data).digest('hex'),
    'ba2ae1c1e836ade7ac704f70b494cc952c671b8e6acca4b73d812f10cfdb5ecb');
  const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
  assert.ok([...json.buffers, ...json.images].every(item => !item.uri));
});

class Element extends EventTarget {
  children = [];
  append(...items) {
    for (const item of items) {
      item.parent = this;
      this.children.push(item);
    }
  }
  remove() {
    this.parent.children = this.parent.children.filter(child => child !== this);
  }
  setAttribute(name, value) { this[name] = value; }
}

function card({ hostname = 'localhost', reduced = false, webgl = true, registered = true } = {}) {
  let intersect;
  const win = {
    location: { hostname },
    matchMedia: () => ({ matches: reduced }),
    WebGL2RenderingContext: webgl,
    customElements: { get: () => registered && Element },
    IntersectionObserver: class {
      constructor(callback) { intersect = () => callback([{ isIntersecting: true }]); }
      observe() {}
      disconnect() {}
    },
  };
  const container = new Element();
  container.ownerDocument = { defaultView: win, createElement: () => new Element() };
  const pin = new Element();
  container.append(pin);
  const cleanup = cup(container);
  return { cleanup, intersect, figure: container.children[1],
    checkPin: () => assert.deepEqual(container.children, [pin]) };
}

test('mounts lazily and retries a missing pair in the same viewer', () => {
  const { figure, intersect, cleanup, checkPin } = card();
  assert.equal(figure.children.length, 0);
  intersect();
  const [viewer, credit] = figure.children;
  assert.equal(viewer.src, '/assets/cafe/cafe-pair.glb');
  assert.match(viewer.alt, /cinnamon roll/);
  viewer.dispatchEvent(new Event('error'));
  assert.equal(viewer.src, '/assets/cafe/cup.glb');
  assert.equal(viewer.alt, 'Coffee cup');
  viewer.dispatchEvent(new Event('load'));
  assert.equal(credit.hidden, false);
  assert.ok(readFileSync(new URL('../assets/cafe/CREDITS.md', import.meta.url), 'utf8')
    .includes(credit.textContent));
  cleanup();
  checkPin();
});

test('outside loopback only requests the cup and leaves the pin on failure', () => {
  const { figure, intersect, checkPin } = card({ hostname: 'demo.example' });
  intersect();
  const [viewer] = figure.children;
  assert.equal(viewer.src, '/assets/cafe/cup.glb');
  viewer.dispatchEvent(new Event('error'));
  checkPin();
});

test('reduced motion, missing WebGL and early cleanup leave the card intact', () => {
  for (const options of [{ reduced: true }, { webgl: false }]) {
    const { checkPin, cleanup } = card(options);
    checkPin();
    cleanup();
  }
  const { cleanup, intersect, figure, checkPin } = card();
  cleanup();
  intersect();
  assert.equal(figure.children.length, 0);
  checkPin();
});

test('unavailable viewer module fails quietly offline', async () => {
  const { intersect, checkPin } = card({ registered: false });
  intersect();
  await new Promise(resolve => setImmediate(resolve));
  checkPin();
});
