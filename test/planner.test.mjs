import test from 'node:test';
import assert from 'node:assert/strict';
import { generateJSON } from '../lib/grok.mjs';
import { planAdventure } from '../lib/planner.mjs';

const examples = [
  {
    goal: 'I want to refuse a shift for Alex.',
    topic: 'assertive communication', mechanic: 'roleplay', kind: 'boundary',
    title: 'Protect your evening', opening: 'Can you watch my stall tonight?',
    criterion: 'Clearly decline the shift.', hiddenFacts: ['Mali can call her sister.'],
    objectives: ['Decline a shift.', 'Set a limit on overtime.', 'Turn down an invitation.'],
    guided: 'Use a sentence starter to decline.', stretch: 'Hold your boundary under pressure.',
  },
  {
    goal: 'Teach a beginner the concept of evaporation.',
    topic: 'evaporation', mechanic: 'explain', kind: 'general',
    title: 'Where water goes', opening: 'Why did the puddle disappear?',
    criterion: 'Describe liquid becoming vapor with an everyday example.', hiddenFacts: [],
    objectives: ['Explain a drying puddle.', 'Explain steam over tea.', 'Describe a drying robe.'],
    guided: 'Compare tea to a puddle.', stretch: 'Correct a misconception about boiling.',
  },
  {
    goal: 'Explain a 25% discount on 800 baht.',
    topic: 'percentage discounts', mechanic: 'solve', kind: 'percentage',
    title: 'Market math', opening: 'How much is this 800 baht scarf after 25% off?',
    criterion: 'Show how a quarter saves 200 and leaves 600 due.', hiddenFacts: ['600 baht due'],
    objectives: ['Calculate the sale price.', 'Apply a coffee coupon.', 'Check a group discount.'],
    guided: 'Divide the bill by four first.', stretch: 'Compare two different coupons.',
  },
];

function draft(example = examples[0]) {
  const { title, mechanic, opening, criterion, hiddenFacts, kind, guided, stretch, objectives } = example;
  return {
    adventure: {
      title, mechanic, opening: { text: opening },
      cards: ['market', 'cafe', 'temple'].map((place, i) => ({ place, title, objective: objectives[i] })),
    },
    privateBrief: {
      scenario: opening, criterion, hiddenFacts, kind,
      guided: { place: 'cafe', title: 'With help', objective: guided },
      stretch: { place: 'cafe', title: 'Extra challenge', objective: stretch },
    },
  };
}

for (const example of examples) {
  test(example.goal, async () => {
    const { goal, topic } = example;
    const signal = new AbortController().signal;
    const notes = [topic === 'evaporation' ? 'Evaporation changes liquid water to vapour.' : 'Use a familiar example.'];
    const source = { title: 'Guide', url: 'https://example.org/guide' };
    const research = async request => {
      assert.deepEqual(request, { topic, signal });
      return { notes, sources: [
        { ...source, private: true }, source, { ...source, url: 'javascript:alert(1)' },
        { ...source, url: 'https://user:pass@example.org/' }, { ...source, url: 'http://example.org/' },
      ] };
    };
    const generateJSON = async request => {
      assert.deepEqual(request.input, { goal, notes });
      assert.equal(request.signal, signal);
      assert.ok(request.schema.properties.privateBrief && request.instructions.includes('Mali'));
      const result = draft(example);
      Object.assign(result.adventure, { id: 'fake', sources: [{ url: 'https://fake.example/' }], hiddenFacts: [] });
      result.adventure.opening.lineId = 'fake';
      result.adventure.cards[1].opening = 'Play now';
      return result;
    };
    const { adventure, privateBrief } = await planAdventure({ goal, signal, research, generateJSON });
    const { id, opening: { lineId } } = adventure;
    assert.deepEqual(privateBrief, draft(example).privateBrief);
    assert.deepEqual(adventure, {
      ...draft(example).adventure, id, mode: 'live', sources: [source], opening: { lineId, text: example.opening },
    });
    const again = await planAdventure({ goal, signal, research, generateJSON });
    assert.equal(new Set([id, lineId, again.adventure.id, again.adventure.opening.lineId, 'fake']).size, 5);
  });
}

