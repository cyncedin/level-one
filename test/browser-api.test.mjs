import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { boundaryConversation } from '../fixtures/adventures.mjs';
import { requests, validateAdventure, validateProgress, validateTurn } from '../shared/contract.mjs';
import { createApi } from '../public/api.js';
import { mountBrowser } from '../public/main.js';

// Exercise the real shell and view with just the DOM operations they use.
class Element extends EventTarget {
  children = [];
  constructor(tag, ownerDocument) {
    super();
    Object.assign(this, { tag, ownerDocument });
  }
  append(...items) { this.children.push(...items); }
  prepend(...items) { this.children.unshift(...items); }
  replaceChildren(...items) { this.children = items; }
  remove() { this.ownerDocument.getElementById('adventure').replaceChildren(); }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  focus() { this.ownerDocument.activeElement = this; }
  get childElementCount() { return this.children.filter(child => child instanceof Element).length; }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(value) { this.replaceChildren(value); }
  nodes() { return [this, ...this.children.flatMap(child => child instanceof Element ? child.nodes() : [])]; }
  querySelector(selector) {
    return this.nodes().find(node => node.tag === selector || '.' + node.className === selector);
  }
}

function browser(t, fetch, saved = new Map(), devices = {}) {
  const win = Object.assign(new EventTarget(), {
    fetch, location: new URL('http://127.0.0.1:3219/'), navigator: {},
    matchMedia: () => ({ matches: true }),
    localStorage: {
      getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
  }, devices);
  const doc = Object.assign(new EventTarget(), { defaultView: win, documentElement: {} });
  doc.createElement = tag => new Element(tag, doc);
  const nodes = new Map();
  doc.getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, doc.createElement(id));
    return nodes.get(id);
  };
  const root = doc.getElementById('adventure');
  const find = selector => root.querySelector(selector);
  const dispose = mountBrowser(doc, () => {});
  t.after(dispose);
  async function enter(value) {
    find('input').value = value;
    find('form').onsubmit({ preventDefault() {} });
    await settle();
  }
  async function click(label) {
    const button = root.nodes().find(node => node.tag === 'button' && node.textContent === label);
    assert.ok(button && !button.disabled, label);
    button.onclick();
    await settle();
  }
  return { root, win, doc, saved, find, enter, click, dispose };
}

const unavailable = () => Response.json({ error: 'private provider detail' }, { status: 503 });

test('typed goal, coaching, uncertain retry, explicit practice and a public-only refresh', async t => {
  const { adventure, steps: [first, last], progress, history } = boundaryConversation();
  const { id } = adventure;
  adventure.sources.push({ title: 'Reading', url: 'https://example.org/reading' });
  const goal = 'I want to get better at saying no';
  const calls = [];
  let lost = true;
  async function fetch(url, options) {
    const body = options.body && JSON.parse(options.body);
    calls.push({ url, options, body });
    switch (url) {
      case '/api/adventures': return Response.json(validateAdventure(adventure));
      case '/api/turn':
        if (body.text === first.text) return Response.json(first.turn);
        if (lost) { lost = false; throw new TypeError('Lost connection'); }
        return Response.json(validateTurn(last.turn, history));
      case '/api/hint': return Response.json(first.hint);
      case '/api/speech': return unavailable();
      case '/api/progress': return Response.json({ ...progress, history, sources: adventure.sources });
      case '/api/negotiation-case':
        return Response.json({ conflict: 'Preis', agreement: 'Rabatt', sources: [] });
    }
  }
  const page = browser(t, fetch);
  assert.equal(page.doc.documentElement.lang, 'en');
  assert.equal(calls.length, 0);
  await page.enter(goal);
  assert.deepEqual(calls[0].body, { goal });
  assert.match(page.root.textContent, /Market · Play.*Café · Preview.*Temple · Preview/);
  assert.equal(page.find('a').href, adventure.sources[0].url);
  await page.click('Meet Mali');
  assert.equal(page.find('.adv-mic').disabled, true);
  assert.ok(page.find('.adv-log').textContent.includes(adventure.opening.text));
  await page.enter(first.text);
  await page.click('Ask coach');
  assert.ok(page.find('.adv-hint').textContent.includes(first.hint.question));
  assert.doesNotMatch(page.find('.adv-log').textContent, /Coach/);
  await page.enter(last.text);
  assert.match(page.root.textContent, /Retry/);
  assert.doesNotMatch(page.root.textContent, /private provider detail/);
  assert.equal(page.saved.size, 0);
  await page.click('Retry');
  const turns = calls.filter(call => call.url === '/api/turn').map(call => call.body);
  assert.notEqual(turns[0].requestId, turns[1].requestId);
  assert.deepEqual(turns[1], turns[2]);
  assert.equal(page.find('blockquote').textContent, last.text);
  assert.ok(page.root.textContent.includes(progress.cards[1].title));
  assert.deepEqual([...page.saved.values()], [id]);
  assert.ok(calls.every(call => call.url !== '/api/negotiation-case'));
  await page.click('Find a German negotiation case with Exa');
  assert.match(page.find('details').textContent, /Rabatt/);
  assert.deepEqual(calls.at(-1).options.headers, { 'X-Level-One': 'practice' });
  assert.equal(calls.at(-1).options.body, undefined);
  page.dispose();

  const fresh = browser(t, fetch, page.saved);
  await settle();
  assert.equal(calls.at(-1).url, '/api/progress');
  assert.deepEqual(calls.at(-1).body, { id });
  assert.match(fresh.root.textContent, /✓ 1 \/ 3 complete.*Updated preview/);
  assert.ok(fresh.root.textContent.includes(progress.cards[1].objective));
  assert.doesNotMatch(fresh.root.textContent, /You said|Maybe|Reading|Meet Mali|Coach/);
  await fresh.click('New goal');
  assert.equal(page.saved.size, 0);
  assert.equal(fresh.find('input').placeholder, 'Your learning goal');
  for (const { url, options, body } of calls) {
    assert.equal(options.method, 'POST');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'error');
    if (url === '/api/negotiation-case') continue;
    assert.equal(options.headers['X-Level-One'], 'game');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.deepEqual(requests[url.slice(5)](body), body);
    if (body.id) assert.equal(body.id, id);
  }
});

