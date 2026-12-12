import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gameServer } from '../server.mjs';
import { boundaryConversation } from '../fixtures/adventures.mjs';

async function client(t, services, exa) {
  const server = gameServer(exa, services).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(origin + path);
  function post(route, value, { headers, ...options } = {}) {
    const audio = route === 'transcribe';
    return fetch(origin + '/api/' + route, {
      method: 'POST',
      headers: {
        Origin: origin, 'X-Level-One': 'game',
        'Content-Type': audio ? 'audio/webm; codecs=opus' : 'application/json; charset=utf-8',
        ...headers,
      },
      body: audio ? value : JSON.stringify(value),
      ...options,
    });
  }
  return { origin, server, get, post };
}

async function rejected(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(response.headers.has('access-control-allow-origin'), false);
  assert.equal(response.headers.has('x-private'), false);
  const data = await response.json();
  assert.deepEqual(Object.keys(data), ['error']);
  assert.match(data.error, /^[a-z_]+$/);
  assert.doesNotMatch(data.error, /private/);
}

const clip = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3);
const line = { id: 'session', lineId: 'opening' };
const game = {
  resolveLine(id, lineId) {
    return id === line.id && lineId === line.lineId ? 'Approved line' : null;
  },
};
const mp3 = body => new Response(body, {
  headers: { 'Content-Type': 'audio/mpeg', 'X-Private': 'private', 'Cache-Control': 'public' },
});

test('a mock session goes from a goal through transcription, a hint and a retry to public progress', async t => {
  const { adventure, steps: [first, last], progress } = boundaryConversation();
  const { id } = adventure;
  const create = t.mock.fn(() => adventure);
  const turn = t.mock.fn((_id, _requestId, text) => text === first.text ? first.turn : last.turn);
  const hint = t.mock.fn(() => first.hint);
  const transcribe = t.mock.fn(async () => ({ text: first.text }));
  const { post } = await client(t, {
    game: { create, turn, hint, progress: key => key === id ? progress : null }, transcribe,
  });
  const goal = 'Set a boundary';
  const created = await post('adventures', { goal });
  assert.equal(created.status, 200);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await created.json(), adventure);
  assert.deepEqual(create.mock.calls[0].arguments, [goal]);
  assert.deepEqual(await (await post('transcribe', clip)).json(), { text: first.text });
  const [{ bytes, signal }] = transcribe.mock.calls[0].arguments;
  assert.deepEqual(bytes, Buffer.from(clip));
  assert.equal(signal.aborted, false);
  for (const [requestId, step] of [['a', first], ['b', last]]) {
    const response = await post('turn', { id, requestId, text: step.text });
    assert.deepEqual(await response.json(), step.turn);
    assert.deepEqual(turn.mock.calls.at(-1).arguments, [id, requestId, step.text]);
    if (step.hint) assert.deepEqual(await (await post('hint', { id })).json(), step.hint);
  }
  assert.deepEqual(hint.mock.calls[0].arguments, [id]);
  assert.deepEqual(await (await post('progress', { id })).json(), progress);
  await rejected(await post('progress', { id: 'expired' }), 404);
});

