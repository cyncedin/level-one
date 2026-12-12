import test from 'node:test';
import assert from 'node:assert/strict';
import Exa from 'exa-js';
import { gameServer } from './server.mjs';

const url = 'https://example.org/negotiation';
const example = {
  content: { conflict: 'Zwei Forderungen', agreement: 'Eine Einigung' },
  grounding: [{ field: 'agreement', confidence: 'high', citations: [
    { url, title: 'Fall' }, { url, title: 'Fall' }, { url: 'javascript:alert(1)' },
  ] }],
};

async function client(t, exa) {
  const server = gameServer(exa);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    get: path => fetch(base + path),
    practice: () => fetch(base + '/api/negotiation-case', { method: 'POST', headers: { 'X-Level-One': 'practice' } }),
  };
}

test('the SDK sends one search for simultaneous players and returns only distinct safe references', async t => {
  const requests = [];
  const exa = new Exa('test-only', { fetch: async (endpoint, init) => {
    requests.push([new URL(endpoint).pathname, JSON.parse(init.body)]);
    return Response.json({ results: [], output: example });
  } });
  const { practice } = await client(t, exa);
  const responses = await Promise.all([practice(), practice()]);
  for (const response of responses) {
    assert.deepEqual(await response.json(), { ...example.content, sources: [{ url, title: 'Fall' }] });
  }
  assert.equal(requests.length, 1);
  const [[path, body]] = requests;
  assert.equal(path, '/search');
  assert.deepEqual(body.contents, { highlights: true });
  assert.ok(body.objective && body.systemPrompt && body.outputSchema);
});

test('a missing key leaves the game playable and private files inaccessible', async t => {
  const { get, practice } = await client(t, null);
  assert.match(await (await get('/')).text(), /Praxisfall mit Exa/);
  for (const path of ['/.env.local', '/server.mjs', '/api/negotiation-case']) {
    assert.equal((await get(path)).status, 404);
  }
  assert.equal((await practice()).status, 503);
});

test('upstream errors stay private and unsupported answers can be retried', async t => {
  let attempt = 0;
  const { practice } = await client(t, { search: async () => {
    attempt++;
    if (attempt === 1) throw new Error('sensitive upstream message');
    return { output: attempt === 2 ? { ...example, grounding: [] } : example };
  } });
  assert.deepEqual(await (await practice()).json(), { error: 'search_failed' });
  assert.equal((await practice()).status, 422);
  assert.equal((await practice()).status, 200);
});