test('the refusal exercise carries a supported principle into café practice without adding pass conditions', async () => {
  const notes = ['Assertive communication courses open Monday.',
    'Assertive communication expresses needs directly while showing respect for others.'];
  const sources = ['Classes', 'Guidance'].map(title => ({ title, url: 'https://example.org/' + title }));
  for (const available of [true, false]) {
    const { adventure } = await planAdventure({
      goal: 'I want to get better at saying no',
      research: available ? () => ({ notes, sources }) : undefined,
      generateJSON({ input, instructions }) {
        assert.deepEqual(input.notes, available ? notes : []);
        assert.ok(!instructions.includes(notes[1]));
        assert.match(instructions, /clear, direct and respectful refusal/);
        assert.match(instructions, /without hedging or over-apologizing/);
        assert.match(instructions, /A simple no is enough/);
        assert.match(instructions, /Market: .*drive you.*taxi/);
        assert.match(instructions, /At the café .*same direct, respectful refusal/);
        const plan = draft();
        plan.adventure.learning = { steps: plan.adventure.cards.map(({ place }) => ({
          place, skill: 'Decline clearly', principle: 'Say no directly and show respect for the other person.',
          example: 'I cannot drive you tomorrow, so please book a taxi.', sourceIndexes: [0, 1],
        })) };
        return plan;
      },
    });
    assert.equal(adventure.learning.research, available ? 'grounded' : 'unverified');
    assert.deepEqual(adventure.learning.steps[0].sourceIndexes, available ? [1] : []);
    assert.deepEqual(adventure.sources, available ? sources : []);
  }
});

test('respect supports a respectful refusal only when cited, and assertiveness alone cannot verify it', async () => {
  const notes = ['Assertiveness is based on mutual respect.', 'Assertiveness workshops begin Monday.'];
  const sources = ['Guide', 'Events'].map(title => ({ title, url: 'https://example.org/' + title }));
  for (const indexes of [[0, 1], [1], []]) {
    const plan = draft();
    plan.adventure.learning = { steps: plan.adventure.cards.map(({ place }) => ({
      place, skill: 'Decline clearly', principle: 'Assertiveness means giving a direct, respectful refusal.',
      example: 'I cannot drive you tomorrow, so please book a taxi.', sourceIndexes: indexes,
    })) };
    const { adventure } = await planAdventure({ goal: examples[0].goal,
      research: () => ({ notes, sources }), generateJSON: () => plan });
    assert.deepEqual(adventure.learning.steps[0].sourceIndexes, indexes.includes(0) ? [0] : []);
    assert.equal(adventure.learning.research, indexes.includes(0) ? 'grounded' : 'unverified');
  }
});

test('display copy drops standalone citations while the lesson keeps its indexed evidence', async () => {
  const plan = draft();
  const source = { title: 'Guide', url: 'https://example.org/guide' };
  const principle = 'Assertive communication makes decisions clear.';
  const research = () => ({ notes: [principle], sources: [source] });
  plan.adventure.opening.text += ' (0)';
  plan.adventure.cards[0].objective += ' [0]';
  plan.privateBrief.guided.objective += ' (0)';
  plan.adventure.learning = { steps: plan.adventure.cards.map(({ place }) => ({
    place, skill: '(0) Clear answers', principle: 'Assertive communication makes decisions clear (0).',
    example: 'A direct answer lets a friend arrange a ride. (0)', sourceIndexes: [0],
  })) };
  const { adventure, privateBrief } = await planAdventure({ goal: examples[0].goal, research, generateJSON: () => plan });
  assert.equal(adventure.opening.text, examples[0].opening);
  assert.equal(adventure.cards[0].objective, examples[0].objectives[0]);
  assert.equal(privateBrief.guided.objective, examples[0].guided);
  assert.deepEqual(adventure.sources, [source]);
  assert.equal(adventure.learning.research, 'grounded');
  for (const step of adventure.learning.steps) {
    assert.equal(step.skill, 'Clear answers');
    assert.equal(step.principle, principle);
    assert.equal(step.example, 'A direct answer lets a friend arrange a ride.');
    assert.deepEqual(step.sourceIndexes, [0]);
  }
});

test('numbers in calculations, indexes and coordinates survive citation cleanup', async () => {
  const plan = draft(examples[1]);
  const values = ['f(0) = (0) + 1.', 'Start at (0, 1) and add 10%.', 'Read data[0] at time (10).'];
  plan.adventure.learning = { steps: plan.adventure.cards.map(({ place }, i) => ({
    place, skill: 'Read values', principle: 'Use a consistent scale.', example: values[i], sourceIndexes: [],
  })) };
  const { adventure } = await planAdventure({ goal: examples[1].goal, generateJSON: () => plan });
  assert.deepEqual(adventure.learning.steps.map(step => step.example), values);
  plan.adventure.learning.steps[0].principle = '(0)';
  await assert.rejects(planAdventure({ goal: examples[1].goal, generateJSON: () => plan }), /Adventure unavailable/);
});

