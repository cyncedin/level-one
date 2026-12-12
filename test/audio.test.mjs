import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { speak, transcribe } from '../lib/audio.mjs';
import { createServices } from '../lib/services.mjs';

const bytes = Buffer.from([1, 2, 3]);
const env = { WHISPER_MODEL_PATH: import.meta.filename };
const unavailable = { status: 503, message: 'audio_unavailable' };

function processes({ result = '  example  ', fail, onInput } = {}) {
  const calls = [];
  function exec(command, args, options, callback) {
    const stdin = new EventEmitter();
    stdin.end = input => {
      calls.push({ command, args, options, input });
      if (onInput?.(command, options, callback)) return;
      if (fail) return callback(Object.assign(new Error('private'), { code: fail }));
      const wav = Buffer.alloc(46);
      wav.write('data', 36);
      callback(null, command === 'ffmpeg' ? wav : Buffer.from(result));
    };
    return { stdin };
  }
  return { calls, exec, env };
}

test('WebM goes through bounded mono PCM and English stdin with content-free timing', async t => {
  const log = t.mock.method(console, 'info', () => {});
  const mock = processes();
  assert.deepEqual(await transcribe({ bytes }, mock), { text: 'example' });
  const [decoder, whisper] = mock.calls;
  assert.equal(decoder.command, 'ffmpeg');
  assert.equal(decoder.input, bytes);
  assert.match(decoder.args.join(' '), /-f webm -i pipe:0 .* -ac 1 -ar 16000 .* -f wav pipe:1$/);
  assert.equal(decoder.options.maxBuffer, 384044);
  assert.equal(whisper.command, 'whisper-cli');
  assert.deepEqual(whisper.args, ['-m', env.WHISPER_MODEL_PATH, '-l', 'en', '-nt', '-np', '-sns', '-f', '-']);
  assert.equal(whisper.input.readUInt32LE(40), 2);
  assert.deepEqual(log.mock.calls[0].arguments, ['transcript_ms', assertNumber(log)]);
});

function assertNumber(log) {
  const ms = log.mock.calls[0].arguments[1];
  assert.ok(Number.isFinite(ms) && ms >= 0);
  return ms;
}

