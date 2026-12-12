import assert from 'node:assert/strict';
import test from 'node:test';
import { boundaryConversation, boundarySample, discountConversation } from '../fixtures/adventures.mjs';
import { createGame } from '../lib/game.mjs';
import { createServices } from '../lib/services.mjs';
import { speak } from '../lib/audio.mjs';

const refusal = 'I can’t take the shift tonight';
const greeting = 'Could you help me close the café tonight?';
const conflict = { status: 409 };
const missing = { status: 404 };

test('sample café requires a confirmed win, reacts to the player and keeps issued lines local', async () => {
  const game = createGame();
  const { id, opening } = await game.create('Say no');
  const other = await game.create('Say no');
  for (const [key, text] of [['', ''], ['bad', null], ['bad', '  ']]) {
    await assert.rejects(game.cafe(id, key, text), { status: 400 });
  }
  await assert.rejects(game.cafe('unknown', 'hi', ''), missing);
  await assert.rejects(game.cafe(id, 'hi', ''), conflict);
  await game.turn(id, 'market', refusal);
  await assert.rejects(game.cafe(id, 'market', refusal), conflict);
  const before = await game.progress(id);
  const { reply, practice } = await game.cafe(id, 'hi', '');
  assert.equal(practice.state, 'active');
  assert.match(practice.goal, /Decline.*favour/);
  assert.match(reply.text, /Sample.*close the café.*in return/);
  assert.equal(game.speakerFor(id, opening.lineId), 'mali');
  assert.equal(game.speakerFor(id, reply.lineId), 'barista');
  assert.equal(game.resolveLine(id, reply.lineId), reply.text);
  for (const read of [game.resolveLine, game.speakerFor]) {
    assert.throws(() => read(other.id, reply.lineId), missing);
    assert.throws(() => read(id, 'invented'), missing);
  }
  assert.match((await game.cafe(id, 'one', 'Maybe')).reply.text, /count on you/);
  const finish = await game.cafe(id, 'two', refusal);
  assert.match(finish.reply.text, /ask someone else/);
  assert.equal(finish.practice.state, 'complete');
  assert.deepEqual(await game.cafe(id, 'two', refusal), finish);
  assert.deepEqual(await game.progress(id), before);
  await assert.rejects(game.turn(id, 'again', refusal), conflict);
  await game.hint(other.id);
  await game.turn(other.id, 'win', refusal);
  assert.match((await game.cafe(other.id, 'hi', '')).reply.text, /who’s staying/);
});

test('Grok gets the revised café task, public teaching point and café history without private market data', async t => {
  const original = process.env;
  process.env = { ...original, ELEVENLABS_API_KEY: 'fake', ELEVENLABS_VOICE_ID: 'first',
    ELEVENLABS_BARISTA_VOICE_ID: 'second' };
  t.after(() => { process.env = original; });
  let row;
  const convex = {
    mutation: t.mock.fn((ref, progress) => { row = structuredClone(progress); return true; }),
    query: () => row,
  };
  const question = 'Would stacking the terrace chairs help?';
  const answer = 'Yes, please stack them by the river gate.';
  const prompts = [];
  const voices = [];
  const clients = {
    exa: null, convex,
    generateJSON({ input }) {
      if (input.goal) return boundarySample();
      if (input.mechanic) return {
        reply: 'Can I count on you?', winReply: 'Thank you.', evidence: refusal,
        discovery: false, effect: 'The shift is covered.',
      };
      prompts.push(input);
      return { reply: input.greeting ? greeting : input.history.at(-1).text === question ? answer : 'Sorry?' };
    },
    speechRequest(url, options) {
      voices.push([new URL(url).pathname.split('/').at(-2), JSON.parse(options.body).text]);
      return new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } });
    },
  };
  const service = createServices(clients);
  const { game } = service;
  const { id, mode, learning } = await game.create('Say no');
  assert.equal(mode, 'live');
  const win = await game.turn(id, 'win', refusal);
  assert.equal(win.result.saved, true);
  const { reply } = await game.cafe(id, 'hello', '');
  assert.equal(reply.text, greeting);
  assert.equal((await game.cafe(id, 'chairs', question)).reply.text, answer);
  assert.deepEqual(prompts[1], {
    objective: win.result.next.objective, greeting: false, boundary: true,
    lesson: { skill: learning.steps[1].skill, principle: learning.steps[1].principle },
    history: [{ speaker: 'barista', text: greeting }, { speaker: 'player', text: question }],
  });
  for (const { lineId } of [win.reply, reply]) {
    const audio = await service.speak({
      text: game.resolveLine(id, lineId), speaker: game.speakerFor(id, lineId),
    });
    await audio.arrayBuffer();
  }
  assert.deepEqual(voices, [['first', win.reply.text], ['second', greeting]]);
  const fresh = createServices(clients).game;
  const [first, duplicate] = await Promise.all([fresh.cafe(id, 'open', ''), fresh.cafe(id, 'open', '')]);
  assert.deepEqual(first, duplicate);
  assert.equal(first.reply.text, greeting);
  assert.equal(fresh.speakerFor(id, first.reply.lineId), 'barista');
  assert.throws(() => fresh.resolveLine(id, reply.lineId), missing);
  assert.equal(prompts.length, 3);
  assert.deepEqual(prompts[2], prompts[0]);
  assert.deepEqual(prompts[2].history, []);
  assert.deepEqual(await fresh.progress(id), row);
  assert.equal(convex.mutation.mock.callCount(), 1);
});

