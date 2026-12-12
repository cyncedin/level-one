import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import {
  boundaryConversation, boundarySample, discountSample, explanationSample,
} from '../fixtures/adventures.mjs';
import { createGame } from '../lib/game.mjs';
import { createServices } from '../lib/services.mjs';
import { createApi } from '../public/api.js';
import { gameServer } from '../server.mjs';
import { validateAdventure, validatePlan, validateTurn } from '../shared/contract.mjs';

const goal = 'I want to get better at saying no';
const guided = 'A colleague needs a shift covered. Give a clear answer, then check what they understood.';
const stretch = 'Your colleague asks again and offers a favour in return. Can you hold your boundary?';
const source = { title: 'Clear decisions', url: 'https://example.org/decisions' };

async function connect(t, clients = {}) {
  const { game, exa } = createServices({ exa: null, generateJSON: null, convex: null, ...clients });
  const spoken = [], wire = [];
  const server = gameServer(exa, { game, speak({ text, speaker }) {
    spoken.push({ text, speaker });
    return new Response('clip', { headers: { 'Content-Type': 'audio/mpeg' } });
  } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const api = createApi({ fetch: async (path, options) => {
    const response = await fetch(origin + path, options);
    if (response.headers.get('content-type')?.startsWith('application/json')) {
      wire.push(await response.clone().json());
    }
    return response;
  } });
  return { api, spoken, wire };
}

test('research precedes planning, feedback follows assessment, and one public save restores the café', async t => {
  const draft = boundarySample();
  draft.adventure.sources = [{ title: 'Invented', url: 'https://invented.example/guide' }];
  draft.adventure.learning.steps[0].sourceIndexes = [0, 1, 99];
  const other = { title: 'www.example.org', url: 'https://www.example.org/confidence' };
  const notes = ['Assertive communication builds confidence.', 'Assertive communication makes decisions clear so others can plan.'];
  const events = [], dialogue = [], writes = [], barista = [];
  const exa = { async search(topic) {
    await Promise.resolve();
    events.push(topic);
    return { results: [
      { url: other.url, highlights: [notes[0]] },
      { url: 'http://example.org/rejected', highlights: [notes[1]] },
      { ...source, highlights: [notes[1]] },
    ] };
  } };
  function generateJSON({ input, schema }) {
    if (input.goal) {
      events.push(input);
      return draft;
    }
    if (input.greeting) {
      barista.push(input);
      return { reply: 'Can you help me close the café tonight?' };
    }
    dialogue.push(input);
    return {
      reply: 'Can I count on you?', winReply: 'Thank you.', discovery: false,
      evidence: input.history.at(-1).text, effect: 'Mali changes her plans.',
      feedback: schema.properties.feedback.enum[0],
    };
  }
  const convex = {
    mutation(_ref, row) { writes.push(structuredClone(row)); return true; },
    query(_ref, { id }) { return writes.find(row => row.id === id); },
  };
  const { api, spoken, wire } = await connect(t, { exa, generateJSON, convex });
  const adventure = await api.create(goal);
  const { id, title, opening, cards, learning } = adventure;
  assert.deepEqual(events, ['assertive communication', { goal, notes }]);
  assert.equal(adventure.mode, 'live');
  assert.deepEqual(adventure.sources, [other, source]);
  assert.equal(learning.research, 'grounded');
  assert.deepEqual(learning.steps.map(step => step.place), ['market', 'cafe', 'temple']);
  assert.deepEqual(learning.steps[0].sourceIndexes, [1]);
  assert.deepEqual(wire[0], adventure);

  const retry = await api.turn(id, 'first', 'Maybe');
  assert.equal(retry.status, 'playing');
  assert.match(retry.feedback, /might cover.*make your decision clear/i);
  assert.deepEqual(wire[1], retry);
  assert.equal(writes.length, 0);
  const finish = () => api.turn(id, 'retry', 'No.');
  const [win, duplicate] = await Promise.all([finish(), finish()]);
  assert.deepEqual(duplicate, win);
  assert.equal(win.status, 'completed');
  assert.equal(win.result.saved, true);
  assert.equal(win.result.quote, 'No.');
  assert.equal(win.result.next.objective, guided);
  assert.match(win.feedback, /clear refusal.*call her sister/);
  assert.deepEqual(wire[2], win);
  assert.equal(dialogue.length, 2);
  assert.deepEqual(dialogue[0].lesson, { skill: learning.steps[0].skill, principle: learning.steps[0].principle });
  assert.deepEqual(dialogue[1].history, [
    { speaker: 'mali', text: opening.text }, { speaker: 'player', text: 'Maybe' },
    { speaker: 'mali', text: retry.reply.text }, { speaker: 'player', text: 'No.' },
  ]);
  for (const line of [opening, retry.reply, win.reply]) await (await api.speech(id, line.lineId)).text();
  await assert.rejects(api.speech(id, retry.feedback));
  assert.deepEqual(spoken, [opening, retry.reply, win.reply].map(({ text }) => ({ speaker: 'mali', text })));
  const row = { id, title, cards: [cards[0], win.result.next, cards[2]], completed: ['market'] };
  assert.deepEqual(writes, [row]);
  for (const secret of [draft.privateBrief.criterion, ...draft.privateBrief.hiddenFacts, 'invented.example']) {
    assert.ok(!JSON.stringify([wire, spoken, writes]).includes(secret));
  }
  for (const feedback of [retry.feedback, win.feedback]) assert.ok(!JSON.stringify([spoken, writes]).includes(feedback));

  const fresh = await connect(t, { convex, generateJSON, exa });
  assert.deepEqual(await fresh.api.progress(id), row);
  assert.deepEqual(fresh.wire, [row]);
  await assert.rejects(fresh.api.speech(id, win.reply.lineId));
  await fresh.api.cafe(id, 'greeting', '');
  assert.deepEqual(barista, [{ objective: guided, boundary: true, greeting: true, history: [] }]);
  const next = await fresh.api.create(goal);
  assert.notEqual(next.id, id);
  await assert.rejects(fresh.api.progress(next.id));
  assert.deepEqual(writes, [row]);
});

test('a hedged refusal gets one question and separate coaching before a clear no at each stop', async t => {
  const writes = [];
  const convex = { mutation(_ref, row) { writes.push(structuredClone(row)); return true; } };
  // The model accepts even the first attempt. The game still decides when the exercise ends.
  const { api, spoken } = await connect(t, { convex, generateJSON({ input, schema }) {
    if (input.goal) return boundarySample();
    if (input.greeting) return { reply: 'Could you help me close the café tonight?' };
    if (input.boundary) return { reply: 'Understood, I’ll handle closing tonight.' };
    return {
      reply: 'Thanks, I’ll arrange cover.', winReply: 'Thank you.', discovery: false,
      evidence: input.history.at(-1).text, effect: 'Mali arranges cover.',
      feedback: schema.properties.feedback.enum[0],
    };
  } });
  const { id, mode } = await api.create(goal);
  assert.equal(mode, 'live');
  const hedge = 'Oh I wish I could, but unfortunately I can’t';
  const retry = await api.turn(id, 'hedge', hedge);
  assert.equal(retry.status, 'playing');
  assert.match(retry.feedback, /wish|unfortunately/i);
  assert.match(retry.reply.text, /^[^?]+\?$/);
  assert.equal(writes.length, 0);
  const win = await api.turn(id, 'clear', 'No.');
  assert.equal(win.status, 'completed');
  assert.equal(win.result.quote, 'No.');
  assert.equal(win.result.next.objective, guided);
  assert.doesNotMatch(win.reply.text, /\?/);

  await api.cafe(id, 'open', '');
  const cafeRetry = await api.cafe(id, 'cafe-hedge', hedge + ' close tonight.');
  assert.equal(cafeRetry.practice.state, 'active');
  assert.match(cafeRetry.practice.feedback, /wish|unfortunately/i);
  assert.match(cafeRetry.reply.text, /^[^?]+\?$/);
  const done = await api.cafe(id, 'cafe-clear', 'No, I can’t close tonight.');
  assert.equal(done.practice.state, 'complete');
  assert.doesNotMatch(done.reply.text, /\?/);

  const turns = [retry, win, cafeRetry, done];
  for (const { reply } of turns) await (await api.speech(id, reply.lineId)).arrayBuffer();
  assert.deepEqual(spoken.map(line => line.text), turns.map(turn => turn.reply.text));
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].completed, ['market']);
  for (const feedback of [retry.feedback, win.feedback, cafeRetry.practice.feedback]) {
    assert.ok(spoken.every(line => !line.text.includes(feedback)));
    assert.ok(!JSON.stringify(writes).includes(JSON.stringify(feedback)));
  }
});

