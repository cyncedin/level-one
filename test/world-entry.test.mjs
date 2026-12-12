import assert from 'node:assert/strict';
import { getEventListeners, once } from 'node:events';
import { existsSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import { boundaryConversation, boundarySample } from '../fixtures/adventures.mjs';
import { mountAdventure } from '../public/adventure.js';
import { mountBrowser } from '../public/main.js';
import { demoServer } from '../server.mjs';

// A DOM and a scene boundary only. The shell, request client and voice adapter are real.
class Element extends EventTarget {
  children = [];
  constructor(tag, ownerDocument) {
    super();
    Object.assign(this, { tag, ownerDocument });
  }
  append(...items) {
    for (const item of items) {
      if (item instanceof Element) item.parent = this;
      this.children.push(item);
    }
  }
  prepend(...items) { this.children.unshift(...items); }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  remove() { this.parent.children = this.parent.children.filter(item => item !== this); }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  focus() { this.ownerDocument.activeElement = this; }
  get childElementCount() { return this.children.filter(item => item instanceof Element).length; }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(value) { this.replaceChildren(value); }
  nodes() { return [this, ...this.children.flatMap(item => item instanceof Element ? item.nodes() : [])]; }
  querySelector(selector) {
    return this.nodes().find(item => item.tag === selector || '.' + item.className === selector);
  }
}

function browser(t, {
  fetch, storage = new Map(), context = {}, css = 'load', importWorld, mountWorld, api,
} = {}) {
  const win = Object.assign(new EventTarget(), {
    fetch: t.mock.fn(fetch), navigator: {}, location: new URL('http://127.0.0.1/'),
    WebGL2RenderingContext: class {}, matchMedia: () => ({ matches: true }),
    localStorage: {
      getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  });
  const doc = Object.assign(new EventTarget(), { defaultView: win, documentElement: {} });
  doc.createElement = tag => {
    const node = new Element(tag, doc);
    if (tag === 'canvas') node.getContext = type => type === 'webgl2' && context;
    return node;
  };
  const elements = new Map();
  doc.getElementById = id => {
    if (!elements.has(id)) elements.set(id, doc.createElement(id));
    return elements.get(id);
  };
  const root = doc.getElementById('adventure');
  doc.head = doc.createElement('head');
  doc.head.append = link => {
    Element.prototype.append.call(doc.head, link);
    if (css) queueMicrotask(() => link['on' + css]());
  };
  const ready = Promise.withResolvers();
  const release = t.mock.fn();
  const mount = t.mock.fn(options => {
    ready.resolve(options);
    options.root.append(doc.createElement('canvas'));
    return mountWorld ? mountWorld(options) : release;
  });
  const load = t.mock.fn(importWorld ?? (async () => ({ mountWorld: mount })));
  const dispose = api
    ? mountAdventure(root, { api, loadWorld: async () => (await load()).mountWorld })
    : mountBrowser(doc, () => {}, { importWorld: load });
  t.after(dispose);
  function click(text) {
    const button = root.nodes().find(item => item.tag === 'button' && item.textContent === text);
    assert.ok(button && !button.disabled, text);
    button.onclick();
  }
  function enter(goal = 'Practise saying no') {
    root.querySelector('input').value = goal;
    root.querySelector('form').onsubmit({ preventDefault() {} });
  }
  function escape() { doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' })); }
  return { root, win, doc, storage, enter, escape, click, load, mount, release, ready: ready.promise, dispose };
}

test('a single goal waits for planning, then both bundle parts, and enters the world directly', async t => {
  const { learning, ...adventure } = boundarySample().adventure;
  const pending = Promise.withResolvers();
  const source = { title: 'Lesson', url: 'https://example.org/lesson' };
  const page = browser(t, { fetch: () => pending.promise, css: null });
  const { root, doc, win, load } = page;
  assert.equal(win.fetch.mock.callCount(), 0);
  page.enter();
  page.enter();
  assert.equal(win.fetch.mock.callCount(), 1);
  assert.match(root.textContent, /Checking sources and planning/);
  assert.doesNotMatch(root.textContent, /Researched|Meet Mali/);
  assert.equal(root.querySelector('input').disabled, true);
  assert.equal(load.mock.callCount(), 0);

  pending.resolve(Response.json({ ...adventure, mode: 'live', sources: [source] }));
  await settle();
  assert.match(root.textContent, /Researched lesson.*Opening the 3D walk/);
  assert.equal(load.mock.callCount(), 1);
  assert.deepEqual(load.mock.calls[0].arguments, ['/build/world.js']);
  assert.equal(page.mount.mock.callCount(), 0);
  const [link] = doc.head.children;
  assert.equal(link.rel, 'stylesheet');
  assert.equal(link.href, '/build/world.css');
  link.onload();
  const scene = await page.ready;
  assert.deepEqual(scene.adventure, { ...adventure, mode: 'live', sources: [source] });
  assert.ok(root.querySelector('canvas'));
  assert.doesNotMatch(root.textContent, /Meet Mali|Your reply|Play|Preview/);
  page.escape();
  assert.equal(page.release.mock.callCount(), 0);
  scene.onReset();
  assert.equal(page.release.mock.callCount(), 1);
  assert.equal(doc.head.childElementCount, 0);
  assert.equal(root.querySelector('input').placeholder, 'Your learning goal');
  scene.onFallback();
  assert.doesNotMatch(root.textContent, /Meet Mali/);
});

test('a timed-out plan aborts, retries the identical goal and ignores late research', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = Promise.withResolvers();
  const { adventure } = boundarySample();
  const page = browser(t, { fetch: () => first.promise });
  page.enter('Explain why rain forms');
  const { win, root } = page;
  const old = win.fetch.mock.calls[0].arguments[1];
  t.mock.timers.tick(29_999);
  assert.match(root.textContent, /Checking sources/);
  assert.doesNotMatch(root.textContent, /Researched|Sample|Retry/);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(old.signal.aborted, true);
  assert.match(root.textContent, /timed out.*Retry/);
  assert.equal(root.querySelector('input').value, 'Explain why rain forms');
  win.fetch.mock.mockImplementation(async () => Response.json(adventure));
  page.click('Retry');
  await page.ready;
  assert.deepEqual(win.fetch.mock.calls.map(call => JSON.parse(call.arguments[1].body)),
    [{ goal: 'Explain why rain forms' }, { goal: 'Explain why rain forms' }]);
  first.resolve(Response.json({ ...adventure, title: 'Late lesson' }));
  await settle();
  assert.equal(page.mount.mock.callCount(), 1);
  assert.doesNotMatch(root.textContent, /Late lesson/);
});

test('2D and Classic remain explicit choices, including retry of an unverified goal', async t => {
  const { adventure } = boundarySample();
  const page = browser(t, { fetch: async () => Response.json({ ...adventure, mode: 'live' }) });
  page.click('2D map');
  page.enter();
  await settle();
  assert.match(page.root.textContent, /Unverified lesson.*Retry research.*Meet Mali/);
  page.click('Retry research');
  await settle();
  const bodies = page.win.fetch.mock.calls.map(call => call.arguments[1].body);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(page.load.mock.callCount(), 0);
  page.click('Classic');
  assert.equal(page.doc.documentElement.lang, 'de');
  assert.equal(page.doc.getElementById('classic').hidden, false);
  assert.equal(page.root.textContent, '');
  page.win.location.hash = 'adventure';
  page.win.dispatchEvent(new Event('popstate'));
  assert.equal(page.doc.documentElement.lang, 'en');
  assert.equal(page.root.querySelector('input').placeholder, 'Your learning goal');
});

for (const [reason, options] of [
  ['no WebGL context', { context: null }],
  ['missing bundle', { importWorld: async () => { throw new Error('unavailable'); } }],
  ['missing export', { importWorld: async () => ({}) }],
  ['failed stylesheet', { css: 'error' }],
  ['renderer error', { mountWorld() { throw new Error('unavailable'); } }],
  ['fallback during mount', { mountWorld({ onFallback }) { onFallback(); return () => {}; } }],
]) {
  test(reason + ' reuses the same adventure in 2D without another POST', async t => {
    const { adventure } = boundarySample();
    const page = browser(t, { ...options, fetch: async () => Response.json(adventure) });
    page.enter();
    await settle();
    assert.match(page.root.textContent, /Sample adventure.*Continuing in 2D.*Meet Mali/);
    assert.ok(page.root.textContent.includes(adventure.title));
    assert.equal(page.win.fetch.mock.callCount(), 1);
    assert.equal(page.doc.head.childElementCount, 0);
    if (options.context === null) assert.equal(page.load.mock.callCount(), 0);
  });
}

for (const action of ['timeout', '2D map', 'New goal', 'Classic', 'pagehide']) {
  test(action + ' invalidates a pending world import and removes the stylesheet', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const module = Promise.withResolvers();
    const page = browser(t, { importWorld: () => module.promise, fetch: async () => Response.json(boundarySample().adventure) });
    page.enter();
    await settle();
    assert.match(page.root.textContent, /Opening the 3D walk/);
    if (action === 'timeout') t.mock.timers.tick(10_000);
    else if (action === 'pagehide') page.win.dispatchEvent(new Event('pagehide'));
    else page.click(action);
    const mountWorld = t.mock.fn();
    module.resolve({ mountWorld });
    await settle();
    assert.equal(mountWorld.mock.callCount(), 0);
    assert.equal(page.doc.head.childElementCount, 0);
    assert.equal(page.win.fetch.mock.callCount(), 1);
    if (action === 'timeout') assert.match(page.root.textContent, /too long.*Meet Mali/);
    if (action === '2D map') assert.match(page.root.textContent, /Meet Mali/);
    if (action === 'New goal') assert.equal(page.root.querySelector('input').placeholder, 'Your learning goal');
  });
}

test('the entry forwards optional indexed learning and feedback, and keeps a local win on fallback', async t => {
  // Stand in for the optional fields at the validated API boundary until #43 lands.
  const { adventure, steps: [step] } = boundaryConversation({ retry: false });
  adventure.mode = 'live';
  adventure.sources = [{ title: 'Reading', url: 'https://example.org/lesson' }];
  adventure.learning = {
    research: 'grounded',
    steps: adventure.cards.map(({ place, title }) => ({
      place, skill: title, principle: 'Give a clear answer.', example: 'I cannot drive tomorrow.', sourceIndexes: [0],
    })),
  };
  step.turn.feedback = 'Mali can make another plan.';
  step.turn.result.saved = false;
  const page = browser(t, { api: { create: async () => adventure, turn: async () => step.turn } });
  page.enter();
  const scene = await page.ready;
  assert.deepEqual(scene.adventure.learning, adventure.learning);
  assert.deepEqual(scene.adventure.sources, adventure.sources);
  const turn = await scene.api.turn(adventure.id, 'one', step.text);
  assert.equal(turn.feedback, step.turn.feedback);
  scene.onFallback();
  assert.equal(page.release.mock.callCount(), 1);
  assert.match(page.root.textContent, /1 \/ 3 complete.*Progress not saved/);
  assert.ok(page.root.textContent.includes(step.turn.result.next.objective));
  assert.doesNotMatch(page.root.textContent, /Meet Mali/);
});

test('unsafe links cannot reach the world or shift the citations of an indexed lesson', async t => {
  const { learning, ...adventure } = boundarySample().adventure;
  const source = { title: 'Reading', url: 'https://example.org/lesson' };
  adventure.mode = 'live';
  adventure.sources = [
    { title: 'Unsafe', url: 'javascript:alert(1)' },
    { title: 'Unsafe', url: 'https://demo@example.org/' },
    source,
  ];
  const api = { create: async () => adventure };
  const page = browser(t, { api });
  page.enter();
  const scene = await page.ready;
  assert.deepEqual(scene.adventure.sources, [source]);
  scene.onReset();
  adventure.learning = { research: 'grounded', steps: [{ sourceIndexes: [0] }] };
  page.enter();
  await settle();
  assert.match(page.root.textContent, /Could not finish.*Retry/);
  assert.doesNotMatch(page.root.textContent, /Researched|Unsafe/);
  assert.equal(page.mount.mock.callCount(), 1);
});

test('a switch to Classic during a turn cancels even a late parsed save and disposes the scene once', async t => {
  const { adventure, steps: [step] } = boundaryConversation({ retry: false });
  const result = Promise.withResolvers();
  const page = browser(t, { fetch: async url => url === '/api/adventures'
    ? Response.json(adventure) : { ok: true, json: () => result.promise } });
  page.enter();
  const scene = await page.ready;
  const answer = scene.api.turn(adventure.id, 'one', step.text);
  await settle();
  page.win.location.hash = 'classic';
  for (const event of ['popstate', 'hashchange']) page.win.dispatchEvent(new Event(event));
  assert.ok(page.win.fetch.mock.calls.at(-1).arguments[1].signal.aborted);
  result.resolve(step.turn);
  await assert.rejects(answer, { name: 'AbortError' });
  scene.onReset();
  scene.onFallback();
  assert.equal(page.release.mock.callCount(), 1);
  assert.equal(page.storage.size, 0);
  assert.equal(page.root.textContent, '');
  assert.equal(page.doc.documentElement.lang, 'de');
});

async function connect(t, clients = {}) {
  const server = demoServer({ exa: null, generateJSON: null, convex: null, ...clients }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  return (path, options) => fetch(base + path, options);
}

test('the demo HTTP server routes the public builds, actors and optional pack before static fallback', async t => {
  const request = await connect(t);
  for (const file of ['build/world.js', 'build/world.css',
    ...['player', 'mali', 'barista'].map(name => 'assets/district/actors/' + name + '.glb')]) {
    const response = await request('/' + file, { method: 'HEAD' });
    assert.equal(response.status, existsSync(new URL('../' + file, import.meta.url)) ? 200 : 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    if (response.ok) {
      const type = { js: 'text/javascript', css: 'text/css', glb: 'model/gltf-binary' }[file.split('.').at(-1)];
      assert.equal(response.headers.get('content-type').split(';')[0], type);
    }
  }
  for (const name of ['stall', 'lamp', 'palm', 'fern', 'ramen']) {
    const path = '/assets/district/' + name + '.glb';
    const response = await request(path, { method: 'HEAD' });
    assert.ok([200, 404].includes(response.status));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (response.ok) assert.equal(response.headers.get('content-type'), 'model/gltf-binary');
    assert.equal((await request(path, { method: 'HEAD', headers: { Origin: 'https://example.org' } })).status, 404);
  }
  assert.equal((await request('/assets/district/manifest.json')).status, 404);
  assert.equal((await request('/build/world.js.map')).status, 404);
  assert.equal((await request('/public/main.js')).status, 200);
});

test('the HTTP services save once, restore the public café and play both speakers without a mic',
  { timeout: 6000 }, async t => {
    const original = process.env;
    process.env = { ...original, ELEVENLABS_API_KEY: crypto.randomUUID(),
      ELEVENLABS_VOICE_ID: 'market-test', ELEVENLABS_BARISTA_VOICE_ID: 'cafe-test' };
    t.after(() => { process.env = original; });
    t.mock.method(console, 'info', () => {});
    const voices = [];
    let saved;
    const clients = {
      convex: {
        mutation: t.mock.fn((_ref, row) => { saved = structuredClone(row); return true; }),
        query: t.mock.fn((_ref, { id }) => id === saved.id ? saved : null),
      },
      speechRequest: async url => {
        voices.push(new URL(url).pathname.split('/').at(-2));
        return new Response('synthetic audio', { headers: { 'Content-Type': 'audio/mpeg' } });
      },
    };
    const first = browser(t, { fetch: await connect(t, clients) });
    first.enter();
    const { api, adventure, voice } = await first.ready;
    assert.equal(adventure.mode, 'sample');
    const { id, opening } = adventure;
    const pause = t.mock.fn();
    for (const [key, value] of Object.entries({
      document: first.doc, window: first.win, Audio: class { play() {} pause = pause; },
    })) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { value, configurable: true });
      t.after(() => {
        if (previous) Object.defineProperty(globalThis, key, previous);
        else delete globalThis[key];
      });
    }
    const mic = first.doc.createElement('button');
    const states = [];
    voice.bind(mic, () => assert.fail('no recorder'), state => states.push(state));
    assert.equal(mic.disabled, true);
    assert.equal(getEventListeners(first.win, 'keydown').length, 1);
    await voice.play(id, opening.lineId);
    assert.deepEqual(states, ['idle', 'speaking']);
    voice.stop();
    assert.equal(states.at(-1), 'idle');
    const turn = await api.turn(id, 'one', 'I can’t take the shift tonight');
    assert.equal(turn.result.saved, true);
    assert.deepEqual([...first.storage], [['level-one.resume', id]]);
    await voice.play(id, turn.reply.lineId);
    first.win.dispatchEvent(new Event('pagehide'));
    assert.equal(pause.mock.callCount(), 2);
    assert.equal(first.release.mock.callCount(), 1);
    assert.equal(first.doc.head.childElementCount, 0);
    assert.equal(getEventListeners(first.win, 'keydown').length, 0);

    // New DOM, service instances and server, with just the ID and the fake Convex row.
    const next = browser(t, { fetch: await connect(t, clients), storage: first.storage });
    const restored = await next.ready;
    assert.deepEqual(next.win.fetch.mock.calls.map(call => call.arguments[0]), ['/api/progress']);
    assert.deepEqual(restored.adventure, saved);
    assert.deepEqual(Object.keys(saved).sort(), ['cards', 'completed', 'id', 'title']);
    assert.deepEqual(saved.cards[1], turn.result.next);
    const greeting = await restored.api.cafe(id, 'hello', '');
    const answer = await restored.api.cafe(id, 'respond', 'No, I cannot stay.');
    assert.notEqual(greeting.reply.text, answer.reply.text);
    const speech = await restored.api.speech(id, greeting.reply.lineId);
    assert.equal(await speech.text(), 'synthetic audio');
    assert.deepEqual(voices, ['market-test', 'market-test', 'cafe-test']);
    assert.equal(clients.convex.mutation.mock.callCount(), 1);
    assert.deepEqual((await restored.api.progress(id)).completed, ['market']);
    restored.onReset();
    assert.equal(first.storage.size, 0);
    assert.equal(next.release.mock.callCount(), 1);
  });