test('ambiguous private goals skip research, and unavailable research is optional', async () => {
  const research = test.mock.fn(async () => { throw new Error('private'); });
  for (const goal of ['Help me with Alex at 7 tomorrow.', examples[0].goal]) {
    const plan = await planAdventure({ goal, research, generateJSON: ({ input }) => {
      assert.deepEqual(input, { goal, notes: [] });
      const result = draft();
      if (goal !== examples[0].goal) result.privateBrief.kind = 'general';
      return result;
    } });
    assert.deepEqual(plan.adventure.sources, []);
    assert.equal(plan.privateBrief.kind, goal === examples[0].goal ? 'boundary' : 'general');
  }
  assert.equal(research.mock.callCount(), 1);
  assert.equal(research.mock.calls[0].arguments[0].topic, 'assertive communication');
});

test('malformed plans and provider failures are left to the session fallback', async () => {
  const goal = examples[0].goal;
  for (const change of [
    a => a.cards.reverse(), a => a.cards.pop(), a => a.mechanic = 'invalid',
    a => a.opening.text = ' ', a => a.title = 'https://fake.example/',
    (_, b) => b.criterion = '', (_, b) => b.hiddenFacts = [42], (_, b) => b.guided.place = 'market',
    (_, b) => b.stretch = b.guided, (_, b) => b.kind = 'invalid',
    () => { throw new Error('sensitive provider details'); },
  ]) {
    await assert.rejects(planAdventure({ goal, generateJSON() {
      const result = draft();
      change(result.adventure, result.privateBrief);
      return result;
    } }), { message: 'Adventure unavailable' });
  }
});

test('cancellation during research prevents generation', async () => {
  const controller = new AbortController();
  const generateJSON = test.mock.fn();
  await assert.rejects(planAdventure({
    goal: examples[0].goal, signal: controller.signal, generateJSON,
    research: () => controller.abort(),
  }), { message: 'Adventure unavailable' });
  assert.equal(generateJSON.mock.callCount(), 0);
});

test('xAI uses strict structured output, configurable model and a bounded request', async t => {
  const { XAI_API_KEY, XAI_MODEL } = process.env;
  t.after(() => {
    for (const [key, value] of Object.entries({ XAI_API_KEY, XAI_MODEL })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  delete process.env.XAI_API_KEY;
  delete process.env.XAI_MODEL;
  const request = { instructions: 'Write a hint', input: { objective: 'Decline' }, schema: { type: 'object' } };
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ finish_reason: 'stop', message: { content: '{"question":"What did you agree to?"}' } }],
  }));
  const failure = { message: 'Generation unavailable' };
  await assert.rejects(generateJSON(request), failure);
  assert.equal(mock.mock.callCount(), 0);
  process.env.XAI_API_KEY = 'test-only';
  for (const model of ['grok-4.7', 'custom']) {
    if (model === 'custom') process.env.XAI_MODEL = model;
    assert.deepEqual(await generateJSON(request), { question: 'What did you agree to?' });
    const [endpoint, options] = mock.mock.calls.at(-1).arguments;
    assert.equal(endpoint, 'https://api.x.ai/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    assert.ok(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.equal(body.model, model);
    assert.deepEqual(body.messages, [
      { role: 'system', content: request.instructions }, { role: 'user', content: JSON.stringify(request.input) },
    ]);
    assert.deepEqual(body.response_format.json_schema, { name: 'result', strict: true, schema: request.schema });
  }
  mock.mock.mockImplementationOnce(async () => new Response('private', { status: 429 }));
  await assert.rejects(generateJSON(request), failure);
  mock.mock.mockImplementationOnce(async () => Response.json({
    choices: [{ finish_reason: 'stop', message: { content: 'malformed' } }],
  }));
  await assert.rejects(generateJSON(request), failure);
  mock.mock.mockImplementationOnce(async () => { throw new DOMException('private', 'TimeoutError'); });
  await assert.rejects(generateJSON(request), failure);
});