test('absent research stays unverified, planner failure is labelled, and Classic runs only on request', async t => {
  const search = t.mock.fn((_query, options) => {
    if (!options.outputSchema) throw new Error();
    return { output: { content: { conflict: 'Preis', agreement: 'Abholung' }, grounding: [{ citations: [source] }] } };
  });
  const draft = boundarySample();
  draft.adventure.learning.steps[0].sourceIndexes = [0];
  draft.adventure.learning.research = 'grounded';
  let available = true;
  const { api } = await connect(t, { exa: { search }, generateJSON() {
    if (available) return draft;
    throw new Error();
  } });
  const live = await api.create(goal);
  assert.equal(live.mode, 'live');
  assert.equal(live.learning.research, 'unverified');
  assert.deepEqual(live.learning.steps[0].sourceIndexes, []);
  assert.deepEqual(live.sources, []);
  available = false;
  const sample = await api.create(goal);
  assert.equal(sample.mode, 'sample');
  assert.equal(sample.learning.research, 'unverified');
  assert.deepEqual(sample.sources, []);
  assert.match(sample.learning.steps[0].example, /drive you.*book a ride/);
  assert.ok(sample.learning.steps.every(step => !step.sourceIndexes.length));
  const first = await api.turn(sample.id, 'first', 'No.');
  assert.equal(first.result.next.objective, stretch);
  assert.equal(first.result.saved, false);
  assert.match(first.feedback, /refusal/);
  assert.match((await api.cafe(sample.id, 'open', '')).reply.text, /^\[Sample\].*in return/);
  assert.deepEqual(search.mock.calls.map(call => call.arguments[0]), ['assertive communication', 'assertive communication']);
  assert.deepEqual(await api.practice(), { conflict: 'Preis', agreement: 'Abholung', sources: [source] });
  assert.equal(search.mock.callCount(), 3);
  assert.match(search.mock.calls[2].arguments[0], /^Praxisbeispiel/);
});

