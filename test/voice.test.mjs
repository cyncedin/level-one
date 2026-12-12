import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoice } from '../public/voice.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const response = () => new Response('synthetic audio');

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const win = new EventTarget();
  const button = new EventTarget();
  const track = { stop: t.mock.fn() };
  const stream = { getTracks: () => [track] };
  const getUserMedia = t.mock.fn(overrides.permission ?? (async () => stream));
  const transcribe = t.mock.fn(overrides.transcribe ?? (async () => ({ text: ' Test ' })));
  const speech = t.mock.fn(overrides.speech ?? response);
  const states = [];
  const texts = [];
  const recordings = [];
  const players = [];
  class Recorder {
    static isTypeSupported(type) { return type === 'audio/webm' && !overrides.unsupported; }
    constructor(input, options) {
      this.input = input;
      this.options = options;
      recordings.push(this);
    }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable({ data: new Blob([overrides.chunk ?? 'clip']) });
        this.onstop();
      });
    }
  }
  class Player {
    pause = t.mock.fn();
    constructor(url) { this.url = url; players.push(this); }
    async play() {
      if (overrides.blocked) throw new Error('Blocked');
    }
  }
  for (const [key, value] of Object.entries({
    window: win, document: new EventTarget(), MediaRecorder: Recorder, Audio: Player,
    navigator: { mediaDevices: { getUserMedia } },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const voice = createVoice({ transcribe, speech });
  const cleanup = voice.bind(button, text => texts.push(text), (...args) => states.push(args));
  t.after(cleanup);
  function fire(type, props = {}) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { pointerId: 3, button: 0, code: 'AltLeft' }, props);
    (type.startsWith('pointer') || type === 'lostpointercapture' ? button : win).dispatchEvent(event);
    return event;
  }
  function hold(props) {
    const down = fire('keydown', props);
    t.mock.timers.tick(250);
    return down;
  }
  return { voice, fire, hold, button, win, cleanup, track, stream, getUserMedia, transcribe, speech,
    recordings, players, revoke, texts, states, state: () => states.at(-1)[0] };
}

test('one WebM turn per hold, including duplicate release and lost capture', async t => {
  const v = setup(t);
  v.fire('pointerdown');
  await tick();
  v.fire('keyup');
  assert.equal(v.state(), 'listening');
  v.fire('pointerup');
  v.fire('lostpointercapture');
  v.fire('pointerup');
  await tick();
  assert.equal(v.transcribe.mock.callCount(), 1);
  const [blob, signal] = v.transcribe.mock.calls[0].arguments;
  assert.equal(blob.type, 'audio/webm');
  assert.equal(await blob.text(), 'clip');
  assert.ok(signal instanceof AbortSignal);
  assert.equal(v.track.stop.mock.callCount(), 1);
  assert.deepEqual(v.texts, ['Test']);
  assert.deepEqual(v.states.flat(), ['idle', 'opening', 'listening', 'transcribing', 'idle']);
});

