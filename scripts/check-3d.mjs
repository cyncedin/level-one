// Rehearse the production entry. Only the game page submits requests or moves the player.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

export const boundary = 'I want to get better at saying no';
export const refusal = 'No, I cannot take the shift tonight.';
export const viewport = { width: 1280, height: 800 };
const defaultGoal = "I'm trying to learn to say no";
export const cafeDirections = 'Market complete — follow the arrows to the Café';
const cleanEnv = { HOME: process.env.HOME, PATH: process.env.PATH, TMPDIR: tmpdir() };

/** @param {import('playwright-core').Page} page */
export function walkThrough(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  const read = selector => page.locator(selector).innerText();

  async function progress(lesson, stops) {
    const bar = page.locator('.lesson-hud [role=progressbar]');
    await bar.waitFor();
    assert.equal(await bar.getAttribute('aria-valuemax'), '3');
    assert.equal(await bar.getAttribute('aria-valuenow'), String(lesson));
    assert.equal(await bar.locator('.filled').count(), lesson);
    assert.deepEqual(await bar.locator('span').allTextContents(), ['Learn', 'Practise', 'Apply']);
    assert.equal(await read('.lesson-hud header strong'), lesson + '/3');
    assert.equal(await read('.world-score'), stops + ' / 2 stops complete');
    assert.equal(await page.locator('.lesson-tip > details').count(), 0);
    assert.doesNotMatch(await page.locator('.world-guide').textContent(), /\btemple\b/i);
    const destination = await read('.world-destination');
    if (stops === 2) {
      assert.equal(destination, 'Journey Complete!');
      assert.ok(await page.locator('.world-objective').isHidden());
      assert.equal(await page.locator('.world-objective').textContent(), '');
      assert.ok(await button('New goal').isVisible());
    } else {
      assert.notEqual(destination, 'Journey Complete!');
    }
  }

  async function plan(goal = boundary) {
    const input = page.getByRole('textbox', { name: 'Your learning goal' });
    if (goal === defaultGoal) assert.equal(await input.inputValue(), defaultGoal);
    else await input.fill(goal);
    const response = page.waitForResponse('**/api/adventures');
    await button('Plan my route').click();
    const created = await response;
    assert.equal(created.request().postDataJSON().goal, goal);
    const adventure = await created.json();
    await page.locator('.world-view').waitFor();
    await progress(0, 0);
    if (goal === boundary || goal === defaultGoal) {
      assert.match(await read('.world-destination'), /Mali/);
      assert.match(await read('.world-objective'), /decline the shift/i);
    }
    return adventure;
  }

  async function learn() {
    await button('Got it').click();
    await progress(1, 0);
  }

  // Use the same 50 ms cap as the engine to time the eastbound stretch on slow GPUs.
  // FPS uses real elapsed time, including dropped frames. Never set a scene coordinate.
  async function move(key, until) {
    await page.keyboard.down(key);
    try {
      /** @type {{frames:number, ms:number, fps:number}} */
      const sample = await page.evaluate(target => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Walk did not reach target')), 25_000);
        let first, last, elapsed = 0, frames = 0;
        function tick(now) {
          if (first === undefined) first = now;
          else {
            elapsed += Math.min(50, now - last);
            frames++;
          }
          last = now;
          if (typeof target === 'number' ? elapsed >= target :
              document.querySelector('.world-prompt')?.textContent.includes(target)) {
            clearTimeout(timer);
            const ms = Math.round(now - first);
            resolve({ frames, ms, fps: Number((frames * 1000 / ms).toFixed(1)) });
          } else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }), until);
      assert.ok(sample.frames > 0);
      return sample;
    } finally {
      await page.keyboard.up(key);
    }
  }

  async function talk(name) {
    assert.ok((await read('.world-prompt')).toLowerCase().includes(name.toLowerCase()));
    await page.keyboard.press('e');
    assert.equal(await read('.talk-name'), name);
    await page.locator('.talk-reply').waitFor();
  }

  async function hint() {
    const response = page.waitForResponse('**/api/hint');
    await button('Ask coach').click();
    assert.ok((await response).ok());
    await page.locator('.talk-hint:enabled').waitFor();
    assert.ok((await read('.talk-coach')).includes('?'));
    await progress(2, 0);
  }

  async function leave() {
    await page.keyboard.press('Escape');
    await page.locator('.talk-panel').waitFor({ state: 'detached' });
    await page.locator('.world-view').waitFor();
  }

  return { button, read, progress, plan, learn, move, talk, hint, leave };
}