test('offline coaching and clarification select guided practice without requiring a reason', async t => {
  const { api } = await connect(t);
  for (const useHint of [false, true]) {
    const { id } = await api.create(goal);
    if (useHint) await api.hint(id);
    else {
      const accepted = await api.turn(id, 'offer', 'No problem, I can cover it.');
      assert.equal(accepted.status, 'playing');
      assert.match(accepted.feedback, /offer to help/);
    }
    const win = await api.turn(id, 'answer', 'I can’t take the shift tonight.');
    assert.equal(win.result.next.objective, guided);
    assert.equal((await api.progress(id)).cards[1].objective, guided);
  }
});

test('boundary coaching stays usable when a question times out or quotes the player', async t => {
  const { api, wire } = await connect(t, { generateJSON({ input, schema }) {
    if (input.goal) return boundarySample();
    if (schema.properties.question) {
      if (input.history.length === 1) throw new DOMException('private provider error', 'TimeoutError');
      return { question: 'What does "Maybe" mean to Mali?' };
    }
    return { reply: 'Can I count on you?', winReply: 'Thank you.', evidence: '', discovery: false,
      effect: 'Mali plans ahead.' };
  } });
  const { id, mode } = await api.create(goal);
  assert.equal(mode, 'live');
  assert.equal((await api.hint(id)).question, 'What decision does Mali need to make tonight?');
  assert.equal((await api.turn(id, 'maybe', 'Maybe.')).status, 'playing');
  assert.equal((await api.hint(id)).question, 'What can Mali plan after hearing your answer?');
  const win = await api.turn(id, 'no', 'No.');
  assert.equal(win.status, 'completed');
  assert.equal(win.result.next.objective, guided);
  assert.doesNotMatch(JSON.stringify(wire), /private provider error|mean to Mali/);
});