test('Space remains native and holding Option in an editor records only once', async t => {
  const v = setup(t);
  for (const props of [{}, { tagName: 'BUTTON' }, { tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { isContentEditable: true }]) {
    Object.assign(v.win, props);
    assert.equal(v.hold({ code: 'Space', key: ' ' }).defaultPrevented, false);
    for (const key of Object.keys(props)) delete v.win[key];
  }
  v.win.tagName = 'INPUT';
  v.hold({ repeat: true });
  assert.equal(v.getUserMedia.mock.callCount(), 0);
  assert.ok(v.hold({ key: 'Alt', altKey: true }).defaultPrevented);
  v.fire('keydown', { repeat: true });
  await tick();
  assert.equal(v.state(), 'listening');
  v.fire('keyup');
  v.fire('keyup');
  await tick();
  assert.equal(v.getUserMedia.mock.callCount(), 1);
  assert.deepEqual(v.texts, ['Test']);
});

test('a tap gives hold guidance and Option shortcuts do not submit or consume typing', async t => {
  const v = setup(t);
  v.fire('keydown');
  v.fire('keyup');
  assert.equal(v.state(), 'short');
  for (const props of [{ ctrlKey: true }, { shiftKey: true }, { metaKey: true },
    { isComposing: true }, { key: 'AltGraph', code: 'AltRight' }]) {
    assert.equal(v.hold(props).defaultPrevented, false);
  }
  v.fire('keydown');
  assert.equal(v.hold({ code: 'ArrowLeft', altKey: true }).defaultPrevented, false);
  v.fire('keyup');
  assert.equal(v.getUserMedia.mock.callCount(), 0);

  v.hold({ code: 'AltRight' });
  await tick();
  assert.equal(v.state(), 'listening');
  assert.equal(v.fire('keydown', { code: 'KeyE', altKey: true }).defaultPrevented, false);
  v.fire('keyup', { code: 'AltRight' });
  await tick();
  assert.equal(v.track.stop.mock.callCount(), 1);
  assert.equal(v.transcribe.mock.callCount(), 0);
});

test('a locked mic or blur during the hold delay cannot arm a later recording', async t => {
  const v = setup(t);
  v.button.disabled = true;
  v.fire('keydown');
  v.button.disabled = false;
  t.mock.timers.tick(250);
  v.fire('keyup');
  v.fire('keydown');
  v.fire('blur');
  t.mock.timers.tick(250);
  await tick();
  assert.equal(v.getUserMedia.mock.callCount(), 0);
});

test('release before permission disposes the late stream', async t => {
  const pending = Promise.withResolvers();
  const v = setup(t, { permission: () => pending.promise });
  v.hold();
  assert.equal(v.state(), 'opening');
  v.fire('keyup');
  pending.resolve(v.stream);
  await tick();
  assert.equal(v.recordings.length, 0);
  assert.equal(v.track.stop.mock.callCount(), 1);
  assert.equal(v.state(), 'short');
  assert.deepEqual(v.texts, []);
});

test('a permission prompt losing focus cannot start a late capture', async t => {
  const pending = Promise.withResolvers();
  const v = setup(t, { permission: () => pending.promise });
  v.hold();
  v.fire('blur');
  pending.resolve(v.stream);
  await tick();
  assert.equal(v.recordings.length, 0);
  assert.equal(v.track.stop.mock.callCount(), 1);
  assert.equal(v.state(), 'idle');
});

for (const reason of ['blur', 'pointercancel', 'pagehide', 'cleanup']) {
  test(reason + ' discards the recording and late recorder events', async t => {
    const v = setup(t);
    v.fire('pointerdown');
    await tick();
    if (reason === 'cleanup') {
      v.cleanup();
      v.hold();
    } else v.fire(reason);
    await tick();
    assert.equal(v.track.stop.mock.callCount(), 1);
    assert.equal(v.recordings.length, 1);
    assert.equal(v.transcribe.mock.callCount(), 0);
    assert.equal(v.state(), 'idle');
  });
}

test('navigation aborts transcription and ignores its late text', async t => {
  const pending = Promise.withResolvers();
  const v = setup(t, { transcribe: () => pending.promise });
  v.hold();
  await tick();
  v.fire('keyup');
  await tick();
  v.fire('popstate');
  assert.ok(v.transcribe.mock.calls[0].arguments[1].aborted);
  pending.resolve({ text: 'obsolete' });
  await tick();
  assert.deepEqual(v.texts, []);
  assert.equal(v.state(), 'idle');
});

test('new holds cannot replace a transcription and a stalled request can be retried safely', async t => {
  const pending = Promise.withResolvers();
  const v = setup(t, { transcribe: () => pending.promise });
  v.hold();
  await tick();
  v.fire('keyup');
  await tick();
  const signal = v.transcribe.mock.calls[0].arguments[1];
  v.hold();
  v.fire('keyup');
  v.fire('pointerdown');
  v.fire('pointerup');
  await tick();
  assert.equal(v.state(), 'transcribing');
  assert.equal(v.getUserMedia.mock.callCount(), 1);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(15_000);
  assert.ok(signal.aborted);
  assert.equal(v.state(), 'retry');
  v.hold();
  await tick();
  pending.resolve({ text: 'late' });
  await tick();
  assert.equal(v.state(), 'listening');
  assert.deepEqual(v.texts, []);
  v.fire('keydown', { key: 'Escape', code: 'Escape' });
  v.fire('keyup');
  await tick();
  assert.equal(v.track.stop.mock.callCount(), 2);
  assert.equal(v.transcribe.mock.callCount(), 1);
});

test('the 12 second limit releases exactly once', async t => {
  const v = setup(t);
  v.hold();
  await tick();
  t.mock.timers.tick(11999);
  assert.equal(v.state(), 'listening');
  t.mock.timers.tick(1);
  assert.equal(v.track.stop.mock.callCount(), 1);
  v.fire('keyup');
  await tick();
  assert.deepEqual(v.texts, ['Test']);
});

for (const [name, options, state] of [
  ['unsupported', { unsupported: true }, 'micError'],
  ['denied', { permission: async () => { throw new DOMException('Denied', 'NotAllowedError'); } }, 'denied'],
  ['empty', { chunk: '' }, 'retry'],
  ['oversized', { chunk: new Uint8Array(2_000_001) }, 'retry'],
  ['silence', { transcribe: async () => ({ text: '  ' }) }, 'retry'],
]) {
  test(name + ' leaves typing available without submitting text', async t => {
    const v = setup(t, options);
    v.hold();
    await tick();
    v.fire('keyup');
    await tick();
    assert.equal(v.state(), state);
    assert.deepEqual(v.texts, []);
    assert.equal(v.transcribe.mock.callCount(), name === 'silence' ? 1 : 0);
    assert.equal(v.track.stop.mock.callCount(), v.recordings.length);
  });
}

test('an obsolete speech response cannot replace newer playback', async t => {
  const pending = Promise.withResolvers();
  const v = setup(t, { speech: (_, line) => line === 'old' ? pending.promise : response() });
  const old = v.voice.play('id', 'old');
  await v.voice.play('id', 'new');
  assert.ok(v.speech.mock.calls[0].arguments[2].aborted);
  pending.resolve(response());
  await old;
  assert.equal(v.players.length, 1);
  assert.equal(v.state(), 'speaking');
  assert.ok(v.states.at(-1)[1].latencyMs >= 0);
  v.fire('pointerdown');
  assert.equal(v.players[0].pause.mock.callCount(), 1);
  assert.deepEqual(v.revoke.mock.calls[0].arguments, [v.players[0].url]);
  await tick();
  v.players[0].onended();
  assert.equal(v.state(), 'listening');
});

test('mute stops playback, skips requests and allows subsequent playback', async t => {
  const v = setup(t);
  await v.voice.play('id', 'first');
  v.voice.setMuted(true);
  await v.voice.play('id', 'second');
  assert.equal(v.speech.mock.callCount(), 1);
  assert.equal(v.state(), 'idle');
  v.voice.setMuted(false);
  await v.voice.play('id', 'third');
  v.players[1].onended();
  assert.equal(v.state(), 'idle');
  assert.equal(v.revoke.mock.callCount(), 2);
});

test('blocked audio releases the URL and reports unavailable', async t => {
  const v = setup(t, { blocked: true });
  await v.voice.play('id', 'line');
  assert.equal(v.state(), 'unavailable');
  assert.equal(v.revoke.mock.callCount(), 1);
});

function streaming(t) {
  const chunks = [];
  const end = t.mock.fn();
  const cancel = t.mock.fn();
  let stream;
  class Source extends EventTarget {
    static isTypeSupported(type) { return type === 'audio/mpeg'; }
    addSourceBuffer(type) {
      assert.equal(type, 'audio/mpeg');
      return {
        appendBuffer(bytes) {
          assert.equal(this.updating, undefined);
          this.updating = true;
          chunks.push(...bytes);
          queueMicrotask(() => {
            delete this.updating;
            this.onupdateend();
          });
        },
      };
    }
    endOfStream = end;
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'MediaSource');
  Object.defineProperty(globalThis, 'MediaSource', { configurable: true, value: Source });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'MediaSource', original);
    else delete globalThis.MediaSource;
  });
  t.mock.method(URL, 'createObjectURL', source => {
    queueMicrotask(() => source.dispatchEvent(new Event('sourceopen')));
    return 'blob:stream';
  });
  const v = setup(t, { speech: () => new Response(new ReadableStream({
    start(controller) { stream = controller; }, cancel,
  }), { headers: { 'Content-Type': 'audio/mpeg' } }) });
  return { ...v, chunks, end, cancel, stream: () => stream };
}

