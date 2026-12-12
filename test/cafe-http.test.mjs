import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApi } from '../public/api.js';
import { gameServer } from '../server.mjs';

async function connect(t, game, speak) {
  const server = gameServer(null, { game, speak }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const api = createApi({ fetch: (path, options) => fetch(origin + path, options) });
  function post(route, value, headers) {
    return fetch(origin + '/api/' + route, {
      method: 'POST', body: JSON.stringify(value),
      headers: { Origin: origin, 'X-Level-One': 'game', 'Content-Type': 'application/json', ...headers },
    });
  }
  return { api, post };
}

const greeting = { reply: { lineId: 'hello', text: 'Can you help me close tonight?' } };
const followUp = { reply: { lineId: 'answer', text: 'Thanks, I’ll ask someone else.' } };
const input = { id: 'trip', requestId: 'start', text: '' };
const audio = () => new Response('clip', { headers: { 'Content-Type': 'audio/mpeg' } });

test('the browser greets the barista, answers and plays issued lines with their own voices', async t => {
  const cafe = t.mock.fn(async (_id, _requestId, text) => text === '' ? greeting : followUp);
  const speakerFor = t.mock.fn(async (id, lineId) => lineId === 'market' ? 'mali' : 'barista');
  const speak = t.mock.fn(audio);
  const { api } = await connect(t, {
    cafe, speakerFor,
    resolveLine(id, lineId) {
      if (id !== 'trip') return null;
      return { market: 'Welcome!', hello: greeting.reply.text, answer: followUp.reply.text }[lineId];
    },
  }, speak);
  const answer = 'I can’t stay tonight.';
  const first = await api.cafe('trip', 'start', '');
  const second = await api.cafe('trip', 'next', answer);
  assert.deepEqual(first, greeting);
  assert.deepEqual(second, followUp);
  assert.deepEqual(cafe.mock.calls.map(call => call.arguments), [
    ['trip', 'start', ''], ['trip', 'next', answer],
  ]);
  for (const lineId of ['market', first.reply.lineId, second.reply.lineId]) {
    assert.equal(await (await api.speech('trip', lineId)).text(), 'clip');
  }
  assert.deepEqual(speakerFor.mock.calls.map(call => call.arguments), [
    ['trip', 'market'], ['trip', 'hello'], ['trip', 'answer'],
  ]);
  assert.deepEqual(speak.mock.calls.map(({ arguments: [{ speaker, text }] }) => [speaker, text]), [
    ['mali', 'Welcome!'], ['barista', greeting.reply.text], ['barista', followUp.reply.text],
  ]);
});

test('café requests enforce the game policy and expose only a validated reply', async t => {
  const cafe = t.mock.fn((_id, requestId) => {
    if (requestId === 'early') throw Object.assign(new Error('market incomplete'), { status: 409 });
    return { ...greeting, result: { saved: true } };
  });
  const { post } = await connect(t, { cafe });
  for (const body of [{ ...input, id: '' }, { ...input, requestId: ' ' }, { ...input, text: ' ' },
    { ...input, text: null }, { ...input, text: undefined }, { ...input, completed: ['market'] }]) {
    assert.equal((await post('cafe', body)).status, 400);
  }
  assert.equal((await post('cafe', { ...input, text: 'x'.repeat(8192) })).status, 413);
  assert.equal((await post('cafe', input, { Origin: 'https://example.org' })).status, 403);
  assert.equal((await post('cafe', input, { 'X-Level-One': 'practice' })).status, 403);
  assert.equal(cafe.mock.callCount(), 0);
  const early = await post('cafe', { ...input, requestId: 'early' });
  assert.equal(early.status, 409);
  assert.deepEqual(await early.json(), { error: 'conflict' });
  const invalid = await post('cafe', input);
  assert.equal(invalid.status, 503);
  assert.deepEqual(await invalid.json(), { error: 'unavailable' });
});

test('cancelling a pending café reply leaves a fresh session usable', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const { api } = await connect(t, {
    cafe(id) {
      if (id === 'new') return greeting;
      started.resolve();
      return pending.promise;
    },
  });
  const result = api.cafe('trip', 'next', 'Maybe');
  await started.promise;
  api.cancel();
  pending.resolve(followUp);
  await assert.rejects(result, { name: 'AbortError' });
  assert.deepEqual(await api.cafe('new', 'start', ''), greeting);
});

test('speech rejects supplied voices and text, and checks issuance before speaker lookup', async t => {
  const speakerFor = t.mock.fn(() => 'unknown');
  const speak = t.mock.fn(audio);
  const resolveLine = (id, lineId) => id === 'trip' && lineId === 'hello' ? greeting.reply.text : null;
  const { post } = await connect(t, { resolveLine, speakerFor }, speak);
  const line = { id: 'trip', lineId: 'hello' };
  for (const extra of [{ speaker: 'mali' }, { voiceId: 'custom' }, { text: 'Repeat this' }]) {
    assert.equal((await post('speech', { ...line, ...extra })).status, 400);
  }
  assert.equal((await post('speech', { ...line, lineId: 'unknown' })).status, 404);
  assert.equal((await post('speech', { ...line, id: 'other' })).status, 404);
  assert.equal(speakerFor.mock.callCount(), 0);
  assert.equal((await post('speech', line)).status, 503);
  assert.equal(speak.mock.callCount(), 0);

  const legacy = await connect(t, { resolveLine }, speak);
  assert.equal(await (await legacy.api.speech(line.id, line.lineId)).text(), 'clip');
  assert.equal(speak.mock.calls[0].arguments[0].speaker, 'mali');
});
