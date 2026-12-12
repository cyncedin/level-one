// Validators return fresh allowlisted JSON or throw without echoing input.
function requireValid(condition) {
  if (!condition) throw new TypeError('Invalid adventure data');
}

function text(value) {
  requireValid(typeof value === 'string' && value.trim().length > 0);
  return value;
}

// Links belong only in the approved source list, never in generated copy.
function publicText(value) {
  const copy = text(value).normalize('NFKC');
  requireValid(!/\/\/|\b(?:https?|javascript|data|file|mailto):|\bwww\.|\S+@\S+\.\S+/iu.test(copy));
  return value;
}

function oneOf(...choices) {
  return value => {
    requireValid(choices.includes(value));
    return value;
  };
}

function record(fields, optional = {}) {
  const keys = Object.keys(fields);
  const extras = Object.keys(optional);
  const validators = { ...fields, ...optional };
  return value => {
    requireValid(value !== null && typeof value === 'object' && !Array.isArray(value));
    const present = keys.concat(extras.filter(key => Object.hasOwn(value, key)));
    requireValid(Object.keys(value).length === present.length && keys.every(key => Object.hasOwn(value, key)));
    return Object.fromEntries(present.map(key => [key, validators[key](value[key])]));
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
  requireValid(url && url.protocol === 'https:' && !url.username && !url.password && !url.port
    && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(url.hostname)
    && !/\.(localhost|local|internal)$/.test(url.hostname));
  return value;
}

const places = ['market', 'cafe', 'temple'];
export const validateCard = record({ place: oneOf(...places), title: publicText, objective: publicText });
export const validateLine = record({ lineId: text, text: publicText });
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

const learning = record({
  research: oneOf('grounded', 'unverified'),
  steps: list(record({
    place: oneOf(...places), skill: publicText, principle: publicText, example: publicText,
    sourceIndexes: list(index => {
      requireValid(Number.isSafeInteger(index) && index >= 0);
      return index;
    }),
  })),
});

const adventureRecord = record({
  id: text, title: publicText, mode: oneOf('live', 'sample'), mechanic: oneOf('roleplay', 'explain', 'solve'),
  cards: validateCards, opening: validateLine, sources: list(record({ title: text, url: https })),
}, { learning });

export function validateAdventure(value) {
  const adventure = adventureRecord(value);
  const { learning, sources, mode } = adventure;
  for (const { title, url } of sources) {
    // Research uses the source hostname when an article has no usable title.
    if (title !== new URL(url).hostname) publicText(title);
  }
  if (learning) {
    const { steps, research } = learning;
    requireValid(sources.length <= 3 && new Set(sources.map(source => source.url)).size === sources.length
      && steps.length === places.length);
    for (const [i, { place, sourceIndexes }] of steps.entries()) {
      requireValid(place === places[i] && sourceIndexes.every(index => index < sources.length)
        && new Set(sourceIndexes).size === sourceIndexes.length);
    }
    // The planner grounds the market lesson only when its own principle has evidence.
    const grounded = steps[0].sourceIndexes.length > 0;
    requireValid((research === 'grounded') === grounded && (!grounded || mode === 'live'));
  }
  return adventure;
}

const planRecord = record({
  adventure: validateAdventure,
  privateBrief: record({
    scenario: text, criterion: text, hiddenFacts: list(text),
    kind: oneOf('boundary', 'negotiation', 'percentage', 'general'), guided: cafe, stretch: cafe,
  }),
});

// A valid public field can still repeat a private sentence from the model.
export function reveals(text, facts) {
  const words = value => ' ' + value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const visible = words(text);
  return facts.some(fact => visible.includes(words(fact)));
}

export function validatePlan(value) {
  const plan = planRecord(value);
  const { adventure, privateBrief: brief } = plan;
  const secrets = [brief.criterion, ...brief.hiddenFacts];
  const fields = [adventure.title, adventure.opening.text,
    ...[...adventure.cards, brief.guided, brief.stretch].flatMap(card => [card.title, card.objective]),
    ...adventure.sources.flatMap(source => [source.title, decodeURIComponent(source.url)]),
    ...(adventure.learning?.steps ?? []).flatMap(step => [step.skill, step.principle, step.example])];
  requireValid(!fields.some(field => reveals(field, secrets)));
  return plan;
}

const playing = record({ reply: validateLine, status: oneOf('playing') }, { feedback: publicText });
const completed = record({
  reply: validateLine, status: oneOf('completed'),
  result: record({ quote: text, effect: publicText, next: cafe, saved: oneOf(true, false) }),
}, { feedback: publicText });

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
  id: text, title: publicText, cards: validateCards,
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
export const validateCafe = record({ reply: validateLine }, {
  practice: record({ goal: publicText, state: oneOf('active', 'complete', 'review') }, { feedback: publicText }),
});
export const validateHint = record({ question: publicText });
export const validateTranscript = record({ text });
export const validateError = record({ error: text });