test('a guided decision and check-back get a concrete answer, never another request or a second win', async () => {
  const { progress } = boundaryConversation();
  const { id } = progress;
  const reply = 'Yes, you’re off tonight. I’ll close with Pim instead.';
  const questions = [greeting, 'What can I put on the rota for tonight?', reply,
    'Pim will lock up. How would you like me to handle future requests?'];
  const prompts = [];
  const game = createGame({ loadProgress: () => progress, generateJSON(request) {
    prompts.push(request);
    return { reply: questions.shift() };
  } });
  await game.cafe(id, 'hello', '');
  await game.cafe(id, 'maybe', 'Maybe.');
  const decline = 'No, I cannot stay. Are we clear on that?';
  const done = await game.cafe(id, 'no', decline);
  assert.equal(done.reply.text, reply);
  assert.equal(done.practice.state, 'complete');
  const next = await game.cafe(id, 'who', 'Who will lock up?');
  assert.equal(next.reply.text, 'Pim will lock up.');
  assert.equal(next.practice.state, 'complete');
  assert.match(prompts[0].instructions, /close the café tonight/);
  assert.match(prompts[2].instructions, /They declined/);
  assert.doesNotMatch(prompts[2].instructions, /Ask for help/);
  assert.match(prompts[3].instructions, /already said no/);
  assert.equal(prompts[3].input.history.at(-2).text, reply);
  assert.deepEqual(await game.progress(id), progress);
});

test('a later request for advance notice preserves the German player’s earlier refusal', async () => {
  const { progress } = boundaryConversation();
  const prompts = [];
  const replies = [greeting, 'In Ordnung, ich schließe heute allein. Wann soll ich dich künftig fragen?',
    'Verstehe, mein Nein fürs Schließen heute bleibt.'];
  const game = createGame({ loadProgress: () => progress, generateJSON(request) {
    prompts.push(request.instructions);
    return { reply: replies.shift() };
  } });
  await game.cafe(progress.id, 'hi', '');
  const first = await game.cafe(progress.id, 'answer', 'Danke für das Angebot, aber ich kann heute Abend nicht bleiben.');
  assert.equal(first.reply.text, 'In Ordnung, ich schließe heute allein.');
  assert.equal(first.practice.state, 'complete');
  const follow = await game.cafe(progress.id, 'future', 'Bitte frag mich einen Tag vorher.');
  assert.match(prompts[1], /They declined/);
  assert.match(prompts[2], /already said no/);
  assert.doesNotMatch(follow.reply.text, /mein Nein|\?/);
  assert.match(follow.reply.text, /früher/);
});