// Only synthetic input touches disk, briefly, in a private temporary directory.
function synthesize(text) {
  const dir = mkdtempSync(join(tmpdir(), 'level-one-'));
  const input = join(dir, 'voice.aiff');
  try {
    execFileSync('say', ['-v', 'Samantha', '-r', '155', '-o', input, text], { env: cleanEnv });
    return execFileSync('ffmpeg', ['-v', 'quiet', '-i', input, '-ac', '1', '-ar', '24000',
      '-f', 's16le', 'pipe:1'], { env: cleanEnv }).toString('base64');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Runs in Chrome. Supply a mic track, leaving MediaRecorder, WebM and transcription intact.
function instrument(clips) {
  const meter = globalThis.rehearsal = { ready: 0, ended: 0, onsets: [] };
  let context, released;
  window.addEventListener('click', () => { context = new AudioContext(); }, { once: true });
  navigator.mediaDevices.getUserMedia = async () => {
    const bytes = Uint8Array.from(atob(clips.shift()), ch => ch.charCodeAt(0));
    const samples = Float32Array.from(new Int16Array(bytes.buffer), x => x / 32768);
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, samples.length, 24000);
    source.buffer.copyToChannel(samples, 0);
    const mic = context.createMediaStreamDestination();
    source.connect(mic);
    source.onended = () => setTimeout(() => meter.ready++, 260);
    source.start(context.currentTime + 0.18);
    return mic.stream;
  };

  window.addEventListener('keyup', event => {
    if (event.key === 'Alt') released = performance.now();
  }, true);
  // Measure decoded samples in the actual playback path. Greetings have no key release.
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const start = released;
    released = undefined;
    const analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    context.createMediaElementSource(this).connect(analyser).connect(context.destination);
    const buffer = new Float32Array(analyser.fftSize);
    const detect = () => {
      analyser.getFloatTimeDomainData(buffer);
      if (buffer.some(x => Math.abs(x) > 0.01)) {
        meter.onsets.push(start === undefined ? null : Math.round(performance.now() - start));
      } else if (!this.ended && !this.error) requestAnimationFrame(detect);
    };
    requestAnimationFrame(detect);
    this.addEventListener('ended', () => meter.ended++, { once: true });
    return play.call(this);
  };
}