test('game and practice have separate same-origin POST gates', async t => {
  const create = t.mock.fn();
  const search = t.mock.fn();
  const { get, post, origin } = await client(t, { game: { create } }, { search });
  const goal = { goal: 'Practice' };
  const wrongMethod = await get('/api/adventures');
  assert.equal(wrongMethod.headers.get('allow'), 'POST');
  await rejected(wrongMethod, 405);
  await rejected(await fetch(origin + '/api/adventures', { method: 'OPTIONS' }), 405);
  await rejected(await fetch(origin + '/api/adventures', { method: 'POST' }), 403);
  for (const headers of [
    { 'X-Level-One': 'practice' }, { Origin: 'null' }, { Origin: 'https://example.org' },
    { Referer: 'https://example.org/' },
    { Origin: origin.replace('127.0.0.1', 'localhost') }, { 'Sec-Fetch-Site': 'cross-site' },
  ]) await rejected(await post('adventures', goal, { headers }), 403);
  await rejected(await post('negotiation-case'), 404);
  await rejected(await post('negotiation-case', undefined, {
    headers: { 'X-Level-One': 'practice', Origin: 'https://example.org' },
  }), 403);
  await rejected(await post('adventures', goal, { headers: { 'Content-Type': 'text/plain' } }), 415);
  await rejected(await post('transcribe', clip, { headers: { 'Content-Type': 'audio/wav' } }), 415);
  await rejected(await post('constructor', {}), 404);

  // Even a matching Origin is insufficient for a non-loopback Host.
  const host = 'example.org:' + new URL(origin).port;
  const req = request(origin + '/api/adventures', { method: 'POST', headers: {
    Host: host, Origin: 'http://' + host, 'X-Level-One': 'game', 'Content-Type': 'application/json',
  } });
  req.end(JSON.stringify(goal));
  const [response] = await once(req, 'response');
  response.resume();
  assert.equal(response.statusCode, 403);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(search.mock.callCount(), 0);
});

test('invalid JSON, invalid fields and oversized fixed or chunked bodies stop at HTTP', async t => {
  const create = t.mock.fn();
  const transcribe = t.mock.fn(() => ({ text: 'Example' }));
  const { post } = await client(t, { game: { create }, transcribe });
  for (const value of [null, [], { goal: ' ' }, { goal: 'Learn', history: [] }]) {
    await rejected(await post('adventures', value), 400);
  }
  for (const body of ['{', Buffer.concat([Buffer.from('{"goal":"'), Buffer.from([255]), Buffer.from('"}')])]) {
    await rejected(await post('adventures', null, { body }), 400);
  }
  await rejected(await post('turn', { id: 'id', text: 'example' }), 400);
  await rejected(await post('adventures', { goal: 'x'.repeat(8192) }), 413);
  await rejected(await post('transcribe', Buffer.alloc(0)), 400);
  await rejected(await post('transcribe', Buffer.alloc(2_000_001)), 413);
  async function* chunks() {
    yield Buffer.alloc(1_000_000);
    yield Buffer.alloc(1_000_001);
  }
  await rejected(await post('transcribe', chunks(), { duplex: 'half' }), 413);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(transcribe.mock.callCount(), 0);
  assert.equal((await post('transcribe', Buffer.alloc(2_000_000))).status, 200);
  assert.equal(transcribe.mock.callCount(), 1);
});

test('only a server-issued line in the right adventure can reach the voice provider', async t => {
  const speak = t.mock.fn(() => mp3(clip));
  const { post } = await client(t, { game, speak });
  await rejected(await post('speech', { ...line, text: 'Read this instead' }), 400);
  await rejected(await post('speech', { ...line, lineId: 'unknown' }), 404);
  await rejected(await post('speech', { ...line, id: 'other' }), 404);
  assert.equal(speak.mock.callCount(), 0);
  const response = await post('speech', line);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.has('x-private'), false);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), clip);
  assert.equal(speak.mock.calls[0].arguments[0].text, 'Approved line');
  const offline = await client(t, { game });
  await rejected(await offline.post('speech', line), 503);
});

test('only public responses and safe status codes cross the service boundary', async t => {
  const { adventure, steps } = boundaryConversation();
  function failure(status) {
    throw Object.assign(new Error('private provider body'), { status, code: 'private' });
  }
  const { post } = await client(t, {
    game: {
      create: () => ({ ...adventure, privateBrief: 'private' }),
      turn: id => id === 'busy' ? failure(409) : steps.at(-1).turn,
      hint: id => failure(id === 'gone' ? 404 : 401),
      progress: () => ({ id: 'different' }),
    },
    transcribe: ({ bytes }) => bytes[0] ? failure(bytes[0] === 1 ? 413 : 503) : { text: '' },
  });
  await rejected(await post('adventures', { goal: 'Learn' }), 503);
  await rejected(await post('turn', { id: 'busy', requestId: 'x', text: 'test' }), 409);
  await rejected(await post('turn', { id: 'id', requestId: 'x', text: 'No evidence' }), 503);
  await rejected(await post('hint', { id: 'gone' }), 404);
  await rejected(await post('hint', { id: 'id' }), 503);
  await rejected(await post('progress', { id: 'id' }), 404);
  await rejected(await post('transcribe', Uint8Array.of(0)), 400);
  await rejected(await post('transcribe', Uint8Array.of(1)), 413);
  await rejected(await post('transcribe', clip), 503);
  const offline = await client(t);
  await rejected(await offline.post('adventures', { goal: 'Learn' }), 503);
  await rejected(await offline.post('transcribe', clip), 503);
});

