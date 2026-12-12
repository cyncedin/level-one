import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import * as THREE from 'three';
import { createEngine } from './engine.js';

// Use real Three.js objects. Replace only the GPU and the browser clock/layout.
function browser(rendererFeatures = {}) {
  let id = 0, observe;
  const pending = new Map();
  const calls = [];
  const gl = {
    lost: false, isContextLost() { return this.lost; },
    UNPACK_FLIP_Y_WEBGL: 'flip', UNPACK_PREMULTIPLY_ALPHA_WEBGL: 'premultiply',
    pixelStorei(key, value) { this[key] = value; },
    flip: true, premultiply: true,
  };
  const win = Object.assign(new EventTarget(), {
    devicePixelRatio: 3,
    requestAnimationFrame(fn) { pending.set(id, fn); return id++; },
    cancelAnimationFrame(key) { pending.delete(key); },
    ResizeObserver: class {
      constructor(fn) { observe = fn; }
      observe(target) { assert.equal(target, canvas); }
      disconnect() { calls.push('disconnect'); }
    },
  });
  const doc = Object.assign(new EventTarget(), { defaultView: win, hidden: false });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc, clientWidth: 800, clientHeight: 400,
    getContext(type) { assert.equal(type, 'webgl2'); return gl; },
  });
  class Renderer {
    shadowMap = {};
    info = { memory: { textures: 0 }, programs: [] };
    constructor(options) {
      assert.equal(options.canvas, canvas);
      assert.equal(options.context, gl);
      assert.ok(!gl.flip && !gl.premultiply);
      Object.assign(this, rendererFeatures);
    }
    setDrawingBufferSize(...size) { calls.push(size); }
    render(scene, camera) { calls.push([scene, camera]); }
    resetState() { calls.push('reset'); }
    dispose() { calls.push('dispose'); }
  }
  function tick(time) {
    assert.equal(pending.size, 1);
    const [[key, fn]] = pending;
    pending.delete(key);
    fn(time);
  }
  const mount = () => createEngine(canvas, /** @type {typeof THREE.WebGLRenderer} */ (Renderer));
  return { canvas, doc, win, gl, calls, pending, tick, resize: () => observe(), mount };
}

