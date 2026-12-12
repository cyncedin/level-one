import assert from 'node:assert/strict';
import test from 'node:test';
import { boundarySample } from '../fixtures/adventures.mjs';
import { createServices } from '../lib/services.mjs';

const reasoning = 'grok-4.5';
const goal = 'I want to get better at saying no';
const refusal = 'I cannot take the shift tonight.';

for (const [name, env, planner, dialogue] of [
  ['defaults', {}, 'grok-4.7', reasoning],
  ['planner only', { XAI_PLANNER_MODEL: ' plan ' }, 'plan', reasoning],
  ['same model, distinct effort', { XAI_MODEL: reasoning }, reasoning, reasoning],
  ['explicit instant', { XAI_DIALOGUE_MODEL: 'grok-4.20-0309-non-reasoning' },
    'grok-4.7', 'grok-4.20-0309-non-reasoning'],
  ['dialogue only', { XAI_DIALOGUE_MODEL: ' chat ' }, 'grok-4.7', 'chat'],
  ['legacy override', { XAI_MODEL: ' both ', XAI_DIALOGUE_MODEL: ' ' }, 'both', 'both'],
  ['specific overrides', { XAI_MODEL: 'both', XAI_PLANNER_MODEL: 'plan', XAI_DIALOGUE_MODEL: 'chat' }, 'plan', 'chat'],
]) {
  test(name + ' routes planning separately from Mali, coach and barista', async t => {
    const original = process.env;
    process.env = { ...original, XAI_API_KEY: 'test-only', XAI_MODEL: '', XAI_PLANNER_MODEL: '',
      XAI_DIALOGUE_MODEL: '', ...env };
    t.after(() => { process.env = original; });
    const requests = [];
    const replies = [
      boundarySample(),
      { question: 'What decision does Mali need to make?' },
      { reply: 'Should I find cover?', winReply: 'Thank you.', effect: 'Mali finds cover.',
        discovery: false, evidence: refusal },
      { reply: 'Can you help me close the café tonight?' },
      { reply: 'Thanks, I’ll ask someone else.' },
    ];
    t.mock.method(globalThis, 'fetch', async (_, { body }) => {
      requests.push(JSON.parse(body));
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] });
    });
    const { game } = createServices({ exa: null, convex: null });
    const { id, mode } = await game.create(goal);
    assert.equal(mode, 'live');
    await game.hint(id);
    assert.equal((await game.turn(id, 'first', refusal)).status, 'completed');
    await game.cafe(id, 'hello', '');
    await game.cafe(id, 'answer', 'I cannot stay.');
    assert.deepEqual(requests.map(r => r.model), [planner, dialogue, dialogue, dialogue, dialogue]);
    assert.ok(!Object.hasOwn(requests[0], 'reasoning_effort'));
    for (const request of requests.slice(1)) {
      assert.equal(request.reasoning_effort, dialogue === reasoning ? 'minimal' : undefined);
    }
  });
}
