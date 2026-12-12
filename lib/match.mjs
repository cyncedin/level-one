import { randomBytes, randomInt, randomUUID } from 'node:crypto';

const timing = 'I need you to pick up the bag after 8 pm.';
const ask = /\b(?:what|when|which|how|tell me|do you|would you|is there)\b.*\b(?:need(?:s|ed)?|matter(?:s)?|important|priorit\w*|constraint\w*|time|timing|pickup|pick up|collect\w*|schedule|prefer\w*|work(?:s)?|care about)\b/i;

function isOffer(text) {
  const line = text.toLowerCase().replace(/\bsix hundred\b/g, '600').replace(/\beight\b/g, '8');
  const pickup = /\b(?:pick(?:ing)?[ -]?(?:it |the bag )?up|collect(?:ion)?)\b/;
  const time = /\b(?:after (?:8(?::00)?\s*p\.?\s*m|20:00)|20:(?:0[1-9]|[1-5]\d)|2[1-3]:[0-5]\d|(?:9|10|11)(?::[0-5]\d)?\s*p\.?\s*m)\b/;
  return /\b600\b(?![.,]\d)/.test(line)
    && pickup.test(line) && time.test(line)
    && !/\b(?:not|never|cannot|can['’]t|won['’]t|no deal|instead of|before|earlier than|less than|more than)\b|\b(?!600\b)\d+\s*(?:baht|thb)\b/.test(line);
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function player() {
  return { token: randomUUID(), discovered: false, turns: 0, reply: '' };
}

function view(round, seat) {
  const own = round.players[seat];
  const opponent = round.players[3 - seat];
  const state = {
    room: round.room, seat, phase: round.phase, edge: round.edge === seat,
    discovered: own.discovered, winner: round.winner,
    turns: own.turns, opponentTurns: opponent?.turns ?? 0, reply: own.reply,
  };
  if (round.winner) {
    state.nextEdge = 3 - round.winner;
    state.debrief = 'The deal was 600 baht with pickup after 8 pm. The other player gets the edge next round.';
  }
  return state;
}

export function createMatchService({ now = Date.now, ttlMs = 30 * 60_000, maxRooms = 256, flip = () => randomInt(1, 3) } = {}) {
  const rooms = new Map();

  return function handle(body) {
    if (!body || !['create', 'join', 'status', 'turn'].includes(body.action)) {
      fail(400, 'Invalid match action.');
    }
    const time = now();
    for (const [code, round] of rooms) {
      if (round.expires <= time) rooms.delete(code);
    }

    if (body.action === 'create') {
      if (rooms.size >= maxRooms) fail(503, 'Match capacity reached.');
      let room;
      do {
        room = randomBytes(4).toString('hex').toUpperCase();
      } while (rooms.has(room));
      const host = player();
      host.reply = 'Waiting for the other player.';
      const round = { room, players: [null, host], phase: 'waiting', edge: 0, winner: 0, expires: time + ttlMs };
      rooms.set(room, round);
      return { ...view(round, 1), token: host.token };
    }

    if (typeof body.room !== 'string' || !/^[\da-f]{8}$/i.test(body.room.trim())) {
      fail(400, 'Invalid room code.');
    }
    const round = rooms.get(body.room.trim().toUpperCase());
    if (!round) fail(404, 'Room not found.');

    if (body.action === 'join') {
      if (round.phase !== 'waiting') fail(409, 'Room is full.');
      const guest = player();
      round.players[2] = guest;
      round.phase = 'playing';
      round.edge = flip();
      for (const seat of [1, 2]) {
        const own = round.players[seat];
        own.discovered = seat === round.edge;
        own.reply = own.discovered ? timing : 'What would you like to know about the bag?';
      }
      return { ...view(round, 2), token: guest.token };
    }

    if (typeof body.token !== 'string' || !body.token) fail(400, 'Match token required.');
    const seat = round.players.findIndex(own => own?.token === body.token);
    if (seat < 1) fail(404, 'Player not found.');
    if (body.action === 'status') return view(round, seat);

    if (typeof body.text !== 'string' || body.text.length > 2000 || !body.text.trim()) {
      fail(400, 'Enter a message of up to 2000 characters.');
    }
    if (round.phase !== 'playing') fail(409, 'The round is not playing.');

    const own = round.players[seat];
    const text = body.text.trim().replace(/\s+/g, ' ');
    own.turns++;
    if (own.discovered && isOffer(text)) {
      round.winner = seat;
      round.phase = 'finished';
      own.reply = 'Deal. See you after 8 pm!';
    } else if (ask.test(text)) {
      own.discovered = true;
      own.reply = timing;
    } else {
      own.reply = own.discovered ? 'What can you offer, and when can you pick up the bag?' : 'Ask me what matters for the pickup.';
    }
    return view(round, seat);
  };
}
