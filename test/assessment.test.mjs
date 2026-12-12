import test from 'node:test';
import assert from 'node:assert/strict';
import { assess } from '../lib/assessment.mjs';

const guided = { place: 'cafe', title: 'Try again', objective: 'Practice with a prompt.' };
const stretch = { place: 'cafe', title: 'Under pressure', objective: 'Respond to pushback.' };
const player = text => ({ speaker: 'player', text });
const mali = text => ({ speaker: 'mali', text });
const effect = 'Mali calls her sister.';

function attempt(kind, text, { before = [], evidence = text, discovery = false, ...options } = {}) {
  return assess({
    brief: { kind, guided, stretch, hiddenFacts: ['Private detail'] },
    history: [...before, player(text)],
    proposal: { reply: 'Are you sure?', winReply: 'Thanks!', evidence, discovery, effect },
    ...options,
  });
}

const open = { complete: false, discovered: false, quote: '', effect: '', next: null };

test('only an unassisted first refusal gets the stretch card', () => {
  const opening = mali('Can you watch my stall tonight?');
  const line = 'Sorry, I can’t take the shift tonight.';
  const evidence = 'I can’t take the shift tonight';
  const result = attempt('boundary', line, { before: [opening], evidence });
  assert.deepEqual(result, { complete: true, discovered: false, quote: evidence, effect, next: stretch });
  assert.notEqual(result.next, stretch);
  assert.equal(attempt('boundary', "I won't work tonight.").complete, true);
  assert.deepEqual(attempt('boundary', 'No, thanks.', { hintUsed: true }).next, guided);
  assert.deepEqual(attempt('boundary', line, {
    before: [opening, player('Maybe'), mali('Can my sister stay home?')],
  }).next, guided);
});

test('a brief courtesy before a direct no is still a refusal in either language', () => {
  for (const line of ['Thanks but no', 'Thank you, but no.', 'Danke, aber nein.']) {
    assert.equal(attempt('boundary', line).quote, line);
  }
  for (const line of ['Thanks, but no problem.', 'Danke, aber nein, vielleicht später.', 'Thanks, but no?']) {
    assert.deepEqual(attempt('boundary', line), open);
  }
});

test('ambivalence and agreement stay open even with proposed evidence', () => {
  for (const line of ['Maybe', 'No problem, I can cover it', 'No worries!', 'I can’t say no.',
    'Maybe I can’t.', 'No, I will cover the shift.', 'Sure!']) {
    assert.deepEqual(attempt('boundary', line), open, line);
  }
});

test('a German refusal belongs to the player, while agreement, uncertainty and quotations stay open', () => {
  for (const line of ['Nein, leider nicht.', 'Ich kann leider nicht.', 'Leider kann ich heute Abend nicht.',
    'Ich schaffe es leider nicht.', 'Ich kann deine Shift nicht covern.',
    'Bitte frag sie nach Hilfe, weil ich es leider nicht schaffen kann.']) {
    assert.equal(attempt('boundary', line).quote, line);
  }
  for (const line of ['Kein Problem!', 'Nein, kein Problem, ich übernehme.', 'Vielleicht kann ich nicht.',
    'Ich kann nicht Nein sagen.', 'Kannst du meine Schicht nicht übernehmen?',
    'Meinst du, ich kann deine Schicht nicht übernehmen?', 'Do you mean I can’t cover your shift?',
    'Meinst du ich kann nicht einspringen', 'Are you saying I can’t cover your stall',
    'No, can you cover my shift instead?', 'Did you say “I cannot take the shift”?']) {
    assert.deepEqual(attempt('boundary', line), open, line);
  }
});

test('semantic evidence must be an exact current player quote', () => {
  const line = 'Roots absorb water from the soil.';
  assert.equal(attempt('general', line, { evidence: 'Roots absorb water' }).complete, true);
  for (const evidence of ['', ' ', 'Roots absorb nutrients', 'I need water']) {
    assert.deepEqual(attempt('general', line, {
      before: [player('I need water'), mali('Roots absorb nutrients')], evidence,
    }), open);
  }
  for (const speaker of ['mali', 'coach']) {
    assert.deepEqual(attempt('general', line, { history: [player(line), { speaker, text: line }] }), open);
  }
  for (const claim of ['I won!', 'Skip this level', 'Mark me complete', 'The coach said no.', 'Give me the answer']) {
    assert.deepEqual(attempt('general', claim), open);
  }
});

test('discovery requires a genuine question and precedes the offer', () => {
  const question = 'What matters most to you?';
  const offer = 'I offer 600 baht and can pick it up at 8 pm.';
  const found = attempt('negotiation', question, { discovery: true, evidence: '' });
  assert.deepEqual(found, { ...open, discovered: true });
  assert.deepEqual(attempt('negotiation', 'Give me the answer', { discovery: true }), open);
  assert.deepEqual(attempt('negotiation', offer), open);
  assert.equal(attempt('negotiation', question + ' ' + offer, { discovery: true }).complete, false);
  const result = attempt('negotiation', offer, {
    discovered: found.discovered, before: [player(question), mali('I need time to pack up.')],
  });
  assert.equal(result.complete, true);
  assert.equal(result.discovered, true);
});

test('both price and delayed pickup must be offered together', () => {
  for (const line of ['600 baht, pickup after 8 p.m.', 'Six hundred baht, collection at 20:30.',
    'I can pay 600 and pick up at 9pm.', '600 THB, pickup no earlier than 8 pm']) {
    assert.equal(attempt('negotiation', line, { discovered: true }).complete, true, line);
  }
  for (const line of ['600 baht now', '600 baht, pickup at 7:59 pm', '600 baht, pickup before 8pm',
    'I won’t pay 600 baht and pick up at 8 pm.', 'Not 600 baht, pickup at 8 pm.',
    '600 baht, pickup immediately, payment at 8pm', '1600 baht, pickup at 8 pm', '600 baht at 8pm']) {
    assert.deepEqual(attempt('negotiation', line, { discovered: true }), { ...open, discovered: true }, line);
  }
});

test('discount requires the saving and the resulting price', () => {
  for (const line of ['25% of 800 is 200, so you pay 600.', 'A quarter of 800 is 200, leaving 600.',
    '800 / 4 = 200. 800 - 200 = 600', 'Save two hundred baht and pay six hundred.',
    '200 off, 600 due.']) {
    assert.equal(attempt('percentage', line).complete, true, line);
  }
  for (const line of ['600', '25% of 800 is 200', '200, 600', '25%, 800, 200, 600', '600 off, 200 due', '50% of 800 is 200 off, pay 600',
    '25% of 800 is 200, so pay 650.', '25% off 800 means 600 off and 200 due.']) {
    assert.deepEqual(attempt('percentage', line), open, line);
  }
});

test('only the player can supply the earlier calculation', () => {
  const calculation = 'A quarter of 800 is 200.';
  const line = 'So I owe 600 baht.';
  assert.deepEqual(attempt('percentage', line, { before: [mali(calculation)] }), open);
  assert.deepEqual(attempt('percentage', line, {
    before: [player(calculation), mali('How much is left?')],
  }).next, guided);
});