test('a supported player starts the MP3 before the response closes, then ends in order', async t => {
  const v = streaming(t);
  const start = v.voice.play('id', 'line');
  v.stream().enqueue(Uint8Array.of(1, 2));
  await tick();
  assert.deepEqual(v.chunks, [1, 2]);
  assert.equal(v.state(), 'speaking');
  assert.equal(v.end.mock.callCount(), 0);
  v.stream().enqueue(Uint8Array.of(3));
  v.stream().close();
  await start;
  await tick();
  assert.deepEqual(v.chunks, [1, 2, 3]);
  assert.equal(v.end.mock.callCount(), 1);
  v.players[0].onended();
  assert.equal(v.state(), 'idle');
  assert.equal(v.revoke.mock.callCount(), 1);
});

test('interrupting a stream cancels the reader and a late failure leaves the next capture alone', async t => {
  const v = streaming(t);
  const start = v.voice.play('id', 'line');
  v.stream().enqueue(Uint8Array.of(1));
  await tick();
  v.hold();
  await start;
  await tick();
  assert.equal(v.cancel.mock.callCount(), 1);
  assert.equal(v.state(), 'listening');
  assert.equal(v.end.mock.callCount(), 0);
  assert.equal(v.revoke.mock.callCount(), 1);
});

test('a mid-stream network error stops the player and reports unavailable', async t => {
  const v = streaming(t);
  const start = v.voice.play('id', 'line');
  v.stream().enqueue(Uint8Array.of(1));
  await tick();
  v.stream().error(new Error('network'));
  await start;
  await tick();
  assert.equal(v.state(), 'unavailable');
  assert.equal(v.revoke.mock.callCount(), 1);
});
