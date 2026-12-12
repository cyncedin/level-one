function check(condition) {
  if (!condition) throw new TypeError('Invalid game response');
}

function text(value) {
  check(typeof value === 'string' && value.trim());
  return value;
}

function card({ place, title, objective }, expected) {
  check(place === expected);
  return { place, title: text(title), objective: text(objective) };
}

// A restored map must never bring back dialogue, evidence or private plan data.
function publicMap({ id, title, cards }) {
  const places = ['market', 'cafe', 'temple'];
  check(Array.isArray(cards) && cards.length === places.length);
  return { id: text(id), title: text(title), cards: places.map((place, i) => card(cards[i], place)) };
}

function line(value) {
  return { lineId: text(value.lineId), text: text(value.text) };
}

function sources(items) {
  check(Array.isArray(items));
  return items.map(item => ({ title: text(item.title), url: text(item.url) }));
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
        return { ...publicMap(data), mode, mechanic, opening: line(data.opening), sources: sources(data.sources) };
      });
    },
    turn(id, requestId, answer) {
      return post('turn', { id, requestId, text: answer }, data => {
        const reply = line(data.reply);
        const { status, result } = data;
        if (status === 'playing') return { status, reply };
        check(status === 'completed' && typeof result?.saved === 'boolean');
        const { saved } = result;
        const quote = text(result.quote);
        check(answer.includes(quote));
        const effect = text(result.effect);
        const next = card(result.next, 'cafe');
        if (saved) onSaved?.(id);
        return { status, reply, result: { quote, effect, saved, next } };
      });
    },
    cafe(id, requestId, text) {
      return post('cafe', { id, requestId, text }, data => ({ reply: line(data.reply) }));
    },
    hint(id) {
      return post('hint', { id }, data => ({ question: text(data.question) }));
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