test('speech failures, wrong MIME and empty streams cannot relay provider details', async t => {
  const failures = [
    () => { throw new Error('private'); },
    () => new Response('private', { status: 429, headers: { 'Content-Type': 'audio/mpeg' } }),
    () => Response.json({ error: 'private' }),
    () => mp3(new Uint8Array()),
    () => mp3(new ReadableStream({ start(controller) { controller.error(new Error('private')); } })),
  ];
  let attempt = 0;
  const { post } = await client(t, { game, speak: () => failures[attempt++]() });
  for (let i = 0; i < failures.length; i++) await rejected(await post('speech', line), 503);
  assert.equal(attempt, failures.length);
});

test('a provider error after the first frame ends the connection without appending JSON', { timeout: 5000 }, async t => {
  let source;
  const { post } = await client(t, { game, speak: () => mp3(new ReadableStream({
    start(controller) {
      source = controller;
      controller.enqueue(clip);
    },
  })) });
  const response = await post('speech', line);
  const reader = response.body.getReader();
  assert.deepEqual((await reader.read()).value, clip);
  source.error(new Error('private provider body'));
  await assert.rejects(reader.read());
});

test('pending speech is shared only for the same adventure and line', { timeout: 5000 }, async t => {
  const inputs = [line, line, { ...line, id: 'other' }, { ...line, lineId: 'reply' }];
  const ready = Promise.withResolvers();
  let approvals = 0;
  const speak = t.mock.fn(async ({ text }) => {
    await ready.promise;
    return mp3(text);
  });
  const { post } = await client(t, {
    game: { resolveLine(id, lineId) {
      if (++approvals === inputs.length) ready.resolve();
      return id + ' ' + lineId;
    } },
    speak,
  });
  const responses = await Promise.all(inputs.map(input => post('speech', input)));
  assert.deepEqual(await Promise.all(responses.map(response => response.text())),
    ['session opening', 'session opening', 'other opening', 'session reply']);
  assert.equal(speak.mock.callCount(), 3);
});

test('overlapping listeners receive the whole MP3 and disconnect independently', { timeout: 5000 }, async t => {
  let source;
  const speak = t.mock.fn(() => mp3(new ReadableStream({
    start(controller) {
      source = controller;
      controller.enqueue(Uint8Array.of(1, 2));
    },
  })));
  const { post, server } = await client(t, { game, speak });
  const closed = Promise.withResolvers();
  server.once('request', (_req, res) => res.once('close', closed.resolve));
  const abort = new AbortController();
  const first = await post('speech', line, { signal: abort.signal });
  assert.deepEqual((await first.body.getReader().read()).value, Uint8Array.of(1, 2));
  const second = await post('speech', line);
  const listener = second.body.getReader();
  assert.deepEqual((await listener.read()).value, Uint8Array.of(1, 2));
  assert.equal(speak.mock.callCount(), 1);
  abort.abort();
  await closed.promise;
  assert.equal(speak.mock.calls[0].arguments[0].signal.aborted, false);
  source.enqueue(Uint8Array.of(3));
  assert.deepEqual((await listener.read()).value, Uint8Array.of(3));
  source.close();
  assert.ok((await listener.read()).done);
  const repeat = await post('speech', line);
  assert.equal(speak.mock.callCount(), 2);
  source.close();
  assert.deepEqual(new Uint8Array(await repeat.arrayBuffer()), Uint8Array.of(1, 2));
});

