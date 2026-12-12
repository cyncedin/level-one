import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { devNull } from 'node:os';
import test from 'node:test';
import {
  boundaryConversation, boundarySample, discountConversation, discountSample,
  explanationConversation, explanationSample,
} from '../fixtures/adventures.mjs';
import { createApi } from '../public/api.js';
import { demoServer } from '../server.mjs';

const goal = 'I want to get better at saying no';
const http = globalThis.fetch;
const clip = new Blob(['synthetic clip'], { type: 'audio/webm' });

test.beforeEach(t => {
  const original = process.env;
  process.env = {
    ...original, XAI_API_KEY: '', XAI_MODEL: '', EXA_API_KEY: '', CONVEX_URL: '',
    WHISPER_MODEL_PATH: '', WHISPER_SERVER_PORT: '', ELEVENLABS_API_KEY: '', ELEVENLABS_VOICE_ID: '',
  };
  t.after(() => { process.env = original; });
});

async function connect(t, clients) {
  const server = demoServer(clients).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  // Inspect the wire before the browser API strips unexpected fields.
  const responses = [];
  async function request(path, options = {}) {
    const response = await http(origin + path, {
      ...options, headers: { Origin: origin, ...options.headers },
    });
    if (response.headers.get('content-type')?.startsWith('application/json')) {
      responses.push({ status: response.status, body: await response.clone().json() });
    }
    return response;
  }
  return { api: createApi({ fetch: request }), request, responses };
}

async function rejected(client, pending, status, error) {
  await assert.rejects(pending, /Request failed/);
  assert.deepEqual(client.responses.at(-1), { status, body: { error } });
}

test('a clean start can finish the labelled sample without any providers', async t => {
  const client = await connect(t);
  const { api } = client;
  const { steps: [first, last] } = boundaryConversation();
  const { id, opening, mode, sources } = await api.create(goal);
  assert.equal(mode, 'sample');
  assert.deepEqual(sources, []);
  await rejected(client, api.speech(id, opening.lineId), 503, 'unavailable');
  await rejected(client, api.transcribe(clip), 503, 'unavailable');
  assert.equal((await api.turn(id, 'maybe', first.text)).status, 'playing');
  assert.deepEqual(await api.hint(id), first.hint);
  await rejected(client, api.progress(id), 404, 'not_found');
  const turn = await api.turn(id, 'retry', last.text);
  assert.equal(turn.status, 'completed');
  assert.equal(turn.result.saved, false);
  assert.equal(turn.result.quote, last.text);
  assert.deepEqual(turn.result.next, last.turn.result.next);
  assert.deepEqual((await api.progress(id)).cards[1], turn.result.next);
  await rejected(client, api.practice(), 503, 'missing_key');
});