test('silence is retryable and invalid or oversized clips stop before recognition', async () => {
  for (const result of ['  ', '[BLANK_AUDIO]']) {
    assert.deepEqual(await transcribe({ bytes }, processes({ result })), { text: '' });
  }
  const mock = processes();
  await assert.rejects(transcribe({ bytes: Buffer.alloc(0) }, mock), { status: 400 });
  await assert.rejects(transcribe({ bytes: Buffer.alloc(2097153) }, mock), { status: 413 });
  assert.equal(mock.calls.length, 0);
  for (const [fail, status] of [[1, 400], ['ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 413]]) {
    const decoder = processes({ fail });
    await assert.rejects(transcribe({ bytes }, decoder), { status });
    assert.equal(decoder.calls.length, 1);
  }
});

test('missing model or executable does not expose local details', async () => {
  await assert.rejects(transcribe({ bytes }, { env: {} }), unavailable);
  await assert.rejects(transcribe({ bytes }, { env: { WHISPER_MODEL_PATH: import.meta.filename + '.missing' } }), unavailable);
  await assert.rejects(transcribe({ bytes }, processes({ fail: 'ENOENT' })), unavailable);
});

test('abort kills the active process and prevents further work', async () => {
  for (const target of ['ffmpeg', 'whisper-cli']) {
    const controller = new AbortController();
    const mock = processes({ onInput(command, options, callback) {
      if (command !== target) return false;
      assert.equal(options.killSignal, 'SIGKILL');
      options.signal.addEventListener('abort', () => callback(new Error('aborted')), { once: true });
      controller.abort();
      return true;
    } });
    await assert.rejects(transcribe({ bytes, signal: controller.signal }, mock), { name: 'AbortError' });
    assert.equal(mock.calls.at(-1).command, target);
  }
});

test('warm Whisper receives only the bounded WAV on loopback and returns English text', async t => {
  const mock = processes();
  const log = t.mock.method(console, 'info', () => {});
  const request = t.mock.fn(async () => Response.json({ text: '  synthetic reply  ' }));
  const options = { ...mock, env: { WHISPER_SERVER_PORT: ' 3338 ' }, request };
  assert.deepEqual(await transcribe({ bytes }, options), { text: 'synthetic reply' });
  assert.deepEqual(mock.calls.map(call => call.command), ['ffmpeg']);
  const [url, init] = request.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:3338/inference');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.body.get('language'), 'en');
  assert.equal(init.body.get('response_format'), 'json');
  const clip = init.body.get('file');
  assert.equal(clip.type, 'audio/wav');
  assert.equal(Buffer.from(await clip.arrayBuffer()).readUInt32LE(40), 2);
  assert.deepEqual(log.mock.calls[0].arguments, ['transcript_ms', assertNumber(log)]);
  request.mock.mockImplementationOnce(() => Response.json({ text: '[BLANK_AUDIO]' }));
  assert.equal((await transcribe({ bytes }, options)).text, '');
});

test('a Whisper port cannot redirect recordings, expose errors or outlive cancellation', async t => {
  const mock = processes();
  const request = t.mock.fn();
  for (const port of ['0', '-1', '65536', '3338/path', '3338@remote.example', 'http://remote.example']) {
    await assert.rejects(transcribe({ bytes }, { ...mock, env: { WHISPER_SERVER_PORT: port }, request }), unavailable);
  }
  assert.equal(mock.calls.length, 0);
  assert.equal(request.mock.callCount(), 0);
  const options = { ...mock, env: { WHISPER_SERVER_PORT: '3338' } };
  for (const request of [
    () => new Response('private', { status: 503 }),
    () => Response.json({ text: 42 }),
    () => { throw new DOMException('private', 'TimeoutError'); },
  ]) await assert.rejects(transcribe({ bytes }, { ...options, request }), unavailable);
  const controller = new AbortController();
  const pending = transcribe({ bytes, signal: controller.signal }, { ...options,
    request(_, { signal }) {
      controller.abort();
      signal.throwIfAborted();
    },
  });
  await assert.rejects(pending, { name: 'AbortError' });
});

const speech = { ELEVENLABS_API_KEY: randomUUID(), ELEVENLABS_VOICE_ID: 'mock' };

test('Scribe gets bounded PCM without a language hint and returns only text, even without Whisper', async t => {
  const log = t.mock.method(console, 'info', () => {});
  const mock = processes();
  const request = t.mock.fn(() => Response.json({ text: '  Beispiel  ', language_code: 'deu', private: true }));
  assert.deepEqual(await transcribe({ bytes }, { ...mock, env: speech, request }), { text: 'Beispiel' });
  assert.deepEqual(mock.calls.map(call => call.command), ['ffmpeg']);
  assert.equal(mock.calls[0].options.maxBuffer, 384044);
  assert.equal(mock.calls[0].options.env.ELEVENLABS_API_KEY, undefined);
  assert.equal(request.mock.callCount(), 1);
  const [url, init] = request.mock.calls[0].arguments;
  assert.equal(url, 'https://api.elevenlabs.io/v1/speech-to-text');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.headers['xi-api-key'], speech.ELEVENLABS_API_KEY);
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.body.get('model_id'), 'scribe_v2');
  assert.equal(init.body.get('file_format'), 'pcm_s16le_16');
  assert.equal(init.body.get('file').size, 2);
  assert.equal(init.body.has('language_code'), false);
  assert.equal(init.body.get('tag_audio_events'), 'false');
  assert.equal(init.body.get('timestamps_granularity'), 'none');
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls[0].arguments, ['transcript_ms', assertNumber(log)]);
});

