// Older plans have a mechanic and objectives, but no worked example.
const examples = {
  roleplay: [
    'A clear answer helps the other person make a plan.',
    '“Maybe” leaves a friend waiting. “I can’t drive you tomorrow” lets them book a ride.',
  ],
  explain: [
    'Connect what changed to what caused it.',
    'A wet towel dries faster in the sun because warmth speeds up evaporation.',
  ],
  solve: [
    'Show how each step changes the starting amount.',
    'A 10% discount on a 50 baht ticket saves 5 baht, so you pay 45.',
  ],
};

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function mountLesson({ root, adventure }) {
  const { learning, cards = [], sources = [] } = adventure;
  const [market, cafe, temple] = learning?.steps ?? [];
  const [principle, example] = examples[adventure.mechanic] ?? examples.roleplay;
  const restored = adventure.completed?.includes('market');
  let stage = restored ? 3 : 0;
  let disposed = false;
  const seen = new Set();

  function element(tag, ...children) {
    const node = root.ownerDocument.createElement(tag);
    node.append(...children);
    return node;
  }

  const hud = element('aside');
  hud.className = 'lesson-hud';
  hud.lang = 'en';
  hud.setAttribute('aria-label', 'Market lesson');
  const route = element('span');
  const count = element('strong');
  const toggle = element('button');
  toggle.type = 'button';
  const segments = ['Learn', 'Practise', 'Apply'].map(label => element('span', label));
  const bar = element('div', ...segments);
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', 'Market lesson progress');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '3');

  function progress(value) {
    stage = value;
    route.textContent = 'Market · ' + (stage === 3 ? 1 : 0) + ' of 3 stops';
    count.textContent = stage + '/3';
    bar.setAttribute('aria-valuenow', String(stage));
    bar.setAttribute('aria-valuetext', ['0 of 3', 'Learn complete, 1 of 3',
      'Practise complete, 2 of 3', 'Apply complete, 3 of 3'][stage]);
    segments.forEach((segment, i) => {
      segment.className = i < stage ? 'filled' : '';
    });
  }

  const links = element('details', element('summary', 'Sources'));
  const indexes = market?.sourceIndexes ?? sources.map((_, i) => i);
  const urls = new Set();
  for (const index of indexes) {
    const source = sources[index];
    if (!Number.isInteger(index) || !hasText(source?.title) || !URL.canParse(source.url)) continue;
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || url.username || url.password || urls.has(url.href)) continue;
    urls.add(url.href);
    const link = element('a', source.title);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    links.append(link);
  }

  const researched = learning?.research === 'grounded' && urls.size && market?.principle && market.example;
  const provenance = adventure.mode === 'sample' ? 'Sample' : researched ? 'Researched' : 'Unverified';
  const feedback = element('section');
  feedback.setAttribute('role', 'status');
  const tip = element('div');
  tip.className = 'lesson-tip';
  const next = element('p', element('strong', 'Café · '), cards[1]?.objective ?? cafe?.skill ?? 'Try the skill with the barista.');
  const ahead = element('details', element('summary', 'Next at the café and temple'), next,
    element('p', element('strong', 'Temple · '), cards[2]?.objective ?? temple?.skill ?? 'Bring the steps together.'));
  const acknowledge = element('button', 'Got it');
  acknowledge.type = 'button';
  const explanation = element('div', element('small', provenance + ' · ' + (market?.skill ?? 'Market tip')),
    element('p', market?.principle ?? principle),
    element('p', element('strong', 'Example · '), market?.example ?? example));
  if (urls.size) explanation.append(links);
  if (restored) {
    tip.append(element('strong', 'Market lesson complete'), ahead);
    ahead.open = true;
  } else {
    tip.append(feedback, explanation, acknowledge, ahead);
  }
  hud.append(element('header', route, count, toggle), bar, tip);

  function show(open) {
    if (disposed) return;
    tip.hidden = !open;
    toggle.textContent = open ? 'Hide' : 'Review';
    toggle.setAttribute('aria-expanded', String(open));
    if (open) tip.scrollTop = 0;
  }

  toggle.onclick = () => show(tip.hidden);
  acknowledge.onclick = () => {
    if (disposed || stage !== 0) return;
    progress(1);
    acknowledge.remove();
    show(false);
    toggle.focus({ preventScroll: true });
  };

  // Only onEvaluated supplies market turns. A replay may be a fresh JSON object.
  function attempt(turn) {
    if (disposed || stage === 3 || !hasText(turn?.reply?.lineId) || !hasText(turn.reply.text)
      || seen.has(turn.reply.lineId)) return;
    const { status, result } = turn;
    if (status === 'completed') {
      if (!hasText(result?.quote) || !hasText(result.effect)) return;
      feedback.replaceChildren(element('strong', 'You said'), element('blockquote', result.quote),
        element('strong', 'Why it worked'), element('p', result.effect));
      if (hasText(turn.feedback) && turn.feedback !== result.effect) feedback.append(element('p', turn.feedback));
      if (result.saved === false) feedback.append(element('small', 'Not saved. This result is local to this session.'));
      if (result.next?.objective) next.replaceChildren(element('strong', 'Café · '), result.next.objective);
      ahead.open = true;
      tip.append(explanation);
      progress(3);
    } else if (status === 'playing') {
      feedback.replaceChildren(element('strong', 'Try again'),
        element('p', hasText(turn.feedback) ? turn.feedback : turn.reply.text));
      progress(2);
    } else return;
    seen.add(turn.reply.lineId);
    acknowledge.remove();
    show(true);
  }

  progress(stage);
  show(true);
  root.append(hud);
  return {
    review: () => show(true),
    attempt,
    dispose() {
      disposed = true;
      toggle.onclick = acknowledge.onclick = null;
      hud.remove();
    },
  };
}
