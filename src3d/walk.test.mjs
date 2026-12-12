import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { join } from 'node:path';
import test from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { previewHtml } from '../scripts/preview-walk.mjs';
import { createWalk } from './walk.js';

test('leaving a pending turn releases input, a late win updates the same walk, disposal detaches it', async t => {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { defaultView: window, createElement: () => null });
  const canvas = Object.assign(new EventTarget(), { ownerDocument: document });
  Object.assign(globalThis, { window, document });
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });

  // Step the scene without a GPU. Only the engine clock and renderer are replaced.
  const scene = new Scene();
  let frame;
  const engine = () => ({
    scene, camera: new PerspectiveCamera(),
    start(update) { frame = update; },
    dispose() { assert.equal(scene.children.length, 0); frame = null; },
  });
  const events = [];
  const result = Promise.withResolvers();
  const walk = createWalk({
    canvas,
    onPrompt: id => events.push(id),
    async onFocus(id) {
      walk.setActorState(id, 'speak');
      await result.promise;
      walk.setMarketComplete(true);
    },
    onLeave: () => events.push('left'),
  }, engine);
  t.after(walk.dispose);
  const player = scene.getObjectByName('player');
  const mouth = scene.getObjectByName('mali').getObjectByName('mouth');
  const closed = mouth.scale.y;
  assert.equal(walk.scene, scene);
  assert.ok(walk.anchors.some(anchor => anchor.type === 'cafePair'));
  assert.deepEqual(player.position.toArray(), [0, 0, 8]);
  assert.deepEqual(scene.getObjectByName('mali').position.toArray(), [0, 0, -1]);
  assert.deepEqual(scene.getObjectByName('barista').position.toArray(), [8, 0, -6]);
  const press = key => window.dispatchEvent(Object.assign(new Event('keydown'), {
    key, code: 'Key' + key.toUpperCase(),
  }));
  press('w');
  for (let i = 0; i < 110; i++) frame(0.05);
  press('e');
  frame(0.05);
  assert.ok(mouth.scale.y > closed);
  const counter = player.position.z;
  walk.leave();
  walk.leave();
  walk.setActorState('mali', 'speak');
  press('s');
  for (let i = 0; i < 20; i++) frame(0.05);
  assert.ok(player.position.z > counter + 1);
  assert.equal(mouth.scale.y, closed);
  assert.deepEqual(events, ['mali', null, 'left', 'mali', null]);
  assert.ok(scene.getObjectByName('Riverside Café'));
  result.resolve();
  await result.promise;
  assert.ok(scene.getObjectByName('Café • Open'));
  const arrows = scene.getObjectsByProperty('isInstancedMesh', true)
    .find(mesh => mesh.material.color.getHex() === 0xffd16a);
  assert.ok(arrows?.material.visible);
  walk.setMarketComplete(true, true);
  assert.equal(arrows.material.visible, false);
  player.position.set(8, 0, -4);
  frame(0);
  assert.equal(events.at(-1), 'barista');
  assert.ok(scene.getObjectByName('Café • Open'));
  walk.setMarketComplete(false);
  assert.equal(events.at(-1), null);
  assert.equal(arrows.material.visible, false);
  assert.ok(scene.getObjectByName('Riverside Café'));
  walk.dispose();
  walk.dispose();
  walk.setMarketComplete(true);
  assert.equal(frame, null);
  for (const type of ['keydown', 'keyup', 'blur', 'focus']) {
    assert.equal(getEventListeners(window, type).length, 0);
  }
  assert.equal(getEventListeners(canvas, 'pointerdown').length, 0);
});

