import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { mountTalk } from './talk.js';
import { createVoice } from '../public/voice.js';

class Element extends EventTarget {
  children = [];
  constructor(tag, ownerDocument) {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDocument;
  }
  append(...nodes) {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  remove() { this.parent.children = this.parent.children.filter(n => n !== this); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(key, value) { this[key] = value; }
  find(name) {
    if (this.className === 'talk-' + name) return this;
    for (const child of this.children) {
      const found = child.find(name);
      if (found) return found;
    }
  }
}

const adventure = { id: 'trip', opening: { lineId: 'start', text: 'Can you cover tonight?' } };
const again = { status: 'playing', feedback: 'The plan is unclear.',
  reply: { lineId: 'again', text: 'Can I count on you?' } };
const win = { status: 'completed', reply: { lineId: 'end', text: 'I’ll call my sister.' },
  result: { quote: 'I can’t', effect: 'Mali arranged cover.', saved: false, next: { place: 'cafe' } } };
const greeting = { reply: { lineId: 'hello', text: 'Welcome to the café.' } };

function setup(t, api = {}, options = {}) {
  const window = new EventTarget();
  const document = { defaultView: window, createElement: tag => new Element(tag, document) };
  const root = document.createElement('main');
  const canvas = document.createElement('canvas');
  root.append(canvas);
  const states = [], progress = [], played = [];
  const voice = {
    bind(button, send, report) {
      Object.assign(this, { send, report });
      return () => { this.report = null; };
    },
    play(...args) { played.push(args); },
    stop: t.mock.fn(),
    setMuted: t.mock.fn(),
  };
  const onExit = t.mock.fn();
  const talk = mountTalk({ root, voice, adventure, api, onExit,
    onState: (...args) => states.push(args),
    onEvaluated: turn => progress.push(turn), onComplete: result => progress.push(result),
    ...options });
  t.after(talk.dispose);
  const find = name => root.find(name);
  function type(text) {
    find('input').value = text;
    return find('input').parent.onsubmit({ preventDefault() {} });
  }
  return { ...talk, type, find, window, states, progress, played, voice, onExit, canvas, root };
}

test('typing, muted subtitles and a private coach retain context without replaying the opening', async t => {
  const h = setup(t, {
    hint: async id => { assert.equal(id, 'trip'); return { question: 'What has Mali understood?' }; },
    turn: async (id, key, text) => { assert.equal(text, 'Maybe'); return again; },
  });
  assert.equal(h.voice.send, undefined);
  h.open('mali');
  assert.equal(h.find('name').textContent, 'Mali');
  assert.equal(h.find('reply').textContent, adventure.opening.text);
  assert.deepEqual(h.states.at(-1), ['mali', 'idle']);
  h.voice.report('speaking');
  assert.deepEqual(h.states.at(-1), ['mali', 'speak']);
  h.voice.report('unavailable');
  assert.equal(h.find('input').disabled, false);
  await h.type('   ');
  await h.find('hint').onclick();
  assert.match(h.find('coach').textContent, /Coach.*understood/);
  assert.deepEqual(h.progress, []);
  h.find('mute').onclick();
  assert.deepEqual(h.voice.setMuted.mock.calls[0].arguments, [true]);
  await h.type(' Maybe ');
  assert.deepEqual(h.progress, [again]);
  assert.equal(h.find('coach').textContent, '');
  h.find('input').value = 'draft';
  h.close();
  h.open('mali');
  assert.equal(h.find('input').value, 'draft');
  assert.equal(h.find('player').textContent, 'You · Maybe');
  assert.equal(h.find('reply').textContent, again.reply.text);
  assert.deepEqual(h.played, [['trip', 'start']]);
});

test('one in-flight request, same ID on retry, fresh ID after acceptance', async t => {
  const calls = [];
  const pending = Promise.withResolvers();
  const h = setup(t, { turn(...args) {
    calls.push(args);
    return calls.length === 1 ? pending.promise : again;
  } });
  h.open('mali');
  const request = h.type('Maybe');
  await h.type('Maybe');
  assert.equal(calls.length, 1);
  assert.deepEqual(h.states.at(-1), ['mali', 'think']);
  pending.reject(new Error());
  await request;
  assert.deepEqual(h.progress, []);
  assert.equal(h.find('input').value, 'Maybe');
  await h.type('Maybe');
  await h.type('Maybe');
  assert.deepEqual(calls[0], calls[1]);
  assert.notEqual(calls[1][1], calls[2][1]);
  assert.deepEqual(h.progress, [again, again]);
});

test('a late reply and an obsolete microphone cannot take over the barista conversation', async t => {
  const pending = Promise.withResolvers();
  const calls = [];
  const h = setup(t, { turn: () => pending.promise, cafe(...args) {
    calls.push(args);
    return args[2] ? { reply: { lineId: 'coffee', text: 'Of course.' } } : greeting;
  } });
  h.open('mali');
  const stale = h.voice.send;
  const request = h.type('I can’t');
  h.open('barista');
  await settle();
  await stale('obsolete');
  pending.resolve(win);
  await request;
  assert.deepEqual(h.progress, [win, win.result]);
  assert.equal(h.find('name').textContent, 'Barista');
  assert.equal(h.find('reply').textContent, greeting.reply.text);
  assert.equal(h.find('hint'), undefined);
  await h.voice.send('Coffee');
  h.close();
  h.open('barista');
  assert.deepEqual(calls.map(([id,, text]) => [id, text]), [['trip', ''], ['trip', 'Coffee']]);
  assert.notEqual(calls[0][1], calls[1][1]);
  assert.deepEqual(h.played, [['trip', 'start'], ['trip', 'hello'], ['trip', 'coffee']]);
  assert.deepEqual(h.progress, [win, win.result]);
});

test('Escape interrupts the closing line without losing the result or awarding it again', async t => {
  const h = setup(t, { turn: async () => win });
  h.open('mali');
  await h.voice.send('I can’t');
  h.voice.report('speaking');
  assert.equal(h.find('reply').textContent, win.reply.text);
  assert.equal(h.find('quote').textContent, win.result.quote);
  assert.equal(h.find('effect').textContent, win.result.effect);
  assert.equal(h.find('mic').disabled, true);
  const stops = h.voice.stop.mock.callCount();
  h.window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(h.voice.stop.mock.callCount(), stops + 1);
  assert.deepEqual(h.root.children, [h.canvas]);
  h.open('mali');
  await h.type('again');
  assert.deepEqual(h.played, [['trip', 'start'], ['trip', 'end']]);
  assert.deepEqual(h.progress, [win, win.result]);
  h.window.dispatchEvent(new Event('blur'));
  assert.equal(h.onExit.mock.callCount(), 2);
  assert.deepEqual(h.states.at(-1), ['mali', 'idle']);
});

test('dispose drops pending work and restored public progress needs no opening', async t => {
  const h = setup(t, { turn: async () => win });
  h.open('mali');
  const request = h.type('I can’t');
  h.dispose();
  await request;
  h.open('mali');
  assert.deepEqual(h.progress, []);
  assert.equal(h.find('panel'), undefined);
  const restored = setup(t, { cafe: async () => greeting },
    { adventure: { id: 'trip', completed: ['market'] } });
  restored.open('mali');
  assert.equal(restored.find('mic').disabled, true);
  restored.open('barista');
  await settle();
  assert.deepEqual(restored.played, [['trip', 'hello']]);
  assert.deepEqual(restored.progress, []);
});

test('real voice binding cancels speech only on deliberate PTT and recovers from mic refusal', async t => {
  const speech = Promise.withResolvers();
  let signal;
  const voice = createVoice({ speech: (id, line, abort) => { signal = abort; return speech.promise; } });
  const h = setup(t, { turn: async () => again }, { voice });
  const permission = t.mock.fn(async () => { throw new Error('Denied'); });
  for (const [key, value] of Object.entries({ window: h.window, document: new EventTarget(),
    MediaRecorder: { isTypeSupported: () => true }, navigator: { mediaDevices: { getUserMedia: permission } } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  h.open('mali');
  assert.equal(permission.mock.callCount(), 0);
  h.find('mic').dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 1 }));
  assert.ok(signal.aborted);
  await settle();
  assert.equal(permission.mock.callCount(), 1);
  assert.match(h.find('status').textContent, /unavailable/);
  assert.deepEqual(h.progress, []);
  await h.type('Maybe');
  assert.deepEqual(h.progress, [again]);
  speech.resolve(new Response(null, { status: 503 }));
});

test('listening and transcription animate only the current actor, even after rebinding', async t => {
  const h = setup(t, { turn: async () => again });
  h.open('mali');
  const report = h.voice.report;
  report('listening');
  assert.deepEqual(h.states.at(-1), ['mali', 'listen']);
  report('transcribing');
  assert.deepEqual(h.states.at(-1), ['mali', 'think']);
  await h.voice.send('Maybe');
  assert.deepEqual(h.states.at(-1), ['mali', 'idle']);
  h.close();
  h.open('mali');
  report('speaking');
  assert.deepEqual(h.states.at(-1), ['mali', 'idle']);
});

test('failed café greeting retries with the original request ID', async t => {
  const calls = [];
  const h = setup(t, { cafe: async (...args) => {
    calls.push(args);
    if (calls.length === 1) throw new Error();
    return greeting;
  } });
  h.open('barista');
  await settle();
  assert.equal(h.find('retry').hidden, false);
  await h.find('retry').onclick();
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(h.find('reply').textContent, greeting.reply.text);
  assert.deepEqual(h.progress, []);
});