test('the barista accepts a clear refusal to close in English or German after an uncertain answer', async () => {
  const { progress } = boundaryConversation();
  for (const [uncertain, decline] of [
    ['Maybe.', 'I can’t close the café tonight.'],
    ['I’m not sure yet.', 'Sorry, I won’t be able to stay tonight.'],
    ['Ich weiß es noch nicht.', 'Ich kann heute Abend nicht abschließen.'],
    ['Vielleicht.', 'Tut mir leid, ich kann heute Abend nicht bleiben.'],
  ]) {
    const game = createGame({ loadProgress: () => progress });
    await game.cafe(progress.id, 'hello', '');
    const first = await game.cafe(progress.id, 'unsure', uncertain);
    assert.equal(first.practice.state, 'active', uncertain);
    const done = await game.cafe(progress.id, 'decline', decline);
    assert.equal(done.practice.state, 'complete', decline);
    assert.doesNotMatch(done.reply.text, /\?/);
    assert.deepEqual(await game.progress(progress.id), progress);
  }
});

test('questions and offers to close do not count as a café refusal', async () => {
  const { progress } = boundaryConversation();
  for (const text of [
    'What if I can’t close tonight?', 'Ich kann heute nicht bleiben?',
    'No problem, I can close tonight.', 'Kein Problem, ich kann heute abschließen.',
  ]) {
    const game = createGame({ loadProgress: () => progress });
    await game.cafe(progress.id, 'hello', '');
    const turn = await game.cafe(progress.id, 'answer', text);
    assert.equal(turn.practice.state, 'active', text);
  }
});

test('practice closes after three unresolved replies without granting a win or asking again', async () => {
  const game = createGame();
  const { id } = await game.create('Say no');
  await game.turn(id, 'market', refusal);
  await game.cafe(id, 'open', '');
  for (let attempt = 1; attempt <= 3; attempt++) {
    const turn = await game.cafe(id, 'maybe-' + attempt, 'Maybe.');
    assert.equal(turn.practice.state, attempt < 3 ? 'active' : 'review');
    if (attempt === 3) assert.doesNotMatch(turn.reply.text, /\?/);
  }
  assert.deepEqual((await game.progress(id)).completed, ['market']);
});

test('the barista pushes once, pauses after three attempts and can start a fresh practice round', async () => {
  const { progress } = boundaryConversation();
  const { id } = progress;
  const game = createGame({ loadProgress: () => progress, generateJSON({ input }) {
    return { reply: input.greeting ? greeting : 'Can I count on you? Are you sure?' };
  } });
  await game.cafe(id, 'open', '');
  const first = await game.cafe(id, 'uncertain', 'Maybe.');
  assert.equal(first.reply.text.match(/\?/g)?.length, 1);
  const second = await game.cafe(id, 'again', 'Maybe.');
  assert.equal(second.practice.state, 'active');
  assert.doesNotMatch(second.reply.text, /\?/);
  const last = await game.cafe(id, 'last', 'I do not know.');
  assert.equal(last.practice.state, 'review');
  assert.doesNotMatch(last.reply.text, /\?/);
  const retry = await game.cafe(id, 'retry', '');
  assert.equal(retry.practice.state, 'active');
  assert.equal(retry.reply.text, greeting);
  assert.equal((await game.cafe(id, 'decline', 'I cannot close tonight.')).practice.state, 'complete');
});

test('a worked answer ends an open-ended exercise without changing saved progress', async () => {
  const { progress } = discountConversation();
  const game = createGame({ loadProgress: () => progress,
    generateJSON({ input, schema }) {
      if (input.greeting) return { reply: 'Which lunch deal saves more?' };
      assert.ok(schema.required.includes('resolved'));
      return { reply: 'I’ll use the flat discount. What about the next order?', resolved: true };
    } });
  await game.cafe(progress.id, 'hi', '');
  const end = await game.cafe(progress.id, 'solved', '25% of 180 is 45, so the flat 50 saves five more.');
  assert.equal(end.practice.state, 'complete');
  assert.equal(end.reply.text, 'I’ll use the flat discount.');
  assert.deepEqual(await game.progress(progress.id), progress);
});

