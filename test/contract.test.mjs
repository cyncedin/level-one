import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProgress, requests, validateAdventure, validateCafe, validateError, validateHint, validateHistory,
  validatePlan, validateProgress, validateTranscript, validateTurn,
} from '../shared/contract.mjs';
import {
  boundarySample, boundaryConversation, discountConversation, explanationConversation,
} from '../fixtures/adventures.mjs';

test('sample plans have independent IDs, cards and private data', () => {
  const a = boundarySample();
  const b = boundarySample();
  assert.notEqual(a.adventure.id, b.adventure.id);
  assert.notEqual(a.adventure.opening.lineId, b.adventure.opening.lineId);
  a.adventure.cards[0].title = '';
  a.privateBrief.hiddenFacts.push(false);
  assert.throws(() => validatePlan(a));
  assert.deepEqual(validatePlan(b), b);
  b.privateBrief.guided.place = 'market';
  assert.throws(() => validatePlan(b));
});

test('offline conversations replay with separate hints and only market progress', () => {
  for (const example of [boundaryConversation(), boundaryConversation({ retry: false }),
    explanationConversation(), discountConversation()]) {
    const { adventure, steps, history, progress } = example;
    assert.equal(validateAdventure(adventure).mode, 'sample');
    const visible = [{ speaker: 'mali', text: adventure.opening.text }];
    for (const { text, turn, hint } of steps) {
      visible.push({ speaker: 'player', text });
      assert.deepEqual(validateTurn(turn, visible), turn);
      if (hint) assert.deepEqual(validateHint(hint), hint);
      if (turn.status === 'playing') visible.push({ speaker: 'mali', text: turn.reply.text });
    }
    assert.deepEqual(history, visible);
    assert.deepEqual(validateProgress(progress), progress);
    assert.deepEqual(progress.completed, ['market']);
    assert.deepEqual(progress.cards[1], steps.at(-1).turn.result.next);
    assert.notDeepEqual(progress.cards[1], adventure.cards[1]);
  }
  const { guided, stretch } = boundarySample().privateBrief;
  assert.deepEqual(boundaryConversation().progress.cards[1], guided);
  assert.deepEqual(boundaryConversation({ retry: false }).progress.cards[1], stretch);
  assert.match(discountConversation().steps[0].text, /25%.*800.*200.*600/);
});

test('public shapes reject nested private fields, transcripts and extra completions', () => {
  const { adventure, privateBrief } = boundarySample();
  const { hiddenFacts } = privateBrief;
  assert.throws(() => validateAdventure({ ...adventure, privateBrief }));
  adventure.cards[0].hiddenFacts = hiddenFacts;
  assert.throws(() => validateAdventure(adventure));
  const { steps, history, progress } = boundaryConversation();
  steps[1].turn.result.next.hiddenFacts = hiddenFacts;
  assert.throws(() => validateTurn(steps[1].turn, history));
  assert.throws(() => validateProgress({ ...progress, history }));
  assert.throws(() => validateProgress({ ...progress, completed: ['market', 'cafe'] }));
  assert.deepEqual(validateProgress(progress), progress);
});

test('café feedback is optional public text confined to the practice panel', () => {
  const reply = { lineId: 'line', text: 'I’ll ask someone else.' };
  const practice = { goal: 'Decline the closing shift.', state: 'complete' };
  const feedback = 'Your answer lets the barista plan who closes.';
  for (const value of [{ reply }, { reply, practice }, { reply, practice: { ...practice, feedback } }]) {
    assert.deepEqual(validateCafe(value), value);
  }
  for (const invalid of [null, ' ', { text: feedback }, 'Visit https://example.org', 'person@example.org']) {
    assert.throws(() => validateCafe({ reply, practice: { ...practice, feedback: invalid } }));
  }
  assert.throws(() => validateCafe({ reply, practice, feedback }));
  assert.throws(() => validateCafe({ reply, practice: { ...practice, feedback, hiddenFacts: [] } }));
  assert.throws(() => validateCafe({ reply, practice: { ...practice, feedback, state: 'saved' } }));
});

test('cards are complete and ordered, source URLs require credential-free HTTPS', () => {
  const { adventure } = boundarySample();
  const [market, cafe, temple] = adventure.cards;
  for (const cards of [[market, cafe], [cafe, market, temple], [market, cafe, cafe],
    [market, , temple], [market, { ...cafe, objective: ' ' }, temple]]) {
    assert.throws(() => validateAdventure({ ...adventure, cards }));
  }
  const withSource = url => validateAdventure({ ...adventure, sources: [{ title: 'Example', url }] });
  assert.equal(withSource('https://example.org/').sources.length, 1);
  for (const url of ['javascript:alert(1)', 'http://example.org', 'https://user:pass@example.org',
    'https:///host', 'https://bad host', 'https://[']) assert.throws(() => withSource(url));
});

test('completion requires a verbatim quote from the current player line', () => {
  const { adventure, steps, history } = boundaryConversation();
  const [{ turn: playing, hint }, { turn }] = steps;
  assert.throws(() => validateTurn(turn));
  assert.throws(() => validateTurn({ ...playing, status: 'completed' }, history));
  assert.throws(() => validateTurn({ ...playing, result: turn.result }, history));
  assert.throws(() => buildProgress(adventure, playing, history));
  assert.throws(() => validateHistory([{ speaker: 'coach', text: hint.question }]));
  assert.throws(() => validateTurn(turn, [{ speaker: 'mali', text: turn.result.quote }]));
  for (const quote of ['', 'Maybe', hint.question, adventure.opening.text, 'I refuse']) {
    assert.throws(() => validateTurn({ ...turn, result: { ...turn.result, quote } }, history));
  }
  const result = { ...turn.result, quote: 'can’t take the shift', saved: false };
  assert.deepEqual(validateTurn({ ...turn, result }, history).result, result);
});

test('JSON inputs and small responses use only named fields', () => {
  const { id, opening: { lineId } } = boundarySample().adventure;
  const bodies = { adventures: { goal: 'Set boundaries' }, turn: { id, requestId: 'abc', text: 'Maybe' },
    hint: { id }, progress: { id }, speech: { id, lineId } };
  for (const [route, body] of Object.entries(bodies)) {
    assert.deepEqual(requests[route](body), body);
    assert.throws(() => requests[route]({ ...body, history: [] }));
  }
  assert.throws(() => requests.turn({ ...bodies.turn, requestId: '' }));
  assert.deepEqual(validateTranscript({ text: 'Maybe' }), { text: 'Maybe' });
  assert.throws(() => validateError({ error: 'unavailable', details: 'internal' }));
});