test('a short private rubric shared with a teaching phrase cannot break a valid refusal', async t => {
  const draft = boundarySample();
  draft.privateBrief.criterion = 'Clear refusal';
  const { api, wire, spoken } = await connect(t, { generateJSON: ({ input }) => input.goal ? draft : {
    reply: 'Can I count on you?', winReply: 'Thank you.', evidence: '', discovery: false, effect: 'Mali plans ahead.',
  } });
  const { id, mode } = await api.create(goal);
  assert.equal(mode, 'live');
  const win = await api.turn(id, 'no', 'No.');
  assert.equal(win.status, 'completed');
  assert.equal(win.result.quote, 'No.');
  assert.match(win.feedback, /arrange cover/);
  await (await api.speech(id, win.reply.lineId)).arrayBuffer();
  assert.doesNotMatch(JSON.stringify([wire, spoken]), /clear refusal/i);
});

test('private answers and proposed feedback never reach a discount retry or its audio', async t => {
  const draft = discountSample();
  draft.adventure.learning = { research: 'unverified', steps: [
    { place: 'market', skill: 'Calculate a discount', principle: 'Find the saving, then subtract it.',
      example: '10% off 50 saves 5, leaving 45 to pay.', sourceIndexes: [] },
    { place: 'cafe', skill: 'Compare offers', principle: 'Compare final prices.',
      example: 'A 30 baht lunch costs 27 after 10% off, or 25 with a 5 baht coupon.', sourceIndexes: [] },
    { place: 'temple', skill: 'Budget', principle: 'Add the final prices before you decide.',
      example: 'Two 45 baht tickets leave 10 baht from a 100 baht budget.', sourceIndexes: [] },
  ] };
  const { api, wire, spoken } = await connect(t, { generateJSON: ({ input }) => input.goal ? draft : {
    reply: draft.privateBrief.hiddenFacts[0], winReply: 'Thank you.', evidence: input.history.at(-1).text,
    discovery: false, effect: 'Mali prints a sign.', feedback: draft.privateBrief.criterion,
  } });
  const { id, mode, mechanic, learning } = await api.create('Understand percentage discounts');
  assert.equal(mode, 'live');
  assert.equal(mechanic, 'solve');
  assert.deepEqual(learning, draft.adventure.learning);
  const retry = await api.turn(id, 'wrong', '800 minus 25 is 775.');
  assert.equal(retry.status, 'playing');
  assert.match(retry.feedback, /percentage.*share/i);
  await (await api.speech(id, retry.reply.lineId)).text();
  assert.deepEqual(spoken, [{ speaker: 'mali', text: retry.reply.text }]);
  assert.doesNotMatch(JSON.stringify([wire, spoken]), /\b(?:200|600)\b|criterion|hiddenFacts|winReply/);
});