for (const mode of ['live', 'sample']) {
  test(mode + ' lets Mali accept a clear English or German no even if Grok misses the quote', async t => {
    const { api } = await connect(t, { generateJSON: mode === 'sample' ? null : ({ input }) =>
      input.goal ? boundarySample() : {
        reply: 'Sorry, I can’t cover your shift.', winReply: 'I can’t help.', evidence: '',
        discovery: false, effect: 'The player needs cover.',
      } });
    for (const [text, thanks] of [
      ['Nein, leider nicht.', /meine Schwester/],
      ['No, unfortunately not.', /my sister/],
      ['I can’t cover your shift tonight.', /my sister/],
      ['Tut mir leid, ich kann deine Schicht heute Abend leider nicht übernehmen.', /meine Schwester/],
    ]) {
      const { id, mode: actual } = await api.create(goal);
      assert.equal(actual, mode);
      const turn = await api.turn(id, 'decline', text);
      assert.equal(turn.status, 'completed', text);
      assert.equal(turn.result.quote, text);
      assert.match(turn.reply.text, thanks);
      assert.doesNotMatch(turn.reply.text, /your shift|deine Schicht/i);
      assert.match(turn.result.effect, /Mali calls her sister/);
    }
  });

  test(mode + ' keeps the stall with Mali through questions, retries and a German refusal', async t => {
    const requests = [];
    const generateJSON = ({ input }) => {
      if (input.goal) return boundarySample();
      requests.push(input);
      return {
        reply: requests.length % 2 ? 'Ich kann deine Shift nicht covern.' : 'Sorry, I can’t take your shift.',
        winReply: 'Okay.', evidence: input.history.at(-1).text, discovery: false, effect: 'Done.',
      };
    };
    const { api } = await connect(t, { generateJSON: mode === 'sample' ? null : generateJSON });
    const { id, opening, mode: actual } = await api.create('Ich möchte lernen, Nein zu sagen.');
    assert.equal(actual, mode);
    const history = [{ speaker: 'mali', text: opening.text }];
    for (const text of ['Kein Problem.', 'Was meinst du, du kannst meine Shift nicht covern?',
      'Kannst du meine Schicht übernehmen?', 'Do you mean I can’t cover your shift?', 'Maybe', 'Maybe']) {
      const turn = await api.turn(id, randomUUID(), text);
      assert.equal(turn.status, 'playing', text);
      history.push({ speaker: 'player', text });
      if (mode === 'live') assert.deepEqual(requests.at(-1).history, history);
      const line = turn.reply.text;
      if (text === 'Kein Problem.') {
        assert.match(line, /einplanen/);
        assert.match(turn.feedback, /offer to help/);
      }
      assert.doesNotMatch(line, /deine Shift|your shift|I can’t take|ich kann deine/i);
      assert.ok(!history.some(entry => entry.text === line), line);
      history.push({ speaker: 'mali', text: line });
    }
    const text = 'Bitte frag sie nach Hilfe, weil ich es leider nicht schaffen kann.';
    const win = await api.turn(id, 'decline', text);
    assert.equal(win.status, 'completed');
    assert.equal(win.result.quote, text);
    assert.match(win.reply.text, /meine Schwester/);
    assert.deepEqual(win.result.next, boundarySample().privateBrief.guided);
  });
}

test('Mali uses the published exchange when a model repeats a follow-up outside roleplay', async t => {
  const histories = [];
  const { api } = await connect(t, { generateJSON: ({ input }) => {
    if (input.goal) return explanationSample();
    histories.push(input.history);
    return { reply: 'Where does the heat come from?', winReply: 'Now I understand.',
      evidence: '', discovery: false, effect: 'Mali understands.' };
  } });
  const { id, opening } = await api.create('Explain melting ice');
  const history = [{ speaker: 'mali', text: opening.text }];
  for (const text of ['It melts.', 'The tea warms it.', 'Do you mean the ice?']) {
    const { reply, status } = await api.turn(id, randomUUID(), text);
    assert.equal(status, 'playing');
    history.push({ speaker: 'player', text });
    assert.deepEqual(histories.at(-1), history);
    assert.ok(!history.some(entry => entry.text === reply.text), reply.text);
    history.push({ speaker: 'mali', text: reply.text });
  }
});