async function demoHtml() {
  const { build } = await import('esbuild');
  const { outputFiles } = await build({
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `import { createEngine } from './engine.js';
        import { buildDistrict } from './district.js';
        import { createActor } from './actor.js';
        import { createControls } from './controls.js';
        import { createInteraction } from './interaction.js';
        (${demo})(createEngine, buildDistrict, createActor, createControls, createInteraction);`,
    },
    bundle: true, minify: true, write: false,
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Level One · Engine check</title>
    <style>
      body { margin: 0; background: #112736; color: #fff1d6; font: 15px/1.5 system-ui }
      canvas { display: block; width: 100vw; height: 100dvh; touch-action: none }
      aside { position: fixed; left: 1rem; bottom: 1rem; right: 1rem; display: flex;
        align-items: center; gap: .6rem; flex-wrap: wrap; width: fit-content;
        background: #241c32ee; border-radius: .8rem; padding: .7rem 1rem }
      output { margin-right: .6rem }
      button { background: #ffcb7f; border: 0; border-radius: .45rem; color: #241c32;
        font: inherit; font-weight: bold; padding: .4rem .75rem; cursor: pointer }
      #restart { background: #fff1d6 }
    </style>
    <canvas aria-label="Chiang Mai night market"></canvas>
    <aside><output></output><button id="preview"></button><button id="restart">Restart</button></aside>
    <script>${outputFiles[0].text}</script></html>\n`;
}

if (process.argv[2] === '--demo') {
  process.stdout.write(await demoHtml());
} else {
  test('unavailable WebGL2 fails before installing a loop or observers', () => {
    const { canvas, gl, mount, calls, pending } = browser();
    gl.lost = true;
    assert.throws(mount, /WebGL2/);
    canvas.getContext = () => null;
    assert.throws(mount, /WebGL2/);
    assert.deepEqual(calls, []);
    assert.equal(pending.size, 0);
  });

  test('one update precedes each render, even after repeated starts and long gaps', () => {
    const { mount, calls, pending, tick } = browser();
    const { scene, camera, start, dispose } = mount();
    assert.ok(scene.isScene && camera.isPerspectiveCamera);
    assert.equal(pending.size, 0);
    start(() => assert.fail('replaced callback'));
    start(dt => calls.push(dt));
    for (const time of [0, 16, 5016, 5036]) tick(time);
    const draw = [scene, camera];
    assert.deepEqual(calls.slice(1), [0, draw, 0.016, draw, 0.05, draw, 0.02, draw]);
    dispose();
    assert.equal(pending.size, 0);
  });

  test('CSS resize, zero size and pixel density update the buffer and projection', () => {
    const { canvas, win, calls, mount, pending, resize, tick } = browser();
    const { camera, start, dispose } = mount();
    assert.deepEqual(calls, [[800, 400, 2]]);
    assert.equal(camera.aspect, 2);
    const before = camera.projectionMatrix.clone();
    start(() => {});
    canvas.clientWidth = 0;
    resize();
    assert.equal(pending.size, 0);
    assert.ok(camera.projectionMatrix.equals(before));
    canvas.clientWidth = 400;
    resize();
    assert.equal(pending.size, 1);
    assert.equal(camera.aspect, 1);
    assert.ok(!camera.projectionMatrix.equals(before));
    win.devicePixelRatio = 1.25;
    win.dispatchEvent(new Event('resize'));
    resize();
    assert.deepEqual(calls, [[800, 400, 2], [400, 400, 2], [400, 400, 1.25]]);
    win.devicePixelRatio = 4;
    tick(100);
    assert.deepEqual(calls[3], [400, 400, 2]);
    assert.equal(pending.size, 1);
    dispose();
  });

  test('visibility and WebGL context pauses overlap and resume without a time jump', () => {
    const { canvas, doc, gl, mount, pending, tick } = browser();
    const steps = [];
    const { start, dispose } = mount();
    doc.hidden = true;
    start(dt => steps.push(dt));
    assert.equal(pending.size, 0);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    tick(100);
    tick(125);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(pending.size, 0);
    gl.lost = true;
    canvas.dispatchEvent(new Event('webglcontextlost'));
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(pending.size, 0);
    gl.lost = false;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    tick(10000);
    tick(10010);
    assert.deepEqual(steps, [0, 0.025, 0, 0.01]);
    dispose();
  });

  test('dispose releases shared GPU resources once, removes listeners and allows remount', () => {
    const { mount, calls, pending, tick, resize, canvas, doc, win } = browser();
    const { scene, start, dispose } = mount();
    const geometry = new THREE.BoxGeometry();
    const map = new THREE.Texture();
    const paint = new THREE.MeshStandardMaterial({ map });
    const mask = new THREE.Texture();
    const shader = new THREE.ShaderMaterial({ uniforms: { maps: { value: [map, mask] } } });
    const instances = new THREE.InstancedMesh(geometry, paint, 2);
    scene.add(instances, new THREE.Mesh(geometry, [paint, shader]));
    scene.environment = map;
    const released = [];
    const resources = [geometry, map, paint, mask, shader, instances];
    function watch(item) {
      item.addEventListener('dispose', () => released.push(item));
    }
    resources.forEach(watch);
    start(() => assert.fail('stale update'));
    dispose();
    dispose();
    start(() => assert.fail('disposed engine'));
    canvas.clientHeight = 600;
    resize();
    assert.equal(pending.size, 0);
    assert.deepEqual(calls, [[800, 400, 2], 'disconnect', 'reset', 'dispose']);
    assert.deepEqual(scene.children, []);
    assert.equal(scene.environment, null);
    assert.equal(released.length, resources.length);
    assert.deepEqual(new Set(released), new Set(resources));
    assert.equal(getEventListeners(win, 'resize').length, 0);
    assert.equal(getEventListeners(doc, 'visibilitychange').length, 0);
    assert.equal(getEventListeners(canvas, 'webglcontextlost').length, 0);
    assert.equal(getEventListeners(canvas, 'webglcontextrestored').length, 0);
    const next = mount();
    next.start(next.dispose);
    tick(1000);
    assert.equal(pending.size, 0);
    assert.deepEqual(calls.slice(4), [[800, 600, 2], 'disconnect', 'reset', 'dispose']);
  });

  test('renderer lighting and shadow resources are released after components unmount', () => {
    const lighting = new THREE.Texture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const releases = [];
    lighting.addEventListener('dispose', () => releases.push('lighting'));
    const list = { opaque: [mesh], transmissive: [], transparent: [] };
    const { mount, tick } = browser({
      info: { memory: { textures: 1 }, programs: [{ destroy: () => releases.push('shadow') }] },
      renderLists: { get: () => list },
      properties: { get: () => ({ uniforms: { dfgLUT: { value: lighting } } }) },
    });
    const { scene, start, dispose } = mount();
    scene.add(mesh);
    start(() => {});
    tick(0);
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    list.opaque.length = 0;
    dispose();
    assert.deepEqual(releases, ['lighting', 'shadow']);
  });

  test('offline WebGL2 survives the café sign change, context restoration and restart',
    { skip: !process.env.ENGINE_CHROME, timeout: 15000 }, async t => {
      const { chromium } = await import('playwright-core');
      const browser = await chromium.launch({ executablePath: process.env.ENGINE_CHROME, args: ['--enable-gpu'] });
      t.after(() => browser.close());
      const page = await browser.newPage({
        offline: true, viewport: { width: 640, height: 400 }, deviceScaleFactor: 3,
      });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => errors.push(request.url()));
      await page.setContent(await demoHtml());
      async function checkDraw() {
        const sample = await page.evaluate(async () => {
          const gl = document.querySelector('canvas').getContext('webgl2');
          if (!gl) throw new Error('Test browser needs WebGL2');
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const width = gl.drawingBufferWidth;
          const row = new Uint8Array(width * 4);
          gl.readPixels(0, gl.drawingBufferHeight / 2, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
          return { width, colors: new Set(new Uint32Array(row.buffer)).size, error: gl.getError() };
        });
        assert.equal(sample.error, 0);
        assert.equal(sample.width, 1280);
        assert.ok(sample.colors > 1, 'the centre scanline should contain visible geometry');
      }
      await checkDraw();
      await page.getByRole('button', { name: 'Preview café' }).click();
      await checkDraw();
      await page.getByRole('button', { name: 'Restart' }).click();
      await checkDraw();
      await page.evaluate(async () => {
        const canvas = document.querySelector('canvas');
        const extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
        if (!extension) return;
        const next = type => new Promise(resolve => canvas.addEventListener(type, resolve, { once: true }));
        const lost = next('webglcontextlost');
        extension.loseContext();
        await lost;
        await new Promise(resolve => requestAnimationFrame(resolve));
        const restored = next('webglcontextrestored');
        extension.restoreContext();
        await restored;
      });
      await checkDraw();
      await page.getByRole('button', { name: 'Restart' }).click();
      await checkDraw();
      assert.deepEqual(errors, []);
    });
}

// No GLBs, dialogue or scoring. Preview switches just the lights and focus target.
function demo(createEngine, buildDistrict, createActor, createControls, createInteraction) {
  const canvas = document.querySelector('canvas');
  const hint = document.querySelector('output');
  const preview = document.getElementById('preview');
  const walk = 'WASD or arrows to walk · Drag to look';
  let cleanup;

  function restart() {
    cleanup?.();
    const { scene, camera, start, dispose } = createEngine(canvas);
    const district = buildDistrict(scene);
    function actor(kind, x, z) {
      const rig = createActor(kind);
      rig.root.position.set(x, 0, z);
      scene.add(rig.root);
      return rig;
    }
    const player = actor('player', 0, 8);
    const mali = actor('mali', 0, -1);
    const barista = actor('barista', 8, -6);
    const npcs = { mali: mali.root, barista: barista.root };
    const controls = createControls({ canvas, camera, player: player.root, colliders: district.colliders });
    let focused = null, cafe = false;
    hint.textContent = walk;
    const interaction = createInteraction({
      player: player.root, npcs,
      onPrompt(id) {
        hint.textContent = id ? 'E to focus on ' + (id === 'mali' ? 'Mali' : 'the barista') : walk;
      },
      onFocus(id) {
        focused = id;
        controls.focus(npcs[id]);
        hint.textContent = 'Escape to return to walking';
      },
      onLeave() {
        focused = null;
        controls.focus(null);
        hint.textContent = walk;
      },
    });
    preview.textContent = 'Preview café';
    preview.onclick = () => {
      interaction.leave();
      cafe = !cafe;
      district.setMarketComplete(cafe);
      interaction.setCompleted(cafe);
      preview.textContent = cafe ? 'Preview market' : 'Preview café';
    };
    start(dt => {
      const speed = controls.update(dt);
      interaction.update();
      player.update(dt, { speed, state: speed ? 'walk' : 'idle', target: null });
      const target = player.root.position;
      mali.update(dt, { speed: 0, state: focused === 'mali' ? 'listen' : 'idle', target });
      barista.update(dt, { speed: 0, state: focused === 'barista' ? 'listen' : 'idle', target });
      district.update(dt);
    });
    cleanup = () => {
      for (const part of [interaction, controls, player, mali, barista, district]) part.dispose();
      dispose();
    };
  }

  document.getElementById('restart').onclick = restart;
  try {
    restart();
  } catch (error) {
    document.querySelector('aside').textContent = error.message;
    throw error;
  }
}