test('server and browser reject malformed citations, unsafe links and false research claims', async () => {
  for (const change of [
    a => a.learning.steps.reverse(), a => a.learning.steps.pop(), a => a.learning.research = 'verified',
    a => a.learning.steps[0].sourceIndexes = [], a => a.learning.steps[2].sourceIndexes = [1],
    a => a.learning.steps[1].sourceIndexes = [-1], a => a.learning.steps[1].sourceIndexes = [0.5],
    a => a.learning.steps[0].sourceIndexes = ['0'], a => a.learning.steps[0].sourceIndexes = [0, 0],
    a => a.learning.steps[1].principle = 'Open https://invented.example/',
    a => a.learning.steps[0].example = 'javascript:alert(1)', a => a.learning.steps[2].skill = ' ',
    a => a.sources[0].url = 'https://127.0.0.1/', a => a.sources[0].url = 'https://user@example.org/',
    a => a.sources[0].url = 'http://example.org/', a => a.mode = 'sample',
    a => a.sources.push(a.sources[0]), a => a.sources[0].title = 'www.invented.example',
  ]) {
    const { adventure } = boundarySample();
    adventure.mode = 'live';
    adventure.sources = [{ ...source }];
    adventure.learning.research = 'grounded';
    adventure.learning.steps[0].sourceIndexes = [0];
    change(adventure);
    assert.throws(() => validateAdventure(adventure));
    await assert.rejects(createApi({ fetch: async () => Response.json(adventure) }).create(goal));
  }
});

test('a copied criterion, hidden fact or unresearched source cannot pass the plan boundary', async t => {
  const draft = boundarySample();
  const { criterion, hiddenFacts } = draft.privateBrief;
  const { api, wire } = await connect(t, { generateJSON: () => draft });
  for (const leak of [criterion.toUpperCase(), hiddenFacts[0]]) {
    draft.adventure.learning.steps[1].example = leak;
    assert.throws(() => validatePlan(draft));
    assert.equal((await api.create(goal)).mode, 'sample');
    assert.ok(!JSON.stringify(wire).includes(leak));
  }
  const unapproved = boundarySample();
  unapproved.adventure.mode = 'live';
  unapproved.adventure.sources = [source];
  const game = createGame({ planAdventure: () => unapproved });
  assert.equal((await game.create(goal)).mode, 'sample');
});

test('the browser drops extra lesson fields and a café cannot speak a copied market criterion', async t => {
  const draft = boundarySample();
  const copy = structuredClone(draft.adventure);
  copy.learning.steps[0].hiddenFacts = draft.privateBrief.hiddenFacts;
  copy.learning.criterion = draft.privateBrief.criterion;
  assert.throws(() => validateAdventure(copy));
  const client = createApi({ fetch: async () => Response.json(copy) });
  assert.deepEqual(await client.create(goal), draft.adventure);

  const { api, spoken, wire } = await connect(t, { generateJSON({ input }) {
    if (input.goal) return draft;
    if (input.greeting) return { reply: 'Can you close tonight? ' + draft.privateBrief.criterion };
    return { reply: 'Are you free?', winReply: 'Thanks.', discovery: false, evidence: 'No.', effect: 'Mali finds cover.' };
  } });
  const { id } = await api.create(goal);
  await api.turn(id, 'decline', 'No.');
  const { reply } = await api.cafe(id, 'start', '');
  assert.match(reply.text, /^\[Sample\]/);
  await (await api.speech(id, reply.lineId)).text();
  assert.deepEqual(spoken, [{ text: reply.text, speaker: 'barista' }]);
  assert.ok(!JSON.stringify([wire, spoken]).includes(draft.privateBrief.criterion));
});

test('legacy shapes still work and invalid feedback cannot confirm a save', async t => {
  const { api } = await connect(t, { generateJSON: () => explanationSample() });
  const adventure = await api.create('Explain melting ice');
  assert.equal(adventure.mode, 'live');
  assert.equal(adventure.mechanic, 'explain');
  assert.ok(!Object.hasOwn(adventure, 'learning'));
  const { steps, history } = boundaryConversation();
  for (const { turn, text } of steps) {
    const onSaved = t.mock.fn();
    const client = createApi({ fetch: async () => Response.json(turn), onSaved });
    assert.deepEqual(await client.turn(adventure.id, 'legacy', text), turn);
    onSaved.mock.resetCalls();
    for (const feedback of [' ', null, { criterion: 'private' }, 'Visit https://invented.example']) {
      turn.feedback = feedback;
      assert.throws(() => validateTurn(turn, history));
      await assert.rejects(client.turn(adventure.id, 'bad', text));
    }
    assert.equal(onSaved.mock.callCount(), 0);
  }
});