test('the English UI, Classic and the verified cup share an origin with explicit practice only', async t => {
  const url = 'https://example.org/case';
  const search = t.mock.fn(() => ({ output: {
    content: { conflict: 'Preis', agreement: 'Abholung' },
    grounding: [{ citations: [{ title: 'Fall', url }] }],
  } }));
  const { request, api } = await connect(t, { exa: { search } });
  const html = await (await request('/')).text();
  assert.match(html, /<html lang="en">/);
  assert.match(html, /id="classic" lang="de"/);
  assert.match(html, /Zum Markt/);
  assert.match(html, /Praxisfall mit Exa/);
  assert.match(await (await request('/public/adventure.js')).text(), /Sample adventure/);
  for (const file of ['/public/main.js', '/public/api.js', '/public/voice.js', '/vendor/model-viewer.js']) {
    const response = await request(file);
    assert.equal(response.status, 200);
    await response.body.cancel();
  }
  const cup = await request('/assets/cafe/cup.glb');
  assert.equal(cup.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(createHash('sha256').update(new Uint8Array(await cup.arrayBuffer())).digest('hex'),
    'ba2ae1c1e836ade7ac704f70b494cc952c671b8e6acca4b73d812f10cfdb5ecb');
  for (const path of ['/.env.local', '/lib/services.mjs', '/lib/grok.mjs', '/convex/progress.js',
    '/fixtures/adventures.mjs', '/test/integration.test.mjs', '/api/negotiation-case']) {
    assert.equal((await request(path)).status, 404, path);
  }
  assert.equal((await api.create(goal)).mode, 'sample');
  assert.equal(search.mock.callCount(), 0);
  const lesson = await api.practice();
  assert.deepEqual(lesson, { conflict: 'Preis', agreement: 'Abholung', sources: [{ title: 'Fall', url }] });
  assert.deepEqual(await api.practice(), lesson);
  assert.equal(search.mock.callCount(), 1);
});

for (const [sample, conversation, objective, topic, note] of [
  [boundarySample, boundaryConversation, goal, 'assertive communication', 'Assertiveness makes limits clear.'],
  [explanationSample, explanationConversation, 'Explain melting ice', 'melting ice',
    'Ice melts when it absorbs heat from its surroundings.'],
  [discountSample, discountConversation, 'Calculate a 25% discount', 'percentage discounts',
    'Discounts can be expressed as percentages.'],
]) {
  test(sample().adventure.mechanic + ' uses research, assessment, one save and a fresh server restore', async t => {
    const plan = sample();
    const { steps } = conversation();
    const { text, turn } = steps.at(-1);
    const source = { title: 'Study notes', url: 'https://example.org/lesson' };
    const search = t.mock.fn(() => ({ results: [
      { ...source, highlights: [note] }, { ...source, url: 'http://example.org/', highlights: [note] },
    ] }));
    const generateJSON = t.mock.fn(({ input }) => {
      if (input.goal) return plan;
      if (!input.mechanic) return steps[0].hint;
      return {
        reply: 'Could you say a little more?', winReply: turn.reply.text,
        evidence: input.history.at(-1).text, discovery: false, effect: turn.result.effect,
      };
    });
    let row;
    const convex = {
      mutation: t.mock.fn((_ref, progress) => { row = structuredClone(progress); return true; }),
      query: t.mock.fn((_ref, { id }) => row.id === id ? row : null),
    };
    const client = await connect(t, { exa: { search }, generateJSON, convex });
    const { api } = client;
    const adventure = await api.create(objective);
    const { id, cards, title, opening } = adventure;
    assert.equal(adventure.mode, 'live');
    assert.equal(adventure.mechanic, plan.adventure.mechanic);
    assert.deepEqual(adventure.sources, [source]);
    assert.deepEqual(search.mock.calls.map(call => call.arguments[0]), [topic]);
    assert.deepEqual(generateJSON.mock.calls[0].arguments[0].input, { goal: objective, notes: [note] });
    if (steps[0].hint) {
      assert.equal((await api.turn(id, 'first', steps[0].text)).status, 'playing');
      assert.deepEqual(await api.hint(id), steps[0].hint);
    }
    const finish = () => api.turn(id, 'same-request', text);
    const [win, duplicate] = await Promise.all([finish(), finish()]);
    assert.equal(win.status, 'completed');
    assert.equal(win.result.quote, text);
    assert.deepEqual(win.result.next, turn.result.next);
    assert.equal(win.result.saved, true);
    assert.deepEqual(duplicate, win);
    assert.deepEqual(await finish(), win);
    await rejected(client, api.turn(id, 'same-request', 'Changed'), 409, 'conflict');
    await rejected(client, api.turn(id, 'new-request', text), 409, 'conflict');
    assert.equal(convex.mutation.mock.callCount(), 1);
    assert.deepEqual(row, { id, title, cards: [cards[0], win.result.next, cards[2]], completed: ['market'] });
    const fresh = await connect(t, { convex });
    assert.deepEqual(await fresh.api.progress(id), row);
    assert.equal(convex.query.mock.callCount(), 1);
    await rejected(fresh, fresh.api.speech(id, opening.lineId), 404, 'not_found');
    const wire = JSON.stringify([...client.responses, ...fresh.responses]);
    assert.doesNotMatch(wire, /privateBrief|criterion|hiddenFacts|winReply|history/);
    assert.ok(!wire.includes(plan.privateBrief.criterion) && !wire.includes(note));
  });
}

for (const [sample, conversation, goal, attempt] of [
  [explanationSample, explanationConversation, 'Explain melting ice', 'It disappears.'],
  [discountSample, discountConversation, 'Calculate a 25% discount', '600 baht.'],
]) {
  test(sample().adventure.mechanic + ' keeps a valid follow-up when a success line is blank or too long', async t => {
    const { text, turn } = conversation().steps[0];
    const proposal = { winReply: turn.reply.text, effect: turn.result.effect, evidence: '', discovery: false };
    let draft;
    const generateJSON = t.mock.fn(({ input }) => input.goal ? sample() : draft);
    const client = await connect(t, { generateJSON });
    const { api } = client;
    const { id, mode } = await api.create(goal);
    assert.equal(mode, 'live');
    for (const [answer, reply, fields] of [
      [attempt, 'Could you walk me through that?', { winReply: '' }],
      [attempt, 'How did you get there?', { winReply: 'I see. Thanks. That makes sense.' }],
      [attempt, 'What comes first?', { effect: '   ' }],
      ['I am not sure.', 'Which part is unclear?', { evidence: 'I am not sure.' }],
    ]) {
      draft = { ...proposal, reply, ...fields };
      const retry = await api.turn(id, randomUUID(), answer);
      assert.equal(retry.status, 'playing');
      assert.equal(retry.reply.text, reply);
      assert.equal(retry.result, undefined);
    }
    await rejected(client, api.progress(id), 404, 'not_found');
    assert.doesNotMatch(JSON.stringify(client.responses), /winReply|That makes sense|privateBrief/);
    draft = { ...proposal, reply: 'Could you explain that step?', evidence: text };
    const win = await api.turn(id, 'finish', text);
    assert.equal(win.status, 'completed');
    assert.equal(win.reply.text, turn.reply.text);
    assert.equal(win.result.quote, text);
    assert.deepEqual(win.result.next, sample().privateBrief.guided);
    assert.equal(generateJSON.mock.callCount(), 6);
  });
}

test('a blank winReply preserves a verified discount win and never turns a price guess into one', async t => {
  const { text, turn } = discountConversation().steps[0];
  const reply = 'How did you work that out?';
  const client = await connect(t, { generateJSON: ({ input }) => input.goal ? discountSample() : {
    reply, winReply: '', effect: turn.result.effect, evidence: input.history.at(-1).text, discovery: false,
  } });
  const { api } = client;
  const { id } = await api.create('Calculate a 25% discount');
  const guess = await api.turn(id, 'guess', '600 baht.');
  assert.equal(guess.status, 'playing');
  assert.equal(guess.reply.text, reply);
  await rejected(client, api.progress(id), 404, 'not_found');
  const win = await api.turn(id, 'answer', text);
  assert.equal(win.status, 'completed');
  assert.equal(win.result.quote, text);
  assert.equal(win.result.effect, turn.result.effect);
  assert.match(win.reply.text, /know what to charge/);
  assert.doesNotMatch(win.reply.text, /\d|hundred|criterion|winReply/);
  assert.deepEqual((await api.progress(id)).completed, ['market']);
});

test('configured Grok and audio adapters process a WebM turn and speak only its approved reply', async t => {
  const key = randomUUID();
  process.env.STT_PROVIDER = 'whisper'; // Exercise the CLI adapter while ElevenLabs playback is enabled.
  Object.assign(process.env, { XAI_API_KEY: key, ELEVENLABS_API_KEY: key, WHISPER_MODEL_PATH: import.meta.filename });
  const log = t.mock.method(console, 'info', () => {});
  const { steps: [{ text }] } = boundaryConversation({ retry: false });
  const grok = t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    const value = input.goal ? boundarySample() : {
      reply: 'Is that final?', winReply: 'Thank you.', evidence: text, discovery: false, effect: 'Mali finds help.',
    };
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] });
  });
  const exec = t.mock.fn((command, args, options, done) => {
    const stdin = new EventEmitter();
    const wav = Buffer.alloc(46);
    wav.write('data', 36);
    stdin.end = () => done(null, command === 'ffmpeg' ? wav : Buffer.from(text));
    return { stdin };
  });
  const speechRequest = t.mock.fn(() => new Response('synthetic MP3', { headers: {
    'Content-Type': 'audio/mpeg', 'X-Private': key,
  } }));
  const client = await connect(t, { exec, speechRequest });
  const { api } = client;
  const { id, mode } = await api.create(goal);
  assert.equal(mode, 'live');
  const transcript = await api.transcribe(clip);
  assert.deepEqual(exec.mock.calls.map(call => call.arguments[0]), ['ffmpeg', 'whisper-cli']);
  assert.deepEqual(exec.mock.calls[1].arguments[1].slice(-2), ['-of', devNull]);
  const win = await api.turn(id, 'spoken', transcript.text);
  assert.equal(win.result.quote, text);
  assert.equal(grok.mock.callCount(), 2);
  await rejected(client, api.speech(id, 'invented'), 404, 'not_found');
  const audio = await api.speech(id, win.reply.lineId);
  assert.equal(audio.headers.has('X-Private'), false);
  assert.equal(await audio.text(), 'synthetic MP3');
  assert.equal(speechRequest.mock.callCount(), 1);
  const [url, init] = speechRequest.mock.calls[0].arguments;
  assert.match(url, /\/EXAVITQu4vr4xnSDxMaL\/stream\?/);
  assert.equal(JSON.parse(init.body).text, win.reply.text);
  assert.ok(!JSON.stringify(client.responses).includes(key));
  const timings = log.mock.calls.map(call => call.arguments);
  assert.deepEqual(timings.map(([name]) => name), ['adventure_ms', 'transcript_ms', 'turn_ms', 'first_audio_byte_ms']);
  assert.ok(timings.every(args => args.length === 2 && Number.isFinite(args[1]) && args[1] >= 0));
});