// WALK_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node --test src3d/walk.test.mjs
// Set WALK_PROOF_DIR to also save the actual frames at each checkpoint.
test('offline WebGL2 walk from spawn to both counters, the temple and back',
  { skip: !process.env.WALK_CHROME, timeout: 180_000 }, async t => {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.WALK_CHROME, args: ['--enable-gpu'] });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true, viewport: { width: 960, height: 600 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', () => errors.push('Unexpected network request'));
    await page.setContent(await previewHtml());
    assert.deepEqual(errors, []);

    // Observe the rendered scene. All travel, camera and interaction input goes through Chrome.
    await page.evaluate(() => {
      const { scene } = window.walk;
      window.player = scene.getObjectByName('player');
      const knee = player.getObjectByName('left knee');
      window.bend = 0;
      scene.onAfterRender = (_, __, camera) => {
        window.view = camera;
        window.bend = Math.max(window.bend, knee.rotation.x);
      };
    });
    await page.waitForFunction(() => window.view !== undefined);
    const position = () => page.evaluate(() => ({ x: player.position.x, z: player.position.z }));
    const read = selector => page.locator(selector).textContent();
    const press = key => page.keyboard.press(key);
    async function proof(name) {
      const { x, z } = await position();
      const status = await read('#focus') || await read('#prompt') || 'no prompt';
      t.diagnostic(`${name} · x=${x.toFixed(3)} z=${z.toFixed(3)} · ${status} · visits=${await read('#visits')}`);
      if (process.env.WALK_PROOF_DIR) {
        await page.screenshot({ path: join(process.env.WALK_PROOF_DIR, name + '.png') });
      }
    }

    // Release just before the target to allow for deceleration. Wait on position, not wall time.
    async function move(key, axis, end, collision = false) {
      const dir = Math.sign(end - (await position())[axis]);
      const threshold = end - dir * (collision ? 0.001 : 0.13);
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([axis, dir, threshold]) => dir * (player.position[axis] - threshold) >= 0,
          [axis, dir, threshold], { timeout: 20_000 });
        if (collision) {
          await page.evaluate(async () => {
            for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
          });
        }
      } finally {
        await page.keyboard.up(key);
      }
      await page.evaluate(async () => {
        const previous = player.position.clone();
        do {
          previous.copy(player.position);
          await new Promise(requestAnimationFrame);
        } while (!previous.equals(player.position));
      });
      const value = (await position())[axis];
      assert.ok(Math.abs(value - end) < (collision ? 0.001 : 0.15), `${key}: expected ${axis}=${end}, got ${value}`);
    }

    async function look(yaw, dy) {
      const current = await page.evaluate(() => {
        const arm = view.position.clone().sub(player.position);
        return Math.atan2(arm.x, arm.z);
      });
      await page.mouse.move(480, 300);
      await page.mouse.down();
      await page.mouse.move(480 + (current - yaw) / 0.005, 300 + dy);
      await page.mouse.up();
    }

    const cdp = await page.context().newCDPSession(page);
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' });
    async function keys() {
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      return listeners.filter(l => l.type === 'keydown' || l.type === 'keyup').map(l => l.type).sort();
    }
    const bindings = ['keydown', 'keydown', 'keyup'];
    assert.deepEqual(await keys(), bindings);
    assert.deepEqual(await position(), { x: 0, z: 8 });
    await press('e');
    assert.equal(await read('#visits'), '0');
    assert.equal(await read('#prompt'), '');
    await proof('01-spawn');
    await move('w', 'z', 4);
    assert.ok(await page.evaluate(() => bend > 0.8));
    assert.equal(await read('#prompt'), '');
    await proof('02-approach');
    await move('ArrowUp', 'z', 0.465, true);
    assert.equal(await read('#prompt'), 'E  ·  Talk to Mali');
    await proof('03-counter');
    await move('s', 'z', 1);
    assert.ok(await page.evaluate(() => Math.cos(player.rotation.y) > 0.9));

    async function visits(id, first) {
      const before = await position();
      for (let i = first; i < first + 5; i++) {
        assert.match(await read('#prompt'), id === 'mali' ? /Mali/ : /barista/);
        await press('e');
        await press('e');
        assert.equal(await read('#visits'), String(i));
        assert.equal(await read('#prompt'), '');
        if (i === first) {
          await page.keyboard.down('s');
          await page.waitForFunction(id => {
            const npc = walk.scene.getObjectByName(id);
            const direction = npc.position.clone().sub(player.position).normalize();
            const facing = player.getWorldDirection(direction.clone()).dot(direction);
            const face = npc.getObjectByName('face').getWorldPosition(direction.clone()).project(view);
            const arm = view.position.clone().sub(player.position);
            return facing > 0.999 && arm.length() < 2.6 && arm.x > 0.45 &&
              Math.abs(face.x) < 0.1 && Math.abs(face.y) < 0.15 && Math.abs(face.z) < 1;
          }, id);
          await page.keyboard.up('s');
          await proof(id === 'mali' ? '04-mali' : '07-barista');
        }
        if (i === 5) {
          assert.ok(await page.evaluate(() => !!walk.scene.getObjectByName('Riverside Café')));
          await page.getByRole('button', { name: 'Simulate market win' }).click();
          assert.ok(await page.evaluate(() => !!walk.scene.getObjectByName('Café • Open')));
          assert.match(await read('#focus'), /Mali/);
        }
        await press('Escape');
        assert.equal(await read('#focus'), '');
        assert.deepEqual(await position(), before);
      }
      await page.waitForFunction(() => view.position.distanceTo(player.position) > 3.8);
      assert.deepEqual(await keys(), bindings);
    }
    await visits('mali', 1);
    assert.equal(await read('#prompt'), '');
    await move('d', 'x', 5);
    await proof('05-lit-route');
    await move('ArrowRight', 'x', 8);
    await move('w', 'z', -4);
    await proof('06-cafe');
    await visits('barista', 6);
    await look(0, 0);
    await move('d', 'x', 8.59, true);
    await proof('08-table');
    await move('s', 'z', -1.8);
    await move('d', 'x', 10.18, true);
    await proof('09-river');

    // Cross behind the stall. Look along the open diagonal before walking to the steps.
    await move('a', 'x', 3.6);
    await move('w', 'z', -3);
    const vista = await position();
    await look(Math.atan2(vista.x + 6, vista.z + 12), -120);
    await page.waitForFunction(() => {
      const spire = player.position.clone().set(-6, 5.7, -12).project(view);
      return Math.abs(spire.x) < 0.05 && Math.abs(spire.y) < 1 && Math.abs(spire.z) < 1;
    });
    await proof('10-vista');
    await look(0, 0);
    await move('a', 'x', -2.8);
    await move('w', 'z', -7);
    await move('a', 'x', -6);
    await move('w', 'z', -9.68, true);
    await proof('11-temple');
    await move('d', 'x', -3.5);
    await move('s', 'z', 1);
    await move('d', 'x', 0);
    await press('e');
    assert.equal(await read('#prompt'), '');
    assert.equal(await read('#visits'), '10');
    await proof('12-return-market');
    await move('ArrowDown', 'z', 8);
    assert.ok(Math.abs((await position()).x) < 0.2);
    await proof('13-return-spawn');
    assert.ok(await page.evaluate(() => walk.scene === player.parent &&
      document.querySelector('canvas').getContext('webgl2').getError() === 0));
    await page.evaluate(() => walk.dispose());
    assert.deepEqual(await keys(), []);
    assert.deepEqual(errors, []);
  });
