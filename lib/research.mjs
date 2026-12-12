// Only approved planner vocabulary can leave the server. Unknown topics skip research.
const topics = new Map();
function approve(pattern, ...phrases) {
  for (const phrase of phrases) topics.set(phrase, pattern);
}

approve(/\b(assertiv\w*|boundar\w*|say(?:ing)? no|refus\w*|declin\w*)\b/i,
  'assertive communication', 'assertiveness', 'setting boundaries', 'boundary setting',
  'saying no', 'saying no politely', 'polite refusal', 'assertive refusal');
approve(/\b(negotiat\w*|bargain\w*|counteroffers?|concessions?)\b/i,
  'negotiation', 'price negotiation', 'negotiation skills', 'principled negotiation', 'bargaining');
approve(/percent|%|discount/i,
  'percentages', 'percentage calculation', 'percentage calculations', 'percentage discounts',
  'percentage discount', 'calculating discounts', 'calculating percentage discounts', 'discount calculation');
approve(/\b(expla\w*|teach\w*|analog\w*|beginners?|examples?|plain language)\b/i,
  'explaining concepts', 'explaining concepts clearly', 'explaining complex concepts',
  'explaining concepts to beginners', 'teaching beginners', 'plain language', 'clear explanations');
approve(/\blisten\w*\b/i, 'active listening');
approve(/\b(public speaking|audience|speech\w*|presentations?)\b/i, 'public speaking', 'presentation skills');

const empty = () => ({ notes: [], sources: [] });

// These excerpts remain untrusted data. Never splice them into model instructions.
function plainText(value) {
  if (typeof value !== 'string' || /[<>\p{Cf}]/u.test(value)) return '';
  if (/\b(ignore|disregard|override|instructions?|prompt|system|assistant|developer|reveal|execute|click|https?)\b/i.test(value)) return '';
  return value.replace(/\s+/g, ' ').trim();
}

function evidence({ results }, relevant) {
  const { notes, sources } = empty();
  for (const result of results ?? []) {
    if (typeof result?.url !== 'string' || !Array.isArray(result.highlights)) continue;
    const url = URL.parse(result.url);
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) || /\.(localhost|local|internal)$/.test(url.hostname)) continue;
    url.hash = '';
    if (sources.some(source => source.url === url.href)) continue;

    const note = result.highlights.flatMap(text => plainText(text).split(/(?<=\.)\s+/))
      .find(line => line.length <= 240 && line.endsWith('.') && relevant.test(line) && !notes.includes(line));
    if (!note) continue;
    notes.push(note);
    sources.push({ title: plainText(result.title).slice(0, 120) || url.hostname, url: url.href });
    if (sources.length === 3) break;
  }
  return { notes, sources };
}

const searches = new WeakMap();

export async function research({ topic, exa, signal }) {
  const query = typeof topic === 'string' && topic.length <= 64 ? topic.trim().toLowerCase().replace(/ +/g, ' ') : '';
  const relevant = topics.get(query);
  if (!relevant || !exa?.search || signal?.aborted) return empty();

  let pending = searches.get(exa);
  if (!pending) searches.set(exa, pending = new Map());
  let job = pending.get(query);
  if (!job) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const promise = Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return exa.search(query, {
        type: 'fast', numResults: 3, contents: { highlights: { maxCharacters: 800 } },
      }, { signal: controller.signal });
    }).then(response => evidence(response, relevant)).catch(empty);
    job = { controller, timer, promise, callers: 0 };
    pending.set(query, job);
  }

  // A caller can leave independently, even when the SDK ignores cancellation.
  job.callers++;
  const stop = signal ? AbortSignal.any([signal, job.controller.signal]) : job.controller.signal;
  let cancel;
  const cancelled = new Promise(resolve => {
    cancel = () => resolve(empty());
    if (stop.aborted) return cancel();
    stop.addEventListener('abort', cancel, { once: true });
  });
  try {
    return structuredClone(await Promise.race([job.promise, cancelled]));
  } finally {
    stop.removeEventListener('abort', cancel);
    if (--job.callers === 0) {
      pending.delete(query);
      clearTimeout(job.timer);
      job.controller.abort();
    }
  }
}
