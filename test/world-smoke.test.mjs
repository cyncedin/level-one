import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { boundaryConversation } from '../fixtures/adventures.mjs';
import { createGame } from '../lib/game.mjs';
import { boundary, cafeDirections, refusal, viewport, walkThrough } from '../scripts/check-3d.mjs';
import { gameServer } from '../server.mjs';

// Run after npm run build:3d. No provider keys, microphone or live services required.
const options = { skip: !process.env.DEMO_CHROME, timeout: 120_000 };

async function open(t, args = []) {
  const server = gameServer(null, { game: createGame() }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const browser = await chromium.launch({ executablePath: process.env.DEMO_CHROME, args });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto('http://127.0.0.1:' + server.address().port);
  return page;
}

// Sample only the rendered canvas. DOM changes cannot stand in for camera travel.
async function frame(page) {
  return page.locator('.world-view').evaluate(canvas => new Promise(resolve => {
    requestAnimationFrame(() => {
      const ctx = new OffscreenCanvas(80, 50).getContext('2d');
      ctx.drawImage(canvas, 0, 0, 80, 50);
      resolve(Array.from(ctx.getImageData(0, 0, 80, 50).data));
    });
  }));
}

function change(a, b) {
  return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
}

test('sample walk, counter collision, two-way café and recovery without models or audio', options, async t => {
  const page = await open(t);
  const { button, read, progress, plan, learn, move, talk, hint, leave } = walkThrough(page);
  let missing = 0;
  await page.route('**/*.glb', route => {
    missing++;
    return route.fulfill({ status: 404 });
  });
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      globalThis.denied = true;
      throw new DOMException('Denied', 'NotAllowedError');
    };
  });
  const submit = async text => {
    await page.locator('.talk-input').fill(text);
    await page.locator('.talk-send').click();
    await page.locator('.talk-status').filter({ hasText: 'Audio unavailable' }).waitFor();
  };

  const adventure = await plan();
  assert.equal(adventure.mode, 'sample');
  assert.match(await read('.lesson-tip'), /Sample.*clear.*drive/is);
  assert.equal(await page.locator('.lesson-tip a').count(), 0);
  await learn();
  const canvas = await page.locator('.world-view').elementHandle();
  await page.keyboard.press('e');
  assert.equal(await page.locator('.talk-panel').count(), 0);
  const spawn = await frame(page);
  await move('w', 'Mali');
  // Keep pushing long enough to pass the counter and lose the prompt without collision.
  await move('w', 2100);
  const stopped = await frame(page);
  await move('w', 550);
  const still = await frame(page);
  const travel = change(spawn, stopped);
  assert.ok(travel > 5 && change(stopped, still) < travel / 4);
  assert.ok(missing > 0);
  await progress(1, 0);
  const tts = page.waitForResponse('**/api/speech');
  await talk('Mali');
  assert.equal((await tts).status(), 503);
  await page.locator('.talk-status').filter({ hasText: 'Captions are on' }).waitFor();
  await move('s', 700); // Locked while the camera approaches Mali.
  assert.ok(change(still, await frame(page)) > 5);
  await page.locator('.talk-input').focus();
  await page.keyboard.press('Space');
  assert.equal(await page.locator('.talk-input').inputValue(), ' ');
  assert.ok(!await page.evaluate(() => globalThis.denied));
  await page.keyboard.down('Alt');
  try {
    await page.waitForFunction(() => globalThis.denied, null, { timeout: 4_000 });
  } finally {
    await page.keyboard.up('Alt');
  }
  assert.ok(await page.evaluate(() => globalThis.denied));
  await progress(1, 0);
  await submit('Maybe');
  assert.match(await read('.lesson-tip [role=status]'), /Try again.*shift/is);
  await progress(2, 0);
  await hint();
  await hint();

  // Leave while a real coach request is pending, then release it after the panel is gone.
  const held = Promise.withResolvers();
  await page.route('**/api/hint', route => held.resolve(route), { times: 1 });
  await button('Ask coach').click();
  const request = await held.promise;
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await request.continue();
  await move('s', 1200);
  assert.equal(await page.locator('.talk-panel').count(), 0);
  assert.equal(await page.locator('.world-prompt').textContent(), '');
  await move('w', 'Mali');
  await talk('Mali');
  await progress(2, 0);
  await submit(refusal);
  await progress(3, 1);
  assert.match(await read('.lesson-tip'), /Not saved/);
  assert.match(await read('.world-objective'), /check what they understood/i);
  assert.equal((await read('.world-guide')).split(await read('.world-objective')).length, 2);
  assert.equal(await read('.world-destination'), cafeDirections);
  await leave();
  assert.equal(await read('.world-destination'), cafeDirections);
  await move('d', 4950);
  await move('w', 'barista');
  await talk('Barista');
  await progress(3, 1);
  assert.match(await read('.talk-practice'), /Your goal.*Decline/);
  assert.equal(await read('.talk-practice'), 'Your goal · ' + await read('.world-objective'));
  assert.match(await read('.talk-reply'), /\[Sample\].*close/i);
  const [cafe] = await Promise.all([page.waitForResponse('**/api/cafe'), submit('No, I cannot stay.')]);
  assert.equal((await cafe.json()).practice.state, 'complete');
  assert.match(await read('.talk-practice'), /Practice complete.*Esc/);
  assert.ok(await page.locator('.talk-input').isHidden());
  assert.ok(await page.locator('.talk-mic').isHidden());
  assert.match(await read('.talk-reply'), /ask someone else/i);
  await progress(3, 2);
  await leave();
  await progress(3, 2);
  assert.equal(await read('.world-prompt'), 'E · Review with the barista');
  await talk('Barista');
  assert.match(await read('.talk-practice'), /Practice complete.*Esc/);
  assert.ok(await page.locator('.talk-input').isHidden());
  await progress(3, 2);
  await leave();
  await move('s', 900);
  assert.equal(await page.locator('.world-prompt').textContent(), '');
  assert.ok(await canvas.evaluate(node => node === document.querySelector('.world-view')));
  assert.ok(await page.evaluate(() => !localStorage.getItem('level-one.resume')));

  await button('New goal').click();
  await plan();
  await learn();
  await move('w', 'Mali');
  await talk('Mali');
  await submit(refusal);
  await progress(3, 1);
  assert.match(await read('.world-objective'), /favour in return/i);
  await leave();
  await move('d', 4950);
  await move('w', 'barista');
  await talk('Barista');
  for (const state of ['active', 'active', 'review']) {
    const [turn] = await Promise.all([page.waitForResponse('**/api/cafe'), submit('Maybe.')]);
    assert.equal((await turn.json()).practice.state, state);
    await progress(3, 1);
  }
  assert.equal(await read('.world-destination'), 'Café practice incomplete');
  assert.match(await read('.world-objective'), /Choose Try again/);
  assert.ok(await page.locator('.talk-input').isHidden());
  await leave();
  await progress(3, 1);
  assert.match(await read('.world-objective'), /Press E.*Try again/);
  await talk('Barista');
  assert.ok(await page.locator('.talk-input').isHidden());
  await progress(3, 1);
});