test('missing key, local-only mode and decoder rejection never upload to Scribe', async t => {
  const request = t.mock.fn();
  for (const config of [{ ELEVENLABS_API_KEY: ' ' }, { ...speech, STT_PROVIDER: ' whisper ' }]) {
    const mock = processes();
    await transcribe({ bytes }, { ...mock, env: { ...env, ...config }, request });
    assert.deepEqual(mock.calls.map(call => call.command), ['ffmpeg', 'whisper-cli']);
  }
  for (const [fail, status] of [[1, 400], ['ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 413]]) {
    await assert.rejects(transcribe({ bytes }, { ...processes({ fail }), env: speech, request }), { status });
  }
  await assert.rejects(transcribe({ bytes: Buffer.alloc(2097153) }, { env: speech, request }), { status: 413 });
  assert.equal(request.mock.callCount(), 0);
});

test('Scribe failures reuse the decoded clip once on warm Whisper without forwarding credentials', async t => {
  const log = t.mock.method(console, 'info', () => {});
  const failures = [
    ...[401, 403, 429, 503].map(status => () => new Response('private', { status })),
    () => { throw new Error('private'); },
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    () => new Response('{"text":"wrong MIME"}'),
    ...[null, 42, ' ', '[BLANK_AUDIO]', 'x'.repeat(16385)].map(text => () => Response.json({ text })),
  ];
  for (const fail of failures) {
    const mock = processes();
    const request = t.mock.fn(() => Response.json({ text: 'local' }));
    request.mock.mockImplementationOnce(fail);
    const options = { ...mock, env: { ...speech, WHISPER_SERVER_PORT: '3338' }, request };
    assert.deepEqual(await transcribe({ bytes }, options), { text: 'local' });
    assert.deepEqual(mock.calls.map(call => call.command), ['ffmpeg']);
    assert.equal(request.mock.callCount(), 2);
    const [url, init] = request.mock.calls[1].arguments;
    assert.equal(url, 'http://127.0.0.1:3338/inference');
    assert.equal(new Headers(init.headers).has('xi-api-key'), false);
    assert.equal(init.body.get('file').size, 46);
    assert.equal(init.signal.aborted, false);
  }
  assert.equal(log.mock.callCount(), failures.length);
  assert.ok(log.mock.calls.every(({ arguments: args }) =>
    args.length === 2 && args[0] === 'transcript_ms' && Number.isFinite(args[1])));
});

test('the Scribe deadline falls back to the CLI, but caller cancellation stops the turn', async t => {
  const timer = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => timer.signal);
  const controller = new AbortController();
  const input = { bytes, signal: controller.signal };
  const mock = processes();
  const request = t.mock.fn((_url, { signal }) => {
    timer.abort(new DOMException('timeout', 'TimeoutError'));
    signal.throwIfAborted();
  });
  const options = { ...mock, env: { ...env, ...speech }, request };
  assert.deepEqual(await transcribe(input, options), { text: 'example' });
  assert.equal(timeout.mock.calls[0].arguments[0], 1000);
  assert.deepEqual(mock.calls.map(call => call.command), ['ffmpeg', 'whisper-cli']);
  assert.equal(controller.signal.aborted, false);
  timeout.mock.restore();

  request.mock.mockImplementationOnce((_url, { signal }) => {
    controller.abort();
    signal.throwIfAborted();
  });
  await assert.rejects(transcribe(input, options), { name: 'AbortError' });
  assert.equal(request.mock.calls[1].arguments[1].signal.aborted, true);
  assert.deepEqual(mock.calls.map(call => call.command), ['ffmpeg', 'whisper-cli', 'ffmpeg']);
});

test('failed Scribe with no safe local fallback exposes only the generic error', async t => {
  const request = t.mock.fn(() => new Response('private', { status: 403 }));
  for (const port of ['', '3338@remote.example']) {
    const options = { ...processes(), env: { ...speech, WHISPER_SERVER_PORT: port }, request };
    await assert.rejects(transcribe({ bytes }, options), unavailable);
  }
  assert.equal(request.mock.callCount(), 2);
});

const headers = { 'Content-Type': 'audio/mpeg', 'X-Private': 'private' };
const line = { text: 'Example' };

test('Mali and the barista use Sarah and Brian by default and keep distinct voice overrides', async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  t.mock.method(console, 'info', () => {});
  const sarah = 'EXAVITQu4vr4xnSDxMaL';
  const brian = 'nPczCjzI2devNBz1zQrb';
  const chris = 'iP95p4xoKVk53GoZ742B';
  for (const [config, expected] of [
    [{}, [sarah, brian]],
    [{ ELEVENLABS_VOICE_ID: 'market', ELEVENLABS_BARISTA_VOICE_ID: ' ' }, ['market', brian]],
    [{ ELEVENLABS_VOICE_ID: sarah, ELEVENLABS_BARISTA_VOICE_ID: ' ' + sarah }, [sarah, brian]],
    [{ ELEVENLABS_VOICE_ID: brian }, [brian, chris]],
    [{ ELEVENLABS_BARISTA_VOICE_ID: ' cafe ' }, [sarah, 'cafe']],
  ]) {
    process.env = { ELEVENLABS_API_KEY: randomUUID(), ...config };
    const voices = [];
    const service = createServices({ exa: null, convex: null, generateJSON: null,
      speechRequest(url) {
        voices.push(new URL(url).pathname.split('/').at(-2));
        return new Response(bytes, { headers });
      },
    });
    const { game } = service;
    const { id, opening } = await game.create('Say no');
    await game.turn(id, 'market', 'No.');
    const { reply } = await game.cafe(id, 'greeting', '');
    for (const { lineId } of [opening, reply]) {
      const clip = await service.speak({ text: game.resolveLine(id, lineId), speaker: game.speakerFor(id, lineId) });
      await clip.arrayBuffer();
    }
    assert.deepEqual(voices, expected);
  }
});