for (const action of ['Escape', 'New goal', 'Classic']) {
  test(action + ' cancels the turn and ignores a late save even during JSON parsing', async t => {
    const { adventure, steps: [last] } = boundaryConversation({ retry: false });
    const pending = Promise.withResolvers();
    let turn;
    const page = browser(t, async (url, { signal }) => {
      if (url === '/api/adventures') return Response.json(adventure);
      if (url === '/api/speech') return unavailable();
      turn = signal;
      return { ok: true, json: () => pending.promise };
    });
    await page.enter('Boundaries');
    await page.click('Meet Mali');
    await page.enter(last.text);
    assert.equal(turn.aborted, false);
    if (action === 'Escape') page.doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    else await page.click(action);
    assert.ok(turn.aborted);
    pending.resolve(last.turn);
    await settle();
    assert.equal(page.saved.size, 0);
    if (action === 'Classic') {
      assert.equal(page.win.location.hash, '#classic');
      assert.equal(page.doc.getElementById('classic').hidden, false);
      assert.equal(page.root.textContent, '');
      page.win.location.hash = 'adventure';
      page.win.dispatchEvent(new Event('hashchange'));
    }
    assert.equal(page.find('input').placeholder, 'Your learning goal');
    assert.doesNotMatch(page.root.textContent, /Updated preview|Retry/);
  });
}

test('holding Option interrupts speech, submits one transcript and leaves no audio after reset', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { adventure, steps: [last] } = boundaryConversation({ retry: false });
  const track = { stop: t.mock.fn() };
  const devices = {
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) } },
    MediaRecorder: class {
      static isTypeSupported(type) { return type === 'audio/webm'; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(['clip']) });
          this.onstop();
        });
      }
    },
  };
  const speech = [], clips = [], turns = [];
  const pending = Promise.withResolvers();
  const page = browser(t, async (url, { body, signal }) => {
    if (url === '/api/adventures') return Response.json(adventure);
    if (url === '/api/speech') { speech.push(signal); return pending.promise; }
    if (url === '/api/transcribe') { clips.push(body); return Response.json({ text: last.text }); }
    turns.push(JSON.parse(body));
    return Response.json(last.turn);
  }, undefined, devices);
  for (const [key, value] of Object.entries({ ...devices, window: page.win, document: page.doc })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  await page.enter('Boundaries');
  await page.click('Meet Mali');
  assert.equal(speech[0].aborted, false);
  assert.equal(page.find('.adv-mic')['aria-keyshortcuts'], 'Alt');
  const option = type => page.win.dispatchEvent(Object.assign(new Event(type), { key: 'Alt', code: 'AltLeft' }));
  option('keydown');
  t.mock.timers.tick(250);
  await settle();
  assert.ok(speech[0].aborted);
  assert.match(page.root.textContent, /Listening/);
  option('keyup');
  assert.match(page.root.textContent, /Transcribing/);
  option('keyup');
  await settle();
  assert.equal(track.stop.mock.callCount(), 1);
  assert.deepEqual(clips.map(clip => clip.type), ['audio/webm']);
  assert.deepEqual(turns.map(turn => turn.text), [last.text]);
  assert.equal(page.find('blockquote').textContent, last.text);
  assert.equal(speech[1].aborted, false);
  await page.click('New goal');
  assert.ok(speech[1].aborted);
  pending.resolve(unavailable());
  await settle();
  assert.doesNotMatch(page.root.textContent, /Speaking|Audio unavailable/);
});

