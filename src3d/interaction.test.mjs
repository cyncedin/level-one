import assert from 'node:assert/strict';
import test from 'node:test';
import { createInteraction } from './interaction.js';

function scene(t) {
  const root = (x, z) => ({ position: { x, y: 0, z } });
  const player = root(0, 8);
  const npcs = { mali: root(0, -1), barista: root(8, -6) };
  const events = [];
  const window = new EventTarget();
  const document = { activeElement: null };
  Object.assign(globalThis, { window, document });
  const interaction = createInteraction({
    player, npcs,
    onPrompt: id => events.push(['prompt', id]),
    onFocus: id => events.push(['focus', id]),
    onLeave: () => events.push(['leave']),
  });
  t.after(() => {
    interaction.dispose();
    delete globalThis.window;
    delete globalThis.document;
  });

  function move(x, z) {
    Object.assign(player.position, { x, z });
    interaction.update();
  }

  function key(key, options = {}) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key }, options);
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  return { ...interaction, player, npcs, events, window, document, move, key };
}

test('spawn, counter side, inclusive radial boundary and re-entry', t => {
  const { update, move, key, events } = scene(t);
  update();
  assert.equal(key('e'), false);
  move(0, -2);
  move(1, -1);
  move(0, 1.500001);
  move(1.500001, 1);
  assert.deepEqual(events, []);
  move(1.5, 1);
  move(0, 1.5);
  update();
  move(0, 1.500001);
  move(0, 1);
  assert.deepEqual(events, [['prompt', 'mali'], ['prompt', null], ['prompt', 'mali']]);
});

test('E and Escape preserve position and never repeat a held key', t => {
  const { move, key, events, player, leave } = scene(t);
  move(0, 1);
  for (let i = 0; i < 10; i++) {
    assert.equal(key('E'), true);
    key('e');
    key('e', { repeat: true });
    assert.equal(key('Escape'), true);
    leave();
    key('e', { repeat: true });
  }
  assert.deepEqual(events, [['prompt', 'mali'], ...Array(10).fill([
    ['prompt', null], ['focus', 'mali'], ['leave'], ['prompt', 'mali'],
  ]).flat()]);
  assert.deepEqual(player.position, { x: 0, y: 0, z: 1 });
});

test('typing, composition and shortcuts keep their keys, Escape can exit from input', t => {
  const { move, key, events, document } = scene(t);
  move(0, 1);
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    document.activeElement = { tagName };
    assert.equal(key('e'), false);
  }
  document.activeElement = { isContentEditable: true };
  assert.equal(key('E'), false);
  document.activeElement = null;
  for (const flag of ['isComposing', 'metaKey', 'ctrlKey', 'altKey']) {
    assert.equal(key('e', { [flag]: true }), false);
  }
  assert.deepEqual(events, [['prompt', 'mali']]);
  key('e');
  document.activeElement = { tagName: 'INPUT' };
  assert.equal(key('e'), false);
  assert.equal(key('Escape'), true);
});

test('recheck proximity before E and release if the player moves away during focus', t => {
  const { move, key, events, player } = scene(t);
  move(0, 1);
  player.position.z = 8;
  assert.equal(key('e'), false);
  move(0, 1);
  key('e');
  move(0, -2);
  assert.deepEqual(events, [
    ['prompt', 'mali'], ['prompt', null], ['prompt', 'mali'],
    ['prompt', null], ['focus', 'mali'], ['leave'],
  ]);
});

test('completion retains the closing line, retires Mali and unlocks repeat café visits', t => {
  const { npcs, move, key, events, setCompleted, leave } = scene(t);
  const barista = npcs.barista;
  move(8, -4);
  assert.equal(key('e'), false);
  move(0, 1);
  key('e');
  setCompleted(true);
  setCompleted(true);
  assert.deepEqual(events, [['prompt', 'mali'], ['prompt', null], ['focus', 'mali']]);
  leave();
  move(0, 8);
  move(0, 1);
  assert.equal(key('e'), false);
  move(8, -7);
  assert.equal(key('e'), false);
  assert.equal(npcs.barista, barista);
  assert.deepEqual(events.slice(3), [['leave']]);
  for (let i = 0; i < 2; i++) {
    move(8, -4);
    key('e');
    leave();
    move(0, 8);
  }
  assert.deepEqual(events.slice(4), Array(2).fill([
    ['prompt', 'barista'], ['prompt', null], ['focus', 'barista'],
    ['leave'], ['prompt', 'barista'], ['prompt', null],
  ]).flat());
});

test('restored progress uses the café immediately, reset cancels it', t => {
  const { move, key, events, setCompleted } = scene(t);
  setCompleted(true);
  move(8, -3.5);
  key('e');
  setCompleted(false);
  assert.equal(key('e'), false);
  move(0, 1);
  assert.deepEqual(events, [
    ['prompt', 'barista'], ['prompt', null], ['focus', 'barista'], ['leave'], ['prompt', 'mali'],
  ]);
});

test('blur suspends prompts and disposal releases focus once and detaches listeners', t => {
  const { move, key, events, window, update, dispose } = scene(t);
  move(0, 1);
  key('e');
  window.dispatchEvent(new Event('blur'));
  update();
  assert.equal(key('e'), false);
  window.dispatchEvent(new Event('focus'));
  key('e');
  dispose();
  dispose();
  window.dispatchEvent(new Event('focus'));
  update();
  assert.equal(key('e'), false);
  assert.deepEqual(events, Array(2).fill([
    ['prompt', 'mali'], ['prompt', null], ['focus', 'mali'], ['leave'],
  ]).flat());
});