test('MP3 arrives before upstream closes and timing excludes content', async t => {
  const log = t.mock.method(console, 'info', () => {});
  let source;
  const request = t.mock.fn(() => new Response(new ReadableStream({
    start(controller) { source = controller; },
  }), { headers }));
  const response = await speak(line, { env: speech, request });
  const [url, init] = request.mock.calls[0].arguments;
  assert.equal(url, 'https://api.elevenlabs.io/v1/text-to-speech/mock/stream?output_format=mp3_44100_128');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['xi-api-key'], speech.ELEVENLABS_API_KEY);
  assert.deepEqual(JSON.parse(init.body), { ...line, model_id: 'eleven_flash_v2_5' });
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.has('x-private'), false);
  assert.equal(log.mock.callCount(), 0);
  const reader = response.body.getReader();
  source.enqueue(bytes);
  assert.deepEqual((await reader.read()).value, bytes);
  source.enqueue(bytes);
  source.close();
  assert.deepEqual((await reader.read()).value, bytes);
  assert.ok((await reader.read()).done);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls[0].arguments, ['first_audio_byte_ms', assertNumber(log)]);
});

test('missing configuration and empty lines never invoke fetch', async t => {
  const request = t.mock.fn();
  for (const key of Object.keys(speech)) {
    await assert.rejects(speak(line, { env: { ...speech, [key]: '' }, request }), unavailable);
  }
  await assert.rejects(speak({ text: ' ' }, { env: speech, request }), { status: 400 });
  assert.equal(request.mock.callCount(), 0);
});

test('fetch, status, MIME and mid-stream errors stay private', async () => {
  for (const request of [
    async () => { throw new Error('private'); },
    () => new Response('private', { status: 429 }),
    () => Response.json({ private: true }),
  ]) await assert.rejects(speak(line, { env: speech, request }), unavailable);
  const request = () => new Response(new ReadableStream({
    start(controller) { controller.error(new Error('private')); },
  }), { headers });
  const response = await speak(line, { env: speech, request });
  await assert.rejects(response.arrayBuffer(), unavailable);
});

test('signal abort and downstream cancellation both stop upstream reads', async t => {
  for (const abort of [true, false]) {
    const controller = new AbortController();
    const cancel = t.mock.fn();
    const request = t.mock.fn(() => new Response(new ReadableStream({ cancel }), { headers }));
    const response = await speak({ ...line, signal: controller.signal }, { env: speech, request });
    assert.equal(request.mock.calls[0].arguments[1].signal, controller.signal);
    if (abort) {
      controller.abort();
      await assert.rejects(response.arrayBuffer(), { name: 'AbortError' });
    } else await response.body.cancel();
    assert.equal(cancel.mock.callCount(), 1);
  }
});