test('a model cannot republish a private criterion as an opening, café objective or reply', async t => {
  const draft = explanationSample();
  const { criterion } = draft.privateBrief;
  const client = await connect(t, { generateJSON: ({ input }) => input.goal ? draft : {
    reply: 'Tell me more.', winReply: input.criterion, evidence: input.history.at(-1).text,
    effect: 'Mali understands.', discovery: false,
  } });
  const { api } = client;
  draft.adventure.opening.text = criterion;
  assert.equal((await api.create('Explain ice')).mode, 'sample');
  draft.adventure.opening.text = 'Why does ice melt?';
  draft.privateBrief.guided.objective = criterion.toUpperCase();
  assert.equal((await api.create('Explain ice')).mode, 'sample');
  draft.privateBrief.guided.objective = 'What warms up?';
  const { id, mode } = await api.create('Explain ice');
  assert.equal(mode, 'live');
  await rejected(client, api.turn(id, 'answer', 'Heat moves to the ice.'), 503, 'unavailable');
  await rejected(client, api.progress(id), 404, 'not_found');
  assert.ok(!JSON.stringify(client.responses).includes(criterion));
});

test('provider errors stay private and failed planning still gives a playable sample', async t => {
  const fail = () => { throw new Error('private upstream details'); };
  const client = await connect(t, {
    exa: { search: fail }, generateJSON: fail, convex: { mutation: fail, query: fail },
  });
  const { api } = client;
  const { id, mode } = await api.create(goal);
  assert.equal(mode, 'sample');
  const { result } = await api.turn(id, 'retry', 'No, thanks.');
  assert.equal(result.saved, false);
  assert.deepEqual((await api.progress(id)).cards[1], result.next);
  await rejected(client, api.practice(), 502, 'search_failed');
  assert.doesNotMatch(JSON.stringify(client.responses), /private upstream details/);
});
