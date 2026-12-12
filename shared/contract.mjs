// Validators return fresh allowlisted JSON or throw without echoing input.
function requireValid(condition) {
  if (!condition) throw new TypeError('Invalid adventure data');
}

function text(value) {
  requireValid(typeof value === 'string' && value.trim().length > 0);
  return value;
}

function oneOf(...choices) {
  return value => {
    requireValid(choices.includes(value));
    return value;
  };
}

function record(fields) {
  const keys = Object.keys(fields);
  return value => {
    requireValid(value !== null && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
    return Object.fromEntries(keys.map(key => [key, fields[key](value[key])]));
  };
}

function list(validate) {
  return value => {
    requireValid(Array.isArray(value));
    return Array.from(value, item => validate(item));
  };
}

function https(value) {
  requireValid(/^https:\/\/[^/\\\s]/i.test(text(value)) && !/[\s\\\u0000-\u001f]/u.test(value));
  const url = URL.parse(value);
  requireValid(url && url.protocol === 'https:' && !url.username && !url.password);
  return value;
}

const places = ['market', 'cafe', 'temple'];
export const validateCard = record({ place: oneOf(...places), title: text, objective: text });
export const validateLine = record({ lineId: text, text });
export const validateHistory = list(record({ speaker: oneOf('player', 'mali'), text }));

export function validateCards(value) {
  const cards = list(validateCard)(value);
  requireValid(cards.length === places.length && cards.every((card, i) => card.place === places[i]));
  return cards;
}

function cafe(value) {
  const card = validateCard(value);
  requireValid(card.place === 'cafe');
  return card;
}

export const validateAdventure = record({
  id: text, title: text, mode: oneOf('live', 'sample'), mechanic: oneOf('roleplay', 'explain', 'solve'),
  cards: validateCards, opening: validateLine, sources: list(record({ title: text, url: https })),
});

export const validatePlan = record({
  adventure: validateAdventure,
  privateBrief: record({
    scenario: text, criterion: text, hiddenFacts: list(text),
    kind: oneOf('boundary', 'negotiation', 'percentage', 'general'), guided: cafe, stretch: cafe,
  }),
});

const playing = record({ reply: validateLine, status: oneOf('playing') });
const completed = record({
  reply: validateLine, status: oneOf('completed'),
  result: record({ quote: text, effect: text, next: cafe, saved: oneOf(true, false) }),
});

// Pass history through the current player line, before appending Mali's reply.
// The assessment layer decides whether the quoted words demonstrate the skill.
export function validateTurn(value, history) {
  if (value?.status === 'playing') return playing(value);
  const turn = completed(value);
  const current = validateHistory(history).at(-1);
  requireValid(current?.speaker === 'player' && current.text.includes(turn.result.quote));
  return turn;
}

export const validateProgress = record({
  id: text, title: text, cards: validateCards,
  completed(value) {
    requireValid(Array.isArray(value) && value.length === 1 && value[0] === 'market');
    return ['market'];
  },
});

export function buildProgress(adventure, turn, history) {
  const { id, title, cards } = validateAdventure(adventure);
  const { status, result } = validateTurn(turn, history);
  requireValid(status === 'completed');
  return { id, title, cards: [cards[0], result.next, cards[2]], completed: ['market'] };
}

// JSON request bodies only. The HTTP layer handles headers and binary audio.
const byId = record({ id: text });
export const requests = Object.freeze({
  adventures: record({ goal: text }),
  turn: record({ id: text, requestId: text, text }),
  cafe: record({ id: text, requestId: text, text: value => value === '' ? '' : text(value) }),
  hint: byId,
  progress: byId,
  speech: record({ id: text, lineId: text }),
});
export const validateCafe = record({ reply: validateLine });
export const validateHint = record({ question: text });
export const validateTranscript = record({ text });
export const validateError = record({ error: text });
