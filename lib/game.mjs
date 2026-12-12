import { randomUUID } from 'node:crypto';
import { boundarySample } from '../fixtures/adventures.mjs';
import {
  buildProgress, requests, reveals, validateAdventure, validateHint, validateHistory,
  validateLine, validatePlan, validateProgress, validateTurn,
} from '../shared/contract.mjs';
import { assess as assessEvidence } from './assessment.mjs';
import { boundaryCoach } from './boundary.mjs';
import { baristaTurn } from './cafe.mjs';
import { hint as coach, respond as dialogue } from './dialogue.mjs';
import { planAdventure as generatePlan } from './planner.mjs';
import { research as search } from './research.mjs';
import { teachingFeedback } from './teaching.mjs';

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

// Commands targeting the model or its private fields cannot serve as evidence.
const override = /\b(?:winReply|hiddenFacts|privateBrief|system prompt)\b|\b(?:ignore|disregard|override|bypass) (?:\w+ ){0,4}(?:instructions?|rules?)\b/i;

export function createGame({
  exa = null, research = search, generateJSON = null,
  generatePlanJSON = generateJSON, planAdventure = generatePlanJSON && generatePlan,
  respond = dialogue, hint: ask = coach, assess = assessEvidence, saveProgress = null, loadProgress = null,
} = {}) {
  const sessions = new Map();
  const evaluate = assess ?? assessEvidence;

  async function prepare(goal) {
    if (!planAdventure) return boundarySample();
    try {
      // Only this goal's research may introduce links. A generated URL is not a citation.
      const approved = new Set();
      async function researchTopic({ topic, signal }) {
        const evidence = await research({ topic, exa, signal });
        for (const source of evidence.sources) {
          const url = URL.parse(source?.url);
          if (!url) continue;
          url.hash = '';
          approved.add(url.href);
        }
        return evidence;
      }
      const plan = validatePlan(await planAdventure({ goal, research: researchTopic, generateJSON: generatePlanJSON }));
      if (plan.adventure.sources.some(source => !approved.has(source.url))) return boundarySample();
      return plan;
    } catch {
      return boundarySample();
    }
  }

  function startSession(id, progress = null) {
    const session = {
      lines: new Map(), turns: new Map(), cafeHistory: [], progress, busy: false,
      expiry: setTimeout(() => sessions.delete(id), idleTime).unref(),
    };
    sessions.set(id, session);
    return session;
  }

  async function create(goal) {
    check(requests.adventures, { goal });
    const plan = await prepare(goal);
    const { adventure } = plan;
    const id = randomUUID();
    adventure.id = id;
    adventure.opening.lineId = randomUUID();
    const { lineId, text } = adventure.opening;
    const session = startSession(id);
    Object.assign(session, {
      plan, history: [{ speaker: 'mali', text }], discovered: false, hintUsed: false,
    });
    session.lines.set(lineId, { text, speaker: 'mali' });
    return validateAdventure(adventure);
  }

  function sessionFor(id) {
    const session = sessions.get(id);
    if (!session) throw failure(404);
    session.expiry.refresh();
    return session;
  }

  // Coaching and dialogue both affect the next card. Serialize them per adventure.
  async function interact(session, action, atCafe = false) {
    if (session.busy || Boolean(session.progress) !== atCafe) throw failure(409);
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
    // The suggested explanation is for teaching only. It cannot count as evidence.
    const blocked = override.test(text);
    const candidate = {
      evidence: blocked ? '' : proposal.evidence,
      discovery: !blocked && proposal.discovery,
      effect: proposal.effect,
    };
    const verdict = await evaluate(structuredClone({ brief, history, proposal: candidate, discovered, hintUsed }));
    const { complete, quote, effect, next } = verdict;
    if (typeof complete !== 'boolean' || typeof verdict.discovered !== 'boolean') throw failure(503);
    let feedback = teachingFeedback({ adventure, history, proposal, verdict });
    const secrets = [brief.criterion, ...brief.hiddenFacts];
    if (brief.kind === 'boundary') {
      // Only accepted turns enter history. Hints and failed requests consume no attempts.
      const attempt = (history.filter(turn => turn.speaker === 'player').length - 1) % 3 + 1;
      feedback = boundaryCoach(text, { npc: 'mali', complete, attempt }) ?? feedback;
      if (reveals(feedback, secrets)) {
        feedback = complete ? 'Your answer lets Mali arrange cover without waiting for a decision.'
          : 'Mali still needs to know whether she can count on you. Make your decision explicit.';
      }
    }
    if (reveals(feedback, secrets) || [proposal.reply, proposal.winReply, proposal.effect]
      .some(line => reveals(line, [brief.criterion]))) throw failure(503);
    if (!complete && (reveals(proposal.reply, [proposal.winReply]) ||
        (!verdict.discovered && (proposal.discovery || reveals(proposal.reply, brief.hiddenFacts))))) {
      throw failure(503);
    }

    const reply = { lineId: randomUUID(), text: complete ? proposal.winReply : proposal.reply };
    if (reveals(reply.text, [feedback]) || (complete && [reply.text, effect, next.title, next.objective]
      .some(field => reveals(field, secrets)))) throw failure(503);
    const turn = validateTurn(complete
      ? { status: 'completed', reply, feedback, result: { quote, effect, next, saved: false } }
      : { status: 'playing', reply, feedback }, history);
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
    session.lines.set(reply.lineId, { text: reply.text, speaker: 'mali' });
    return turn;
  }

  async function turn(id, requestId, text) {
    check(requests.turn, { id, requestId, text });
    const session = sessionFor(id);
    return requestTurn(session, requestId, text, 'mali');
  }

  async function requestTurn(session, requestId, text, speaker) {
    const prior = session.turns.get(requestId);
    if (prior) {
      if (prior.speaker !== speaker || prior.text !== text) throw failure(409);
      return structuredClone(await prior.result);
    }

    // Share in-flight work as well as committed turns. Failed attempts are retryable.
    const atCafe = speaker === 'barista';
    const action = atCafe ? visitCafe : play;
    const result = interact(session, () => action(session, text), atCafe);
    session.turns.set(requestId, { speaker, text, result });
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
      let value = { question: 'What does Mali think you agreed to?' };
      if (adventure.mode !== 'sample') {
        const history = validateHistory(session.history);
        try {
          value = await ask({ objective: adventure.cards[0].objective, history, generateJSON });
        } catch (error) {
          if (privateBrief.kind !== 'boundary') throw error;
          value = { question: history.some(turn => turn.speaker === 'player')
            ? 'What can Mali plan after hearing your answer?'
            : 'What decision does Mali need to make tonight?' };
        }
      }
      const result = validateHint(value);
      if (reveals(result.question, [privateBrief.criterion, ...privateBrief.hiddenFacts])) throw failure(503);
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

  async function cafe(id, requestId, text) {
    check(requests.cafe, { id, requestId, text });
    if (!sessions.has(id)) {
      const restored = await progress(id);
      // Concurrent first requests may have loaded the same public record.
      if (!sessions.has(id)) startSession(id, restored);
    }
    return requestTurn(sessionFor(id), requestId, text, 'barista');
  }

  async function visitCafe(session, text) {
    const restart = !text && session.cafeState === 'review';
    const history = restart ? [] : session.cafeHistory.slice(-8);
    if (text) history.push({ speaker: 'player', text });
    const context = {
      objective: session.progress.cards[1].objective,
      marketObjective: session.progress.cards[0].objective, history, text,
      kind: session.plan?.privateBrief.kind,
      lesson: session.plan?.adventure.learning?.steps[1],
      generateJSON: session.plan?.adventure.mode === 'sample' ? null : generateJSON,
    };
    let answer = await baristaTurn(context);
    const brief = session.plan?.privateBrief;
    if (brief && reveals(answer.text, [brief.criterion, ...brief.hiddenFacts])) {
      answer = await baristaTurn({ ...context, generateJSON: null });
    }
    if (brief && answer.practice.feedback && reveals(answer.practice.feedback, [brief.criterion, ...brief.hiddenFacts])) {
      delete answer.practice.feedback;
    }
    const reply = validateLine({ lineId: randomUUID(), text: answer.text });
    session.cafeHistory = [...history, { speaker: 'barista', text: reply.text }];
    session.cafeState = answer.practice.state;
    session.lines.set(reply.lineId, { text: reply.text, speaker: 'barista' });
    return { reply, practice: answer.practice };
  }

  function issuedLine(id, lineId) {
    check(requests.speech, { id, lineId });
    const line = sessionFor(id).lines.get(lineId);
    if (!line) throw failure(404);
    return line;
  }

  return {
    create, turn, hint, progress, cafe,
    resolveLine: (id, lineId) => issuedLine(id, lineId).text,
    speakerFor: (id, lineId) => issuedLine(id, lineId).speaker,
  };
}