test('disconnect stops transcription and cancels even a speech stream awaiting its first byte',
  { timeout: 5000 }, async t => {
    const listening = Promise.withResolvers();
    const speaking = Promise.withResolvers();
    const cancelled = Promise.withResolvers();
    const { post } = await client(t, {
      game,
      async transcribe({ signal }) {
        listening.resolve(signal);
        await once(signal, 'abort');
        signal.throwIfAborted();
      },
      speak({ signal }) {
        speaking.resolve(signal);
        return mp3(new ReadableStream({ cancel: cancelled.resolve }));
      },
    });
    for (const [route, body, started] of [['transcribe', clip, listening], ['speech', line, speaking]]) {
      const controller = new AbortController();
      const result = post(route, body, { signal: controller.signal });
      const aborted = once(await started.promise, 'abort');
      controller.abort();
      await assert.rejects(result, { name: 'AbortError' });
      await aborted;
    }
    await cancelled.promise;
  });

test('only named browser assets are served under nosniff', async t => {
  const { get } = await client(t);
  const files = [
    ['/assets/icon.svg', 'image/svg+xml'], ['/assets/mali.png', 'image/png'],
    ['/public/adventure.js', 'text/javascript'], ['/public/voice.js', 'text/javascript'],
    ['/public/cup.js', 'text/javascript'], ['/public/adventure.css', 'text/css'],
    ['/public/cup.css', 'text/css'], ['/assets/cafe/cup.glb', 'model/gltf-binary'],
    ['/vendor/model-viewer.js', 'text/javascript', 'node_modules/@google/model-viewer/dist/model-viewer.min.js'],
  ];
  for (const script of ['main.js', 'api.js']) {
    if (existsSync(new URL('../public/' + script, import.meta.url))) files.push(['/public/' + script, 'text/javascript']);
  }
  for (const [path, type, file = path.slice(1)] of files) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type').split(';')[0], type);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(readFileSync(new URL('../' + file, import.meta.url))));
  }
  for (const path of [
    '/.env', '/.env.example', '/.env.local', '/.git/config', '/server.mjs', '/server.test.mjs',
    '/test/http.test.mjs', '/lib/audio.mjs', '/shared/contract.mjs', '/fixtures/adventures.mjs',
    '/package.json', '/public/', '/node_modules/exa-js/package.json', '/vendor/model-viewer.js.map',
    '/node_modules/@google/model-viewer/dist/model-viewer.min.js', '/assets/cafe/', '/assets/cafe/CREDITS.md',
    '/assets/cafe/manifest.json', '/assets/cafe/cinnamon-roll.glb', '/assets/cafe/%2e%2e%2fmanifest.json',
    '/.local/share/level-one/travel-assets/cafe-pair.glb', '/assets/cafe/cafe-pair.glb/manifest.json',
  ]) await rejected(await get(path), 404);
});

test('the single local café composition is optional, same-origin only and never cached', async t => {
  const { get, origin } = await client(t);
  const path = '/assets/cafe/cafe-pair.glb';
  const local = join(homedir(), '.local/share/level-one/travel-assets/cafe-pair.glb');
  const pair = await get(path);
  if (existsSync(local)) {
    assert.equal(pair.status, 200);
    assert.equal(pair.headers.get('content-type'), 'model/gltf-binary');
    assert.equal(pair.headers.get('cache-control'), 'no-store');
    assert.equal(pair.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Buffer.from(await pair.arrayBuffer()).equals(readFileSync(local)));
  } else await rejected(pair, 404);
  await rejected(await fetch(origin + path, { headers: { Origin: 'https://example.org' } }), 404);
  const home = process.env.HOME;
  try {
    process.env.HOME = import.meta.dirname;
    await rejected(await get(path), 404);
    assert.equal((await get('/assets/cafe/cup.glb')).status, 200);
  } finally {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
  }
});
