import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { boundaryConversation } from '../fixtures/adventures.mjs';
import { createGame } from '../lib/game.mjs';
import { buildWorld } from '../scripts/build-3d.mjs';
import { gameServer } from '../server.mjs';

test('the production entry ships all three styles and cleans up if WebGL2 fails at mount', async t => {
  // Build outside the served directory so parallel HTTP tests never race a rebuild.
  const root = await mkdtemp(join(await realpath(tmpdir()), 'level-one-world-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await symlink(import.meta.dirname, join(root, 'src3d'), 'dir');
  await buildWorld(root);
  const css = await readFile(join(root, 'build/world.css'), 'utf8');
  for (const selector of ['.world-view', '.lesson-hud', '.talk-panel']) assert.ok(css.includes(selector));
  const { mountWorld } = await import(pathToFileURL(join(root, 'build/world.js')));
  const host = {
    ownerDocument: {
      createElement() {
        return { ...host, setAttribute() {}, getContext: () => null, remove() { this.parent.child = null; } };
      },
    },
    append(node) { node.parent = this; this.child = node; },
  };
  const cancel = t.mock.fn();
  const onFallback = t.mock.fn();
  const dispose = mountWorld({ root: host, adventure: boundaryConversation().progress, api: { cancel }, onFallback });
  assert.equal(host.child, null);
  assert.equal(onFallback.mock.callCount(), 1);
  dispose();
  assert.equal(cancel.mock.callCount(), 1);
});

// npm run build:3d && WORLD_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node --test src3d/world.test.mjs
// Uses the real entry, renderer, HTTP game and voice player. No keys, recordings or remote providers.
test('Chrome completes both stops and restores the café win only for this adventure in this tab',
  { skip: !process.env.WORLD_CHROME, timeout: 120_000 }, async t => {
    const { chromium } = await import('playwright-core');
    const tone = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i',
      'sine=frequency=440:duration=0.8', '-f', 'mp3', 'pipe:1']);
    const confirm = Promise.withResolvers();
    const saving = Promise.withResolvers();
    const saves = [];
    const game = createGame({ saveProgress(row) {
      saves.push(row);
      saving.resolve();
      return confirm.promise;
    } });
    const speakers = [];
    const server = gameServer(null, {
      game, speak({ text, speaker }) {
        // Outage until the server issues the winning line. A real MP3 thereafter.
        if (!saves.length) return new Response(null, { status: 503 });
        speakers.push({ speaker, text });
        return new Response(tone, { headers: { 'Content-Type': 'audio/mpeg' } });
      },
    }).listen(0, '127.0.0.1');
    t.after(() => { confirm.resolve(false); server.close(); server.closeAllConnections(); });
    await once(server, 'listening');
    const browser = await chromium.launch({ executablePath: process.env.WORLD_CHROME, args: ['--enable-gpu'] });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    const calls = [];
    page.on('pageerror', error => errors.push(error.name));
    page.on('request', request => {
      if (request.method() === 'POST') calls.push(new URL(request.url()).pathname);
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        window.lastAudio = this;
        return play.call(this);
      };
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const read = selector => page.locator(selector).innerText();
    const press = key => page.keyboard.press(key);
    const bar = page.getByRole('progressbar');
    async function check(stage, stops = stage === 3 ? 1 : 0) {
      assert.equal(await bar.getAttribute('aria-valuenow'), String(stage));
      assert.equal(await bar.locator('.filled').count(), stage);
      assert.equal(await read('.world-score'), stops + ' / 2 stops complete');
      assert.equal(await read('.lesson-hud header strong'), stage + '/3');
      assert.doesNotMatch(await page.locator('.world-guide').textContent(), /temple/i);
      if (stops === 2) {
        assert.equal(await read('.world-destination'), 'Journey Complete!');
        assert.ok(await page.locator('.world-objective').isHidden());
        assert.ok(await page.locator('.world-complete .world-reset').isVisible());
        assert.ok(!(await page.locator('.world-guide').textContent()).includes(saves[0].cards[1].objective));
      }
    }
    async function approach(who) {
      await page.keyboard.down('w');
      try { await page.locator('.world-prompt', { hasText: who }).waitFor(); }
      finally { await page.keyboard.up('w'); }
      await press('e');
      await page.locator('.talk-input:enabled').waitFor();
      assert.equal(await read('.talk-name'), who);
    }
    async function reply(text) {
      await page.locator('.talk-input').fill(text);
      await press('Enter');
    }
    async function unobstructed() {
      assert.ok(await page.evaluate(() => {
        const mission = document.querySelector('.world-mission');
        const controls = document.querySelectorAll('.talk-panel :is(input, button), .world-actions button');
        return mission.scrollHeight <= mission.clientHeight &&
          document.elementFromPoint(innerWidth / 2, innerHeight / 2).matches('.world-view') &&
          [...controls].every(node => {
            const box = node.getBoundingClientRect();
            return !box.width || document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node;
          });
      }));
    }

    await page.goto('http://127.0.0.1:' + server.address().port);
    await button('I want to get better at saying no').click();
    await button('Plan my route').click();
    const canvas = await page.locator('.world-view').elementHandle();
    assert.deepEqual(await canvas.boundingBox(), { x: 0, y: 0, ...page.viewportSize() });
    assert.match(await read('.lesson-tip'), /Sample.*drive you/s);
    assert.match(await read('.world-objective'), /Decline the shift/);
    await check(0);
    await press('e');
    assert.equal(await page.locator('.talk-panel').count(), 0);
    await button('Got it').click();
    await button('Review').click();
    await check(1);
    await button('Hide').click();
    await approach('Mali');
    await page.getByText('Audio unavailable. Captions are on.').waitFor();
    assert.ok(await button('Mic unavailable').isDisabled());
    await reply('Maybe');
    await page.getByText('Try again', { exact: true }).waitFor();
    assert.match(await read('.lesson-tip'), /might cover/);
    await button('Ask coach').click();
    await page.locator('.talk-coach').waitFor();
    await check(2);
    await unobstructed();
    await press('Escape');
    await press('e');
    const answer = 'I cannot take the shift tonight.';
    await reply(answer);
    await saving.promise;
    await check(2);
    confirm.resolve(true);
    await page.getByText('Speaking', { exact: true }).waitFor();
    await check(3);
    await unobstructed();
    assert.equal(await read('.lesson-tip blockquote'), answer);
    assert.match(await read('.lesson-tip'), /Mali calls her sister/);
    assert.equal(await read('.world-objective'), saves[0].cards[1].objective);
    assert.match(await read('.world-objective'), /check what they understood/);
    assert.equal(speakers[0].speaker, 'mali');
    assert.equal(speakers[0].text, await read('.talk-reply'));
    await page.waitForFunction(() => window.lastAudio.ended);
    assert.ok(await page.locator('.talk-panel').isVisible());
    await press('Escape');
    await press('e');
    assert.equal(await page.locator('.talk-panel').count(), 0);
    assert.equal(await read('.world-destination'), 'Market complete — follow the arrows to the Café');

    // Cross the 8 m lane at 1.6 m/s, accounting for the engine's 50 ms frame cap.
    await page.keyboard.down('d');
    try {
      await page.evaluate(async () => {
        let previous = performance.now();
        for (let remaining = 4950; remaining > 0;) {
          const now = await new Promise(requestAnimationFrame);
          remaining -= Math.min(50, now - previous);
          previous = now;
        }
      });
    } finally { await page.keyboard.up('d'); }
    await approach('Barista');
    await unobstructed();
    assert.match(await read('.talk-reply'), /close the café/);
    assert.match(await read('.talk-practice'), /Your goal.*Decline/);
    assert.equal(await read('.talk-practice'), 'Your goal · ' + await read('.world-objective'));
    await check(3, 1);
    assert.equal(await page.locator('.talk-hint').count(), 0);
    await reply('No, I cannot stay.');
    await page.getByText(/ask someone else to close/).waitFor();
    assert.match(await read('.talk-practice'), /Practice complete.*Esc/);
    assert.ok(await page.locator('.talk-input').isHidden());
    assert.ok(await page.locator('.talk-mic').isHidden());
    await page.getByText('Speaking', { exact: true }).waitFor();
    assert.equal(speakers.at(-1).speaker, 'barista');
    await check(3, 2);
    await unobstructed();
    await button('Leave · Esc').click();
    assert.ok(await page.evaluate(() => window.lastAudio.paused));
    await check(3, 2);
    await press('e');
    assert.match(await read('.talk-reply'), /ask someone else/);
    assert.equal(calls.filter(path => path === '/api/cafe').length, 2);
    assert.equal(saves.length, 1);
    assert.deepEqual(saves[0].completed, ['market']);
    await check(3, 2);
    assert.ok(await canvas.evaluate(node => node.isConnected && document.querySelectorAll('canvas').length === 1 &&
      node.getContext('webgl2').getError() === 0));

    const restore = page.waitForResponse('**/api/progress');
    await page.reload();
    await page.locator('.world-view').waitFor();
    assert.deepEqual(await (await restore).json(), saves[0]);
    await check(3, 2);
    assert.equal(await page.locator('blockquote').count(), 0);
    assert.equal(calls.at(-1), '/api/progress');
    await page.evaluate(() => sessionStorage.setItem('level-one.cafe-complete', crypto.randomUUID()));
    await page.reload();
    await page.locator('.world-view').waitFor();
    await check(3, 1);
    assert.equal(await read('.world-objective'), saves[0].cards[1].objective);
    await button('New goal').click();
    assert.equal(await page.locator('.world, .lesson-hud, .talk-panel, link[href="/build/world.css"]').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('level-one.cafe-complete')), null);
    assert.deepEqual(errors, []);
  });