test('the built world keeps the current coach, cited principle and next action in view at both stops', options, async t => {
  const page = await open(t);
  const { learn, move, talk, leave, progress, read } = walkThrough(page);
  const { adventure, steps } = boundaryConversation();
  const source = { title: 'Assertive communication and setting boundaries', url: 'https://example.org/assertiveness' };
  adventure.mode = 'live';
  adventure.sources = [{ title: 'Other topic', url: 'https://example.org/other' }, source];
  adventure.learning.research = 'grounded';
  adventure.learning.steps[0].sourceIndexes = [1];
  const principle = adventure.learning.steps[0].principle;
  const feedback = [
    '“Maybe” leaves Mali waiting. Tell her directly whether she should find another person.',
    'Your clear answer let Mali call her sister and arrange cover for tonight.',
    '“I wish I could” softens your refusal. Give the barista a direct answer without an excuse.',
    'You clearly declined the closing shift. The barista can now ask someone else.',
  ];
  // Use the shipped entry and controls with fixed public responses, without external providers.
  await page.setContent('<link rel="stylesheet" href="/build/world.css"><main></main>');
  await page.evaluate(async ({ adventure, steps, feedback }) => {
    const { mountWorld } = await import('/build/world.js');
    let marketTurn = 0, cafeTurn = 0;
    mountWorld({
      root: document.querySelector('main'), adventure,
      voice: { bind() {}, stop() {}, play() {} },
      api: {
        async turn() {
          return { ...steps[marketTurn].turn, feedback: feedback[marketTurn++] };
        },
        async cafe() {
          const i = cafeTurn++;
          return {
            reply: { lineId: 'cafe-' + i, text: ['Can you help me close?', 'Can I count on you?', 'I’ll ask someone else.'][i] },
            practice: { state: i === 2 ? 'complete' : 'active', goal: 'Decline the closing shift.',
              ...(i && { feedback: feedback[i + 1] }) },
          };
        },
      },
      onFallback() { throw new Error('World failed to mount'); },
    });
  }, { adventure, steps, feedback });

  async function reply(text, index, success) {
    await page.locator('.talk-input').fill(text);
    await page.keyboard.press('Enter');
    const coach = page.locator('.lesson-coach');
    await coach.filter({ hasText: feedback[index] }).waitFor();
    const current = await coach.innerText();
    assert.ok(current.includes(principle));
    assert.ok(current.includes(success ? 'Why it worked' : 'Try again'));
    assert.ok(!feedback.slice(0, index).some(message => current.includes(message)));
    assert.equal(await page.locator('.lesson-coach.lesson-success').count(), Number(success));
    const link = coach.getByRole('link', { name: source.title });
    assert.equal(await link.getAttribute('href'), source.url);
    for (const [width, height] of [[1366, 768], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      for (const selector of ['.world-destination', '.world-reset', '.lesson-coach', '.lesson-principle a']) {
        assert.ok(await page.locator(selector).evaluate(node => {
          const box = node.getBoundingClientRect();
          return box.width && box.height && [box.top + 1, box.bottom - 1].every(y =>
            node.contains(document.elementFromPoint(box.x + box.width / 2, y)));
        }), selector + ' clipped at ' + width + '×' + height);
      }
    }
  }

  await learn();
  await move('w', 'Mali');
  await talk('Mali');
  await reply(steps[0].text, 0, false);
  await progress(2, 0);
  await reply(steps[1].text, 1, true);
  await progress(3, 1);
  assert.equal(await read('.world-destination'), cafeDirections);
  await leave();
  await move('d', 4950);
  await move('w', 'barista');
  await talk('Barista');
  await reply('I wish I could, but unfortunately I can’t.', 2, false);
  await progress(3, 1);
  await reply('No, I cannot stay.', 3, true);
  await progress(3, 2);
});

test('planning timeout retries the goal and no WebGL continues in 2D', options, async t => {
  const page = await open(t, ['--disable-webgl']);
  await page.clock.install();
  const held = Promise.withResolvers();
  await page.route('**/api/adventures', route => held.resolve(route), { times: 1 });
  await page.getByRole('textbox', { name: 'Your learning goal' }).fill(boundary);
  await page.getByRole('button', { name: 'Plan my route' }).click();
  const stalled = await held.promise;
  await page.clock.fastForward(30_001);
  await page.getByText(/request timed out/i).waitFor();
  await stalled.abort();
  const retry = page.waitForRequest('**/api/adventures');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  assert.equal((await retry).postDataJSON().goal, boundary);
  await page.getByText(/WebGL 2 is unavailable.*Continuing in 2D/i).waitFor();
  assert.equal(await page.locator('.world-view').count(), 0);
  await page.getByRole('button', { name: 'Meet Mali' }).click();
  await page.getByRole('textbox', { name: 'Your reply to Mali' }).waitFor();
});