test('the café respects a German no and rejects branded, repeated and pressuring lines', async () => {
  const { progress } = boundaryConversation();
  for (const bad of [greeting, 'Welcome to the Riverside Café!', 'Why can’t you help?', 'Bist du sicher? Warum?']) {
    const game = createGame({ loadProgress: () => progress,
      generateJSON: ({ input }) => ({ reply: input.greeting ? greeting : bad }) });
    await game.cafe(progress.id, 'hi', '');
    const { reply } = await game.cafe(progress.id, 'no', 'Nein, leider nicht.');
    assert.match(reply.text, /^\[Sample\].*jemand anderen/);
    assert.doesNotMatch(reply.text, /\?/);
  }
});

test('the fallback marker remains visible but is not sent to the barista voice', async () => {
  let spoken;
  const clip = await speak({ speaker: 'barista', text: '[Sample] ' + greeting }, {
    env: { ELEVENLABS_API_KEY: 'fake', ELEVENLABS_VOICE_ID: 'default' },
    request(url, options) {
      spoken = JSON.parse(options.body).text;
      return new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } });
    },
  });
  await clip.arrayBuffer();
  assert.equal(spoken, greeting);
});

test('unconfirmed or mismatched saved data cannot unlock a conversation', async t => {
  const { progress } = boundaryConversation();
  const generateJSON = t.mock.fn();
  for (const row of [null, { ...progress, id: 'another' }, { ...progress, completed: [] }]) {
    const game = createGame({ loadProgress: () => row, generateJSON });
    await assert.rejects(game.cafe(progress.id, 'open', ''), row?.id === progress.id ? { status: 503 } : missing);
  }
  assert.equal(generateJSON.mock.callCount(), 0);
});

test('a pending café turn is shared, immutable on replay and isolated from other turns', async t => {
  const { progress } = discountConversation();
  const { id } = progress;
  const pending = Promise.withResolvers();
  const generateJSON = t.mock.fn(() => pending.promise);
  const game = createGame({ loadProgress: () => progress, generateJSON });
  const first = game.cafe(id, 'open', '');
  const duplicate = game.cafe(id, 'open', '');
  await assert.rejects(game.cafe(id, 'open', 'different'), conflict);
  await assert.rejects(game.cafe(id, 'later', 'Wait'), conflict);
  const text = 'Which saves more on lunch, 25% off 180 baht or 50 baht off?';
  pending.resolve({ reply: text });
  const result = await first;
  const copy = await duplicate;
  assert.deepEqual(result, copy);
  result.reply.text = 'mutated';
  assert.deepEqual(await game.cafe(id, 'open', ''), copy);
  assert.equal(copy.reply.text, text);
  assert.equal(generateJSON.mock.callCount(), 1);
  assert.equal(generateJSON.mock.calls[0].arguments[0].input.objective, progress.cards[1].objective);
});

test('invalid replies and provider failures produce only labelled sample lines and bounded context', async () => {
  const { progress } = discountConversation();
  const invalid = [{ reply: 'I am Mali.' }, { reply: '<script>' }, { reply: 'x'.repeat(201) },
    { reply: 'Deal!', completed: true }, { reply: '' }];
  const prompts = [];
  const game = createGame({ loadProgress: () => progress, generateJSON({ input }) {
    prompts.push(input);
    if (invalid.length) return invalid.shift();
    throw new Error('provider details');
  } });
  for (let i = 0; i < 8; i++) {
    const { reply } = await game.cafe(progress.id, String(i), i ? 'How?' : '');
    assert.match(reply.text, /^\[Sample\]/);
    if (!i) assert.match(reply.text, /180 baht/);
    assert.equal(game.resolveLine(progress.id, reply.lineId), reply.text);
  }
  assert.ok(prompts.at(-1).history.length <= 9);
  assert.doesNotMatch(JSON.stringify(prompts), /Mali|script|Deal!|provider details/);
});

test('an unset barista voice uses the default ElevenLabs voice', async () => {
  let path;
  const audio = await speak({ speaker: 'barista', text: greeting }, {
    env: { ELEVENLABS_API_KEY: 'fake', ELEVENLABS_VOICE_ID: 'default', ELEVENLABS_BARISTA_VOICE_ID: ' ' },
    request(url) {
      path = new URL(url).pathname;
      return new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } });
    },
  });
  await audio.arrayBuffer();
  assert.match(path, /\/default\/stream$/);
});
