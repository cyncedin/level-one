function check(condition) {
  if (!condition) throw new TypeError('Invalid game response');
}

function text(value) {
  check(typeof value === 'string' && value.trim());
  return value;
}

function publicText(value) {
  check(!/\/\/|\b(?:https?|javascript|data|file|mailto):|\bwww\.|\S+@\S+\.\S+/iu.test(text(value).normalize('NFKC')));
  return value;
}

const places = ['market', 'cafe', 'temple'];

function card({ place, title, objective }, expected) {
  check(place === expected);
  return { place, title: publicText(title), objective: publicText(objective) };
}

// A restored map must never bring back dialogue, evidence or private plan data.
function publicMap({ id, title, cards }) {
  check(Array.isArray(cards) && cards.length === places.length);
  return { id: text(id), title: publicText(title), cards: places.map((place, i) => card(cards[i], place)) };
}

function line(value) {
  return { lineId: text(value.lineId), text: publicText(value.text) };
}

function sources(items) {
  check(Array.isArray(items));
  return items.map(item => ({ title: text(item.title), url: text(item.url) }));
}

function adventureSources(items) {
  // Reject the whole list instead of shifting a citation onto a different source.
  return sources(items).map(({ title, url }) => {
    check(/^https:\/\/[^/\\\s]/i.test(url) && !/[\s\\\u0000-\u001f]/u.test(url) && URL.canParse(url));
    const link = new URL(url);
    check(!link.username && !link.password && !link.port
      && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(link.hostname)
      && !/\.(localhost|local|internal)$/.test(link.hostname));
    if (title !== link.hostname) publicText(title);
    return { title, url };
  });
}

function lesson({ research, steps }, sources, mode) {
  check(['grounded', 'unverified'].includes(research) && sources.length <= 3
    && new Set(sources.map(source => source.url)).size === sources.length
    && Array.isArray(steps) && steps.length === places.length);
  const route = places.map((place, i) => {
    const { skill, principle, example, sourceIndexes } = steps[i];
    check(steps[i].place === place && Array.isArray(sourceIndexes)
      && sourceIndexes.every(index => Number.isSafeInteger(index) && index >= 0 && index < sources.length)
      && new Set(sourceIndexes).size === sourceIndexes.length);
    return { place, skill: publicText(skill), principle: publicText(principle),
      example: publicText(example), sourceIndexes: [...sourceIndexes] };
  });
  const grounded = route[0].sourceIndexes.length > 0;
  check((research === 'grounded') === grounded && (!grounded || mode === 'live'));
  return { research, steps: route };
}

/** @param {{fetch?: typeof fetch, onSaved?: (id: string) => void, onExpired?: (id: string) => void}} [options] */
export function createApi({ fetch: request = globalThis.fetch, onSaved, onExpired } = {}) {
  let session = new AbortController();

  function cancel() {
    session.abort();
    session = new AbortController();
  }

  async function post(route, input, read, audioSignal) {
    const signal = audioSignal ? AbortSignal.any([session.signal, audioSignal]) : session.signal;
    const practice = route === 'negotiation-case';
    const clip = route === 'transcribe';
    const headers = { 'X-Level-One': practice ? 'practice' : 'game' };
    if (!practice) headers['Content-Type'] = clip ? 'audio/webm' : 'application/json';
    const body = clip ? input : JSON.stringify(input);
    signal.throwIfAborted();
    let data;
    try {
      const response = await request('/api/' + route, {
        method: 'POST', mode: 'same-origin', redirect: 'error', cache: 'no-store', headers, body, signal,
      });
      signal.throwIfAborted();
      if (!response.ok) {
        response.body?.cancel().catch(() => {});
        if (route === 'progress' && response.status === 404) onExpired?.(input.id);
        throw new Error();
      }
      if (route === 'speech') {
        check(response.body && /^audio\/mpeg(?:;|$)/i.test(response.headers.get('content-type')));
        return response;
      }
      data = await response.json();
    } catch {
      signal.throwIfAborted();
      throw new Error('Request failed');
    }
    // A transport can finish parsing after cancellation. Check before any storage callback.
    signal.throwIfAborted();
    return read(data);
  }

  return {
    cancel,
    create(goal) {
      return post('adventures', { goal }, data => {
        const { mode, mechanic } = data;
        check(['live', 'sample'].includes(mode) && ['roleplay', 'explain', 'solve'].includes(mechanic));
        const sources = adventureSources(data.sources);
        return { ...publicMap(data), mode, mechanic, opening: line(data.opening), sources,
          ...(Object.hasOwn(data, 'learning') && { learning: lesson(data.learning, sources, mode) }) };
      });
    },
    turn(id, requestId, answer) {
      return post('turn', { id, requestId, text: answer }, data => {
        const { status, result } = data;
        const turn = { status, reply: line(data.reply),
          ...(Object.hasOwn(data, 'feedback') && { feedback: publicText(data.feedback) }) };
        if (status === 'playing') return turn;
        check(status === 'completed' && typeof result?.saved === 'boolean');
        const { saved } = result;
        const quote = text(result.quote);
        check(answer.includes(quote));
        const effect = publicText(result.effect);
        const next = card(result.next, 'cafe');
        if (saved) onSaved?.(id);
        return { ...turn, result: { quote, effect, saved, next } };
      });
    },
    cafe(id, requestId, text) {
      return post('cafe', { id, requestId, text }, data => {
        const reply = line(data.reply);
        if (!Object.hasOwn(data, 'practice')) return { reply };
        const { goal, state, feedback } = data.practice;
        check(['active', 'complete', 'review'].includes(state));
        return { reply, practice: { goal: publicText(goal), state,
          ...(Object.hasOwn(data.practice, 'feedback') && { feedback: publicText(feedback) }) } };
      });
    },
    hint(id) {
      return post('hint', { id }, data => ({ question: publicText(data.question) }));
    },
    progress(id) {
      return post('progress', { id }, data => {
        check(data.id === id && Array.isArray(data.completed)
          && data.completed.length === 1 && data.completed[0] === 'market');
        return { ...publicMap(data), completed: ['market'] };
      });
    },
    practice() {
      return post('negotiation-case', undefined, data => ({
        conflict: text(data.conflict), agreement: text(data.agreement), sources: sources(data.sources),
      }));
    },
    async transcribe(blob, signal) {
      check(blob instanceof Blob && /^audio\/webm(?:;|$)/i.test(blob.type)
        && blob.size > 0 && blob.size <= 2_000_000);
      return post('transcribe', blob, data => ({ text: text(data.text) }), signal);
    },
    speech(id, lineId, signal) {
      return post('speech', { id, lineId }, null, signal);
    },
  };
}
