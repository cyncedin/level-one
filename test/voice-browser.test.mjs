import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createGame } from '../lib/game.mjs';
import { refusal, viewport, walkThrough } from '../scripts/check-3d.mjs';
import { gameServer } from '../server.mjs';

// No device or provider access. Chrome still records real WebM and the game receives it over HTTP.
function syntheticMic() {
  const mic = window.micTest = { tracks: [], calls: 0, ready: 0 };
  const context = new AudioContext();
  navigator.mediaDevices.getUserMedia = async () => {
    mic.calls++;
    if (mic.deny) throw new DOMException('Denied', 'NotAllowedError');
    await context.resume();
    const source = context.createOscillator();
    const destination = context.createMediaStreamDestination();
    source.connect(destination);
    const id = mic.tracks.push(...destination.stream.getTracks());
    source.start();
    source.onended = () => { mic.ready = id; };
    source.stop(context.currentTime + 1);
    return destination.stream;
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    mic.audio = this;
    return play.call(this);
  };
}

const executablePath = process.env.DEMO_CHROME || process.env.WORLD_CHROME;
test('Chrome keeps drafts and protects Option and pointer turns with Mali and the barista',
  { skip: !executablePath, timeout: 120_000 }, async t => {
    const tone = execFileSync('ffmpeg', ['-loglevel', 'quiet', '-f', 'lavfi', '-i',
      'sine=frequency=440:duration=5', '-f', 'mp3', 'pipe:1']);
    const recognition = Promise.withResolvers();
    const answer = Promise.withResolvers();
    const saves = [];
    const game = createGame({
      saveProgress(record) {
        saves.push(structuredClone(record));
        return true;
      },
    });
    let clips = 0, turns = 0, cafeTurns = 0;
    const server = gameServer(null, {
      game: { ...game,
        async turn(...args) {
          if (++turns === 1) await answer.promise;
          return game.turn(...args);
        },
        cafe(...args) {
          if (args[2]) cafeTurns++;
          return game.cafe(...args);
        },
      },
      speak: () => new Response(tone, { headers: { 'Content-Type': 'audio/mpeg' } }),
      async transcribe({ bytes }) {
        const pcm = execFileSync('ffmpeg', ['-loglevel', 'quiet', '-f', 'webm', '-i', 'pipe:0',
          '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { input: bytes });
        assert.ok(pcm.length > 8000 && pcm.some(byte => byte > 0));
        if (++clips === 1) await recognition.promise;
        return { text: ['Maybe', '', refusal, 'No, I cannot stay.'][clips - 1] };
      },
    }).listen(0, '127.0.0.1');
    t.after(() => {
      recognition.resolve();
      answer.resolve();
      server.close();
      server.closeAllConnections();
    });
    await once(server, 'listening');
    const browser = await chromium.launch({ executablePath, args: ['--use-fake-device-for-media-stream'] });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    await page.addInitScript(syntheticMic);
    await page.goto('http://127.0.0.1:' + server.address().port);
    const { button, plan, learn, move, talk, progress, leave } = walkThrough(page);
    const status = text => page.locator('.talk-status', { hasText: text }).waitFor();
    const calls = () => page.evaluate(() => window.micTest.calls);
    const mic = page.locator('.talk-mic');
    const input = page.locator('.talk-input');
    const keys = page.keyboard;
    async function hold(pointer = false) {
      if (pointer) {
        await mic.hover();
        await page.mouse.down();
      } else await keys.down('Alt');
      await status('Listening…');
      await page.waitForFunction(() => window.micTest.ready === window.micTest.tracks.length);
    }
    async function blocked() {
      assert.ok(await mic.isDisabled());
      await keys.press('Alt', { delay: 300 });
      assert.equal(await calls(), 1);
    }

    const adventure = await plan();
    await learn();
    await move('w', 'Mali');
    await talk('Mali');
    await status('Speaking');
    assert.equal(await mic.getAttribute('aria-keyshortcuts'), 'Alt');
    await input.focus();
    await keys.type('two');
    await keys.press('Space');
    await keys.type(' words');
    await keys.press('ArrowLeft');
    const draft = () => input.evaluate(node => node.value === 'two  words' &&
      node.selectionStart === 9 && node.selectionEnd === 9 && document.activeElement === node);
    assert.ok(await draft());
    await keys.press('Alt');
    await status('Hold again');
    assert.equal(await calls(), 0);
    await hold();
    await keys.down('Alt'); // auto-repeat
    assert.ok(await draft());
    assert.ok(await page.evaluate(() => window.micTest.audio.paused));
    await keys.up('Alt');
    await status('Transcribing…');
    await blocked();
    assert.equal(clips, 1);
    recognition.resolve();
    await status('Thinking…');
    await blocked();
    answer.resolve();
    await status('Speaking');
    assert.equal(turns, 1);
    assert.ok(await draft());

    await button('Ask coach').focus();
    await keys.press('Space');
    await page.locator('.talk-coach').waitFor();
    await button('Mute').click();
    await button('Unmute').waitFor();
    await page.evaluate(() => { window.micTest.deny = true; });
    await keys.down('Alt');
    await status('Allow microphone access');
    await keys.up('Alt');
    await page.evaluate(() => { window.micTest.deny = false; });
    await hold();
    await keys.up('Alt');
    await status('Couldn’t transcribe');
    assert.ok(await input.isEnabled() && await mic.isEnabled());
    assert.ok(await input.evaluate(node => node.value === 'two  words'));
    await hold(true);
    await page.mouse.move(5, 5);
    await page.mouse.up();
    await page.locator('.lesson-hud [aria-valuenow="3"]').waitFor();
    await progress(3, 1);
    assert.equal(turns, 2);

    await leave();
    await move('d', 4950);
    await move('w', 'barista');
    await talk('Barista');
    await input.focus();
    await keys.down('Alt');
    await status('Listening…');
    await leave();
    await keys.up('Alt');
    await progress(3, 1);
    await talk('Barista');
    await progress(3, 1);
    await input.focus();
    await hold();
    const response = page.waitForResponse('**/api/cafe');
    await keys.up('Alt');
    const result = await response;
    assert.ok(result.ok());
    assert.equal((await result.json()).practice.state, 'complete');
    await page.locator('.talk-practice').filter({ hasText: /Practice complete.*Esc/ }).waitFor();
    await progress(3, 2);
    assert.equal(cafeTurns, 1);
    assert.equal(clips, 4);
    assert.ok(await page.evaluate(() => window.micTest.tracks.every(track => track.readyState === 'ended')));

    // A saved market can resume in either tab. Only this tab completed the café.
    assert.equal(saves.length, 1);
    assert.equal(saves[0].id, adventure.id);
    assert.deepEqual(saves[0].completed, ['market']);
    const restore = page.waitForResponse('**/api/progress');
    await page.reload();
    assert.deepEqual(await (await restore).json(), saves[0]);
    await progress(3, 2);
    const other = await context.newPage();
    await other.goto(page.url());
    await walkThrough(other).progress(3, 1);
    await other.close();
    await progress(3, 2);
    assert.deepEqual(errors, []);
  });
