import assert from 'node:assert/strict';
import test from 'node:test';
import { getFunctionName } from 'convex/server';
import { record, resume } from '../convex/progress.js';
import schema from '../convex/schema.js';
import { createProgressStore, newAdventureId } from '../lib/progress.mjs';

function completion() {
  return {
    id: newAdventureId(),
    title: 'A day in Chiang Mai',
    cards: [
      { place: 'market', title: 'The stall', objective: 'Decline a shift.' },
      { place: 'cafe', title: 'Another request', objective: 'Say no under pressure.' },
      { place: 'temple', title: 'A quiet visit', objective: 'Set a time limit.' },
    ],
    completed: ['market'],
  };
}

function fakeConvex() {
  const rows = [];
  const db = {
    query(table) {
      assert.equal(table, 'progress');
      return {
        withIndex(name, select) {
          assert.equal(name, 'by_adventure_id');
          const index = schema.tables.progress.export().indexes.find(item => item.indexDescriptor === name);
          assert.deepEqual(index?.fields, ['id']);
          const [field, id] = select({ eq: (key, value) => [key, value] });
          const matches = rows.filter(row => row[field] === id);
          assert.ok(matches.length <= 1);
          return { unique: () => matches[0] ?? null };
        },
      };
    },
    insert(table, value) {
      assert.equal(table, 'progress');
      rows.push({ ...structuredClone(value), _id: rows.length });
    },
    replace(key, value) {
      rows[key] = { ...structuredClone(value), _id: key };
    },
  };
  return {
    rows,
    mutation(ref, args) {
      assert.equal(getFunctionName(ref), 'progress:save');
      return record({ db }, args);
    },
    query(ref, args) {
      assert.equal(getFunctionName(ref), 'progress:load');
      return resume({ db }, args);
    },
  };
}

test('only public progress crosses the wire and survives a server restart', async () => {
  const client = fakeConvex();
  const store = createProgressStore(client);
  const expected = completion();
  const input = {
    ...structuredClone(expected), goal: 'private', transcript: ['private'],
    quote: 'private', audio: new Uint8Array(3), privateBrief: { criterion: 'private' },
  };
  input.cards[1].hiddenFacts = ['private'];
  const sent = [];
  const mutation = client.mutation;
  client.mutation = (ref, args) => {
    sent.push(structuredClone(args));
    return mutation(ref, args);
  };
  assert.equal(await store.saveProgress(input), true);
  assert.equal(await store.saveProgress(input), true);
  assert.deepEqual(sent, [expected, expected]);
  assert.deepEqual(client.rows, [{ ...expected, _id: 0 }]);

  const fresh = createProgressStore(client);
  assert.deepEqual(await fresh.loadProgress(expected.id), expected);
  const other = completion();
  assert.equal(await fresh.loadProgress(other.id), null);
  other.cards[1].objective = 'Practice with a prompt.';
  assert.equal(await fresh.saveProgress(other), true);
  assert.deepEqual(await store.loadProgress(other.id), other);
  assert.deepEqual(await fresh.loadProgress(expected.id), expected);
});

test('missing configuration or outage keeps only a local copy and never confirms a save', async () => {
  const offline = async () => { throw new Error('offline'); };
  for (const client of [null, { mutation: offline, query: offline }]) {
    const store = createProgressStore(client);
    const input = completion();
    const expected = structuredClone(input);
    assert.equal(await store.saveProgress({ ...input, quote: 'private' }), false);
    input.cards[1].title = 'Changed';
    const restored = await store.loadProgress(input.id);
    assert.deepEqual(restored, expected);
    restored.completed.push('cafe');
    assert.deepEqual(await store.loadProgress(input.id), expected);
    assert.equal(await createProgressStore(client).loadProgress(input.id), null);
  }
});

test('invalid completions and mismatched reads cannot restore another adventure', async () => {
  const client = fakeConvex();
  const store = createProgressStore(client);
  const value = completion();
  for (const patch of [{ id: '1' }, { completed: [] }, { completed: ['market', 'market'] },
    { cards: value.cards.toReversed() }, { title: {} }]) {
    assert.equal(await store.saveProgress({ ...value, ...patch }), false);
  }
  assert.deepEqual(client.rows, []);
  client.query = () => completion();
  assert.equal(await store.loadProgress(value.id), null);
});