// Only this child reads the provider file. Replacing it also clears both in-memory caches.
async function serve(envFile, port = 0) {
  const env = { ...cleanEnv, XAI_DIALOGUE_MODEL: process.env.XAI_DIALOGUE_MODEL || '' };
  for (const name of ['CONVEX_URL', 'WHISPER_SERVER_PORT', 'STT_PROVIDER', 'XAI_PLANNER_MODEL', 'ELEVENLABS_BARISTA_VOICE_ID']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const child = fork(import.meta.filename, ['--serve', String(port)], {
    execArgv: ['--env-file=' + envFile], env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const exited = once(child, 'exit');
  const address = await Promise.race([once(child, 'message'), exited.then(() => null)]);
  assert.ok(address, 'Check server file, local Convex URL and provider configuration');
  return {
    port: Number(address[0]),
    async stop() {
      child.kill();
      await exited;
    },
  };
}

async function live(envFile) {
  const clips = ['Maybe.', refusal, 'Oh, I wish I could, but unfortunately I can’t.',
    'No, I cannot help close the cafe tonight. Please ask someone else.']
    .map(synthesize);
  const browser = await chromium.launch({ executablePath: process.env.DEMO_CHROME, env: cleanEnv });
  let server;
  try {
    server = await serve(envFile);
    const page = await browser.newPage({ viewport });
    const { button, read, progress, plan, learn, move, talk, hint, leave } = walkThrough(page);
    await page.addInitScript(instrument, clips);
    page.setDefaultTimeout(35_000);
    let plays = 0, spoken = 0;
    const latencies = [];
    const walks = [];
    const start = performance.now();
    const mark = (event, ...data) => console.log(Math.round(performance.now() - start), event, ...data);

    const coach = page.locator('.lesson-tip section.lesson-coach[role=status]');
    let previousFeedback;
    async function checkCoach(lesson, feedback, success) {
      assert.ok(feedback?.trim(), 'The turn did not supply Coach feedback');
      assert.ok(await coach.isVisible());
      assert.equal(await coach.evaluate(el => el.classList.contains('lesson-success')), success);
      assert.ok(await coach.getByText('Coach', { exact: true }).isVisible());
      assert.ok(await coach.getByText(success ? 'Why it worked' : 'Try again', { exact: true }).isVisible());
      assert.ok(await coach.getByText(feedback, { exact: true }).isVisible(), 'Coach missed this turn’s feedback');
      if (previousFeedback) assert.ok(!(await coach.innerText()).includes(previousFeedback), 'Coach retained a previous turn');
      previousFeedback = feedback;

      const market = lesson.learning.steps[0];
      const principle = coach.locator('.lesson-principle');
      assert.ok(await principle.getByText(market.principle, { exact: true }).isVisible());
      if (lesson.learning.research !== 'grounded') {
        assert.match(await principle.innerText(), /Unverified/i);
        assert.equal(await coach.locator('a').count(), 0);
        return;
      }
      const link = principle.getByRole('link');
      assert.equal(await link.count(), 1);
      assert.ok(await link.isVisible());
      const href = await link.getAttribute('href');
      const source = market.sourceIndexes.map(i => lesson.sources[i]).find(s => new URL(s.url).href === href);
      assert.ok(source && href.startsWith('https://'), 'Coach cited a source outside this lesson');
      assert.equal(await link.textContent(), source.title);
    }

    async function playback() {
      await page.waitForFunction(n => globalThis.rehearsal.ended >= n, ++plays, { timeout: 20_000 });
      const onsets = await page.evaluate(() => globalThis.rehearsal.onsets);
      assert.equal(onsets.length, plays, 'Playback ended without decoded speech');
      return onsets.at(-1);
    }

    async function speak(label) {
      // Reproduce the demo laptop's focused reply field during push-to-talk.
      await page.locator('.talk-input').focus();
      const transcript = page.waitForResponse('**/api/transcribe');
      await page.keyboard.down('Alt');
      try {
        await page.locator('.talk-status').filter({ hasText: 'Listening' }).waitFor({ timeout: 5_000 });
        await page.waitForFunction(n => globalThis.rehearsal.ready >= n, ++spoken, { timeout: 10_000 });
      } finally {
        await page.keyboard.up('Alt');
      }
      assert.ok((await transcript).ok(), 'Transcription failed');
      const ms = await playback();
      assert.ok(ms > 0, 'Missing Option release');
      latencies.push(ms);
      mark(label + ' release to audio (ms)', ms);
    }

    await page.goto('http://127.0.0.1:' + server.port);
    const adventure = await plan(defaultGoal);
    assert.equal(adventure.mode, 'live');
    assert.equal(adventure.learning?.research, 'grounded');
    const step = adventure.learning.steps[0];
    const tip = await read('.lesson-tip');
    assert.ok(tip.includes('Researched') && tip.includes(step.principle) && tip.includes(step.example));
    assert.ok(/drive|ride|taxi|friend/i.test(step.example) && !/stall|shift/i.test(step.example));
    const sources = page.getByText('Sources', { exact: true });
    await sources.click();
    const links = await page.locator('.lesson-tip a:visible').evaluateAll(nodes => nodes.map(a => a.getAttribute('href')));
    assert.ok(links.length && step.sourceIndexes.every(i => links.includes(adventure.sources[i].url)));
    mark('researched lesson', links.map(url => new URL(url).hostname).join(', '));
    await sources.click();
    await learn();
    walks.push(await move('w', 'Mali'));
    await talk('Mali');
    assert.equal(await playback(), null);
    const [attempt] = await Promise.all([page.waitForResponse('**/api/turn'), speak('Mali attempt')]);
    const retry = await attempt.json();
    assert.equal(retry.status, 'playing');
    assert.ok(/\bmaybe\b/i.test(await read('.talk-player')));
    await checkCoach(adventure, retry.feedback, false);
    await progress(2, 0);
    await hint();
    const [win] = await Promise.all([page.waitForResponse('**/api/turn'), speak('Mali refusal')]);
    const { result, feedback } = await win.json();
    assert.ok(result?.saved, 'No confirmed save');
    await checkCoach(adventure, feedback ?? result.effect, true);
    await progress(3, 1);
    const debrief = await read('.lesson-tip');
    assert.ok(debrief.includes(result.quote) && debrief.includes(result.effect));
    const objective = await read('.world-objective');
    assert.ok(objective === result.next.objective && objective !== adventure.cards[1].objective);
    await leave();
    assert.equal(await read('.world-destination'), cafeDirections);
    walks.push(await move('d', 4950), await move('w', 'barista'));
    mark('walks (frames, ms, fps)', walks);
    await talk('Barista');
    assert.equal(await playback(), null);
    const greeting = await read('.talk-reply');
    assert.equal(await coach.textContent(), '', 'A greeting must not repeat Mali’s feedback');
    await progress(3, 1);
    assert.match(await read('.talk-practice'), /Your goal.*Decline/);
    assert.equal(await read('.talk-practice'), 'Your goal · ' + await read('.world-objective'));
    assert.ok(!greeting.includes('[Sample]'), 'Café opening fell back to a sample');
    assert.ok(/clos(e|ing)/i.test(greeting), 'Café opening missed the closing request');
    const [uncertain] = await Promise.all([page.waitForResponse('**/api/cafe'), speak('Barista hedge')]);
    assert.equal(uncertain.status(), 200);
    const challenge = await uncertain.json();
    assert.equal(challenge.practice.state, 'active');
    assert.match(challenge.practice.feedback, /wish|unfortunately/i);
    assert.match(challenge.reply.text, /^[^?]+\?$/);
    assert.doesNotMatch(challenge.reply.text, /\[Sample\]/);
    await checkCoach(adventure, challenge.practice.feedback, false);
    await progress(3, 1);
    const [cafe] = await Promise.all([page.waitForResponse('**/api/cafe'), speak('Barista')]);
    const { practice } = await cafe.json();
    assert.equal(practice.state, 'complete');
    await checkCoach(adventure, practice.feedback, true);
    assert.ok(/\b(no|cannot|can['’]t)\b/i.test(await read('.talk-player')), 'Check café transcription');
    const response = await read('.talk-reply');
    assert.ok(response && response !== greeting && !response.includes('[Sample]'));
    assert.doesNotMatch(response, /\?/);
    assert.match(await read('.talk-practice'), /Practice complete.*Esc/);
    assert.ok(await page.locator('.talk-mic').isHidden());
    assert.ok(!/\b(?:can|could|would|will) you (?:help|stay|close|cover)/i.test(response),
      'Barista repeated the request after a refusal');
    await progress(3, 2);
    await leave();
    await move('s', 450);
    await progress(3, 2);

    await server.stop();
    server = await serve(envFile, server.port);
    const restore = page.waitForResponse('**/api/progress');
    await page.reload();
    const restored = await restore;
    assert.ok(restored.ok());
    const saved = await restored.json();
    assert.equal(saved.id, adventure.id);
    assert.deepEqual(saved.completed, ['market']);
    assert.equal(saved.cards[1].objective, objective, 'Revised café changed on reload');
    await progress(3, 2);
    assert.equal(await page.locator('.lesson-tip blockquote').count(), 0);
    assert.equal(await coach.textContent(), '');
    const total = performance.now() - start;
    mark('cold restore (total ms)', Math.round(total));

    await button('New goal').click();
    const second = await plan('Explain why iron rusts');
    assert.equal(second.mode, 'live');
    assert.equal(await coach.textContent(), '');
    assert.ok((await read('.lesson-tip')).includes('Unverified') && !second.sources.length);
    assert.match(await read('.world-objective'), /rust|oxid|corro/i);
    assert.ok(await page.evaluate(() => !localStorage.getItem('level-one.resume')));
    mark('fresh out-of-catalogue lesson');
    await learn();
    await move('w', 'Mali');
    await talk('Mali');
    await button('Mute').click();
    await page.locator('.talk-input').fill(
      'Iron reacts with oxygen and water to form iron oxide. That is why a wet iron nail left in the air rusts.');
    const [answer] = await Promise.all([page.waitForResponse('**/api/turn'), button('Send').click()]);
    assert.equal(answer.status(), 200, 'Second-topic dialogue request failed');
    const typed = await answer.json();
    assert.equal(typed.status, 'completed', 'Second topic did not earn a first-try win');
    assert.equal(typed.result?.saved, true, 'The second-topic win did not persist');
    await page.locator('.lesson-hud [aria-valuenow="3"]').waitFor();
    await progress(3, 1);
    await checkCoach(second, typed.feedback ?? typed.result.effect, true);
    mark('typed first-try win');
    assert.ok(walks.every(w => w.fps >= 30) && latencies.every(ms => ms < 2500) && total <= 160_000,
      'Rehearsal exceeded a performance target');
  } finally {
    await Promise.all([browser.close(), server?.stop()]);
  }
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === '--serve' && process.send) {
    delete process.env.XAI_MODEL;
    if (!process.env.XAI_DIALOGUE_MODEL) delete process.env.XAI_DIALOGUE_MODEL;
    assert.equal(new URL(process.env.CONVEX_URL).hostname, '127.0.0.1');
    const { demoServer } = await import('../server.mjs');
    const server = demoServer().listen(Number(process.argv[3]), '127.0.0.1', () => {
      const address = server.address();
      if (typeof address === 'object') process.send(address.port);
    });
    process.on('disconnect', () => process.exit());
  } else {
    assert.ok(process.env.DEMO_CHROME && process.argv[2] === '--live' && process.argv[3],
      'Set DEMO_CHROME and pass --live <server-env-file> to use live providers');
    await live(process.argv[3]);
  }
}