test('a local completion is labelled and storage failures leave the map usable', async t => {
  for (const saved of [false, true]) {
    const { adventure, steps: [last] } = boundaryConversation({ retry: false });
    last.turn.result.saved = saved;
    const page = browser(t, async url => {
      if (url === '/api/adventures') return Response.json(adventure);
      if (url === '/api/turn') return Response.json(last.turn);
      return unavailable();
    });
    if (saved) page.win.localStorage.setItem = () => { throw new Error('blocked'); };
    await page.enter('Boundaries');
    await page.click('Meet Mali');
    await page.enter(last.text);
    assert.match(page.root.textContent, /Updated preview/);
    if (saved) assert.match(page.doc.getElementById('notice').textContent, /can’t restore/);
    else assert.match(page.root.textContent, /Progress not saved/);
    assert.equal(page.saved.size, 0);
  }
});

test('expired saves return to the goal, transient failures retain the ID for retry', async t => {
  const { progress } = boundaryConversation();
  const saved = new Map([['level-one.resume', progress.id]]);
  let missing = false;
  const page = browser(t, async () => missing ? new Response(null, { status: 404 }) : unavailable(), saved);
  await settle();
  assert.equal(saved.size, 1);
  missing = true;
  await page.click('Retry');
  assert.equal(saved.size, 0);
  assert.equal(page.find('input').placeholder, 'Your learning goal');
  assert.match(page.doc.getElementById('notice').textContent, /no longer available/);
});

test('invalid stored data never reaches the server, and unrelated keys survive reset', async t => {
  const saved = new Map([['level-one.resume', '{"goal":"private"}'], ['another-app', 'keep']]);
  const fetch = t.mock.fn();
  const page = browser(t, fetch, saved);
  assert.equal(page.find('input').placeholder, 'Your learning goal');
  assert.equal(fetch.mock.callCount(), 0);
  page.doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.deepEqual([...saved], [['another-app', 'keep']]);
});

test('only the matching public map and supported evidence can cross the browser boundary', async () => {
  const { progress, history, steps: [last] } = boundaryConversation({ retry: false });
  const { id } = progress;
  const data = { ...structuredClone(progress), history };
  data.cards[1].hiddenFacts = ['private'];
  const api = createApi({ fetch: async url => Response.json(url === '/api/progress' ? data : last.turn) });
  assert.deepEqual(validateProgress(await api.progress(id)), progress);
  await assert.rejects(api.progress(crypto.randomUUID()));
  data.completed.push('cafe');
  await assert.rejects(api.progress(id));
  await assert.rejects(api.turn(id, crypto.randomUUID(), 'Maybe'));
});

test('the browser keeps optional café feedback separate from the spoken reply and ignores private fields', async () => {
  const reply = { lineId: 'answer', text: 'What can I put on the rota?' };
  const practice = { goal: 'Decline the shift.', state: 'active' };
  const feedback = 'The barista still needs a decision.';
  const data = { reply, practice: { ...practice, hiddenFacts: ['private'] } };
  const api = createApi({ fetch: async () => Response.json(data) });
  assert.deepEqual(await api.cafe('trip', 'first', 'Maybe.'), { reply, practice });
  data.practice.feedback = feedback;
  assert.deepEqual(await api.cafe('trip', 'next', 'Perhaps.'), { reply, practice: { ...practice, feedback } });
  for (const invalid of ['', null, { text: feedback }, 'https：／／example.org']) {
    data.practice.feedback = invalid;
    await assert.rejects(api.cafe('trip', 'bad', 'Maybe.'), TypeError);
  }
});

test('audio sends binary WebM and returns the unconsumed MP3 stream, with independent cancellation', async () => {
  const calls = [];
  const clip = new Blob(['synthetic clip'], { type: 'audio/webm;codecs=opus' });
  const mp3 = new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } });
  const api = createApi({ fetch: async (url, options) => {
    calls.push({ url, ...options });
    return url === '/api/speech' ? mp3 : Response.json({ text: 'Maybe' });
  } });
  const recording = new AbortController();
  const playback = new AbortController();
  assert.deepEqual(await api.transcribe(clip, recording.signal), { text: 'Maybe' });
  const response = await api.speech('trip', 'line', playback.signal);
  assert.equal(response, mp3);
  assert.equal(response.bodyUsed, false);
  const [input, output] = calls;
  assert.equal(input.url, '/api/transcribe');
  assert.equal(input.body, clip);
  assert.deepEqual(input.headers, { 'X-Level-One': 'game', 'Content-Type': 'audio/webm' });
  assert.equal(output.url, '/api/speech');
  assert.deepEqual(JSON.parse(output.body), { id: 'trip', lineId: 'line' });
  playback.abort();
  assert.ok(output.signal.aborted && !input.signal.aborted);
  api.cancel();
  assert.ok(input.signal.aborted);
  await assert.rejects(api.transcribe(new Blob(['no'], { type: 'text/plain' })));
  assert.equal(calls.length, 2);
  await assert.rejects(createApi({ fetch: async () => Response.json({}) }).speech('trip', 'line'));
});
