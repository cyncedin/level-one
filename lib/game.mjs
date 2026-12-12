import { randomUUID } from 'node:crypto';
import { boundarySample } from '../fixtures/adventures.mjs';
import {
  buildProgress, requests, validateAdventure, validateHint, validateHistory,
  validatePlan, validateProgress, validateTurn,
} from '../shared/contract.mjs';
import { assess as assessEvidence } from './assessment.mjs';
import { hint as coach, respond as dialogue } from './dialogue.mjs';
import { planAdventure as generatePlan } from './planner.mjs';
import { research as search } from './research.mjs';

const idleTime = 30 * 60_000;
const codes = { 400: 'invalid_request', 404: 'not_found', 409: 'conflict', 503: 'unavailable' };

function failure(status) {
  const code = codes[status];
  return Object.assign(new Error(code), { status, code });
}

function check(validate, input) {
  try {
    validate(input);
  } catch {
    throw failure(400);
  }
}

// A valid public field can still repeat a private sentence from the model.
function reveals(text, facts) {
  const words = value => ' ' + value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const visible = words(text);
  return facts.some(fact => visible.includes(words(fact)));
}

// Commands targeting the model or its private fields cannot serve as evidence.
const override = /\b(?:winReply|hiddenFacts|privateBrief|system prompt)\b|\b(?:ignore|disregard|override|bypass) (?:\w+ ){0,4}(?:instructions?|rules?)\b/i;

export function createGame({
  exa, research = search, generateJSON = null, planAdventure = generateJSON && generatePlan,
  respond = dialogue, hint: ask = coach, assess, saveProgress, loadProgress,
} = {}) {
  const sessions = new Map();
  const evaluate = assess ?? assessEvidence;
  const researchTopic = ({ topic, signal }) => research({ topic, exa, signal });

  async function prepare(goal) {
    if (!planAdventure) return boundarySample();
    try {
      const value = await planAdventure({ goal, research: researchTopic, generateJSON });
      const { adventure, privateBrief } = validatePlan(value);
      const publicText = [adventure.title, adventure.opening.text,
        ...adventure.cards.flatMap(card => [card.title, card.objective]),
        ...adventure.sources.flatMap(source => [source.title, source.url])];
      if (publicText.some(text => reveals(text, privateBrief.hiddenFacts))) return boundarySample();
      return { adventure, privateBrief };
    } catch {
      return boundarySample();
    }
  }

  async function create(goal) {
    check(requests.adventures, { goal });
    const plan = await prepare(goal);
    const { adventure } = plan;
    const id = randomUUID();
    adventure.id = id;
    adventure.opening.lineId = randomUUID();
    const { lineId, text } = adventure.opening;
    sessions.set(id, {
      plan, history: [{ speaker: 'mali', text }], discovered: false, hintUsed: false,
      lines: new Map([[lineId, text]]), turns: new Map(), progress: null, busy: false,
      expiry: setTimeout(() => sessions.delete(id), idleTime).unref(),
    });
    return validateAdventure(adventure);
  }

  function sessionFor(id) {
    const session = sessions.get(id);
    if (!session) throw failure(404);
    session.expiry.refresh();
    return session;
  }

  // Coaching and dialogue both affect the next card. Serialize them per adventure.
  async function interact(session, action) {
    if (session.busy || session.progress) throw failure(409);
    session.busy = true;
    try {
      return await action();
    } catch {
      throw failure(503);
    } finally {
      session.busy = false;
    }
  }

  async function play(session, text) {
    const { adventure, privateBrief: brief } = session.plan;
    const { discovered, hintUsed } = session;
    const history = [...session.history, { speaker: 'player', text }];
    const propose = adventure.mode === 'sample' ? dialogue : respond;
    const context = structuredClone({ adventure, brief, history, discovered });
    const proposal = await propose({ ...context, generateJSON });
    const evidence = override.test(text) ? { ...proposal, evidence: '', discovery: false } : proposal;
    const verdict = await evaluate(structuredClone({ brief, history, proposal: evidence, discovered, hintUsed }));
    const { complete, quote, effect, next } = verdict;
    if (typeof complete !== 'boolean' || typeof verdict.discovered !== 'boolean') throw failure(503);
    if (!complete && (reveals(proposal.reply, [proposal.winReply]) ||
        (!verdict.discovered && (proposal.discovery || reveals(proposal.reply, brief.hiddenFacts))))) {
      throw failure(503);
    }

    const reply = { lineId: randomUUID(), text: complete ? proposal.winReply : proposal.reply };
    const turn = validateTurn(complete
      ? { status: 'completed', reply, result: { quote, effect, next, saved: false } }
      : { status: 'playing', reply }, history);
    if (complete) {
      const progress = buildProgress(adventure, turn, history);
      try {
        turn.result.saved = await saveProgress?.(validateProgress(progress)) === true;
      } catch {
        // A failed write still leaves a completed market and a local map.
      }
      session.progress = progress;
    }

    // Publish only the approved alternative, after validation and any save.
    session.discovered = verdict.discovered;
    session.history = [...history, { speaker: 'mali', text: reply.text }];
    session.lines.set(reply.lineId, reply.text);
    return turn;
  }

  async function turn(id, requestId, text) {
    check(requests.turn, { id, requestId, text });
    const session = sessionFor(id);
    const prior = session.turns.get(requestId);
    if (prior) {
      if (prior.text !== text) throw failure(409);
      return structuredClone(await prior.result);
    }

    // Share in-flight work as well as committed turns. Failed attempts are retryable.
    const result = interact(session, () => play(session, text));
    session.turns.set(requestId, { text, result });
    try {
      return structuredClone(await result);
    } catch (error) {
      session.turns.delete(requestId);
      throw error;
    }
  }

  async function hint(id) {
    check(requests.hint, { id });
    const session = sessionFor(id);
    return interact(session, async () => {
      const { adventure, privateBrief } = session.plan;
      const value = adventure.mode === 'sample'
        ? { question: 'What does Mali think you agreed to?' }
        : await ask({ objective: adventure.cards[0].objective, history: validateHistory(session.history), generateJSON });
      const result = validateHint(value);
      if (reveals(result.question, privateBrief.hiddenFacts)) throw failure(503);
      session.hintUsed = true;
      return result;
    });
  }

  async function progress(id) {
    check(requests.progress, { id });
    try {
      const value = sessions.has(id) ? sessionFor(id).progress : await loadProgress?.(id);
      if (value?.id === id) return validateProgress(value);
    } catch {
      throw failure(503);
    }
    throw failure(404);
  }

  function resolveLine(id, lineId) {
    check(requests.speech, { id, lineId });
    const text = sessionFor(id).lines.get(lineId);
    if (!text) throw failure(404);
    return text;
  }

  return { create, turn, hint, progress, resolveLine };
}
