import assert from 'node:assert/strict';
import test from 'node:test';
import { createMatchService } from '../lib/match.mjs';

const offer = 'I can pay 600 baht and pick it up after 8 pm.';

for (const edge of [1, 2]) {
  test(`seat ${edge} starts with the edge and the other seat can win`, () => {
    const handle = createMatchService({ flip: () => edge });
    const host = handle({ action: 'create' });
    const { room } = host;
    assert.equal(host.phase, 'waiting');
    assert.equal(host.edge, false);
    assert.throws(() => handle({ action: 'turn', room, token: host.token, text: offer }), { status: 409 });
    const guest = handle({ action: 'join', room });
    assert.equal(guest.seat, 2);
    assert.notEqual(host.token, guest.token);
    const tokens = [null, host.token, guest.token];
    const status = seat => handle({ action: 'status', room, token: tokens[seat] });
    const turn = (seat, text) => handle({ action: 'turn', room, token: tokens[seat], text });
    const seeker = 3 - edge;
    assert.equal(status(edge).discovered, true);
    assert.match(status(edge).reply, /after 8 pm/);
    const first = status(seeker);
    assert.equal(first.edge, false);
    assert.equal(first.discovered, false);
    assert.doesNotMatch(first.reply, /8 pm/);
    assert.equal('token' in first, false);
    assert.equal(turn(seeker, offer).winner, 0);
    assert.equal(turn(seeker, 'What do you need? I can pay 600 baht and pick it up after 8 pm.').winner, 0);
    assert.equal(status(seeker).discovered, true);
    assert.equal(turn(edge, 'I offer 650 baht and pickup after 8 pm.').winner, 0);
    assert.equal(status(seeker).opponentTurns, 1);
    assert.equal(turn(seeker, 'I offer 600 baht and pickup at 8 pm.').winner, 0);
    const won = turn(seeker, offer);
    assert.equal(won.phase, 'finished');
    assert.equal(won.winner, seeker);
    assert.equal(won.nextEdge, edge);
    assert.match(won.debrief, /600 baht/);
    assert.equal(status(edge).winner, seeker);
    assert.equal(status(edge).opponentTurns, 4);
    assert.throws(() => turn(edge, offer), { status: 409 });
  });
}

test('the advantaged player can win immediately', () => {
  const handle = createMatchService({ flip: () => 1 });
  const { room, token } = handle({ action: 'create' });
  handle({ action: 'join', room: room.toLowerCase() });
  const state = handle({ action: 'turn', room, token, text: offer });
  assert.equal(state.winner, 1);
  assert.equal(state.turns, 1);
  assert.equal(state.nextEdge, 2);
});

test('validates requests and reclaims expired rooms at capacity', () => {
  let now = 0;
  const handle = createMatchService({ now: () => now, ttlMs: 100, maxRooms: 1 });
  assert.throws(() => handle(null), { status: 400 });
  assert.throws(() => handle({ action: 'join', room: '123' }), { status: 400 });
  const { room, token } = handle({ action: 'create' });
  assert.throws(() => handle({ action: 'create' }), { status: 503 });
  handle({ action: 'join', room });
  assert.throws(() => handle({ action: 'join', room }), { status: 409 });
  assert.throws(() => handle({ action: 'status', room, token: 'wrong' }), { status: 404 });
  assert.throws(() => handle({ action: 'turn', room, token, text: ' ' }), { status: 400 });
  assert.throws(() => handle({ action: 'turn', room, token, text: 'a'.repeat(2001) }), { status: 400 });
  now = 100;
  assert.throws(() => handle({ action: 'status', room, token }), { status: 404 });
  assert.equal(handle({ action: 'create' }).phase, 'waiting');
});
