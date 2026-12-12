import assert from 'node:assert/strict';
import test from 'node:test';
import { boundarySample } from '../fixtures/adventures.mjs';
import { createServices } from '../lib/services.mjs';

const fast = 'grok-4.20-0309-non-reasoning';
const goal = 'I want to get better at saying no';
const refusal = 'I cannot take the shift tonight.';

for (const [name, env, planner, dialogue] of [
  ['defaults', {}, 'grok-4.7', fast],
  ['planner only', { XAI_PLANNER_MODEL: ' plan ' }, 'plan', fast],
  ['dialogue only', { XAI_DIALOGUE_MODEL: ' chat ' }, 'grok-4.7', 'chat'],
  ['legacy override', { XAI_MODEL: ' both ', XAI_DIALOGUE_MODEL: ' ' }, 'both', 'both'],
  ['specific overrides', { XAI_MODEL: 'both', XAI_PLANNER_MODEL: 'plan', XAI_DIALOGUE_MODEL: 'chat' }, 'plan', 'chat'],
]) {
  test(name + ' routes planning separately from Mali, coach and barista', async t => {
    const original = process.env;
    process.env = { ...original, XAI_API_KEY: 'test-only', XAI_MODEL: '', XAI_PLANNER_MODEL: '',
      XAI_DIALOGUE_MODEL: '', ...env };
    t.after(() => { process.env = original; });
    const models = [];
    const replies = [
      boundarySample(),
      { question: 'What decision does Mali need to make?' },
      { reply: 'Should I find cover?', winReply: 'Thank you.', effect: 'Mali finds cover.',
        discovery: false, evidence: refusal },
      { reply: 'Can you help me close the café tonight?' },
      { reply: 'Thanks, I’ll ask someone else.' },
    ];
    t.mock.method(globalThis, 'fetch', async (_, { body }) => {
      models.push(JSON.parse(body).model);
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(replies.shift()) } }] });
    });
    const { game } = createServices({ exa: null, convex: null });
    const { id, mode } = await game.create(goal);
    assert.equal(mode, 'live');
    await game.hint(id);
    assert.equal((await game.turn(id, 'first', refusal)).status, 'completed');
    await game.cafe(id, 'hello', '');
    await game.cafe(id, 'answer', 'I cannot stay.');
    assert.deepEqual(models, [planner, dialogue, dialogue, dialogue, dialogue]);
  });
}
