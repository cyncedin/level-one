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
  const [market, cafe] = learning?.steps ?? [];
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
  const title = element('span', adventure.mode === 'sample' ? 'Sample lesson' : 'Market lesson');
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
    count.textContent = stage + '/3';
    bar.setAttribute('aria-valuenow', String(stage));
    bar.setAttribute('aria-valuetext', ['0 of 3', 'Learn complete, 1 of 3',
      'Practise complete, 2 of 3', 'Apply complete, 3 of 3'][stage]);
    segments.forEach((segment, i) => {
      segment.className = i < stage ? 'filled' : '';
    });
  }

  function sourceLink(title, href) {
    const link = element('a', title);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  const links = element('details', element('summary', 'Sources'));
  const indexes = market?.sourceIndexes ?? sources.map((_, i) => i);
  const urls = new Set();
  let primary;
  for (const index of indexes) {
    const source = sources[index];
    if (!Number.isInteger(index) || !hasText(source?.title) || !URL.canParse(source.url)) continue;
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || url.username || url.password || urls.has(url.href)) continue;
    urls.add(url.href);
    primary ??= sourceLink(source.title, url.href);
    links.append(sourceLink(source.title, url.href));
  }

  const researched = adventure.mode === 'live' && learning?.research === 'grounded'
    && market?.sourceIndexes?.length && primary && hasText(market.principle) && hasText(market.example);
  const provenance = adventure.mode === 'sample' ? 'Sample' : researched ? 'Researched' : 'Unverified';
  const feedback = element('section');
  feedback.className = 'lesson-coach';
  feedback.setAttribute('role', 'status');
  feedback.setAttribute('aria-atomic', 'true');
  const reference = element('div', element('small', 'Principle · ' + provenance),
    element('p', market?.principle ?? principle));
  reference.className = 'lesson-principle';
  if (researched) reference.append(primary);
  let marketDiagnosis;
  const evidence = element('div');
  const debrief = element('button', 'Market debrief');
  debrief.type = 'button';
  debrief.className = 'lesson-debrief';
  debrief.setAttribute('aria-expanded', 'false');
  debrief.onclick = () => {
    evidence.hidden = !evidence.hidden;
    debrief.setAttribute('aria-expanded', String(!evidence.hidden));
  };
  const tip = element('div');
  tip.className = 'lesson-tip';
  const next = element('p', element('strong', 'Café · '), cards[1]?.objective ?? cafe?.skill ?? 'Try the skill with the barista.');
  next.className = 'lesson-next';
  const acknowledge = element('button', 'Got it');
  acknowledge.type = 'button';
  const workedExample = element('div', element('p', element('strong', 'Example · '), market?.example ?? example));
  if (researched) workedExample.append(links);
  const explanation = element('div', element('small', provenance + ' · ' + (market?.skill ?? 'Market tip')),
    element('p', market?.principle ?? principle), workedExample);
  if (restored) {
    tip.append(feedback, element('strong', 'Market lesson complete'), next);
  } else {
    tip.append(feedback, explanation, acknowledge);
  }
  hud.append(element('header', title, count, toggle), bar, tip);

  function show(open) {
    if (disposed) return;
    tip.hidden = !open;
    toggle.textContent = open ? 'Hide' : 'Review';
    toggle.setAttribute('aria-expanded', String(open));
    if (open) tip.scrollTop = 0;
  }

  let atCafe = false;
  function review() {
    if (disposed) return;
    if (stage >= 2 && !restored && !atCafe) tip.append(workedExample);
    show(true);
  }

  toggle.onclick = () => tip.hidden ? review() : show(false);
  acknowledge.onclick = () => {
    if (disposed || stage !== 0) return;
    progress(1);
    acknowledge.remove();
    show(false);
    toggle.focus({ preventScroll: true });
  };

  function coach(state, message) {
    const success = state === 'complete';
    const label = success ? 'Why it worked' : state === 'review' ? 'For review' : 'Try again';
    feedback.className = success ? 'lesson-coach lesson-success' : 'lesson-coach';
    const diagnosis = element('p', message);
    feedback.replaceChildren(element('small', 'Coach'), ' ', element('strong', label), diagnosis);
    // Saved progress has no lesson or sources. Never infer a principle from the restored cards.
    if (!restored) feedback.append(reference);
    return diagnosis;
  }

  // Only onEvaluated supplies market turns. A replay may be a fresh JSON object.
  function attempt(turn) {
    if (disposed || stage === 3 || !hasText(turn?.reply?.lineId) || !hasText(turn.reply.text)
      || seen.has(turn.reply.lineId)) return;
    const { status, result } = turn;
    if (status === 'completed') {
      if (!hasText(result?.quote) || !hasText(result.effect)) return;
      const diagnosis = hasText(turn.feedback) ? turn.feedback : result.effect;
      marketDiagnosis = coach('complete', diagnosis);
      evidence.append(element('strong', 'You said'), element('blockquote', result.quote));
      if (diagnosis !== result.effect) evidence.append(element('p', result.effect));
      if (result.saved === false) evidence.append(element('small', 'Not saved. This result is local to this session.'));
      if (result.next?.objective) next.replaceChildren(element('strong', 'Café · '), result.next.objective);
      tip.replaceChildren(feedback, evidence, next);
      progress(3);
    } else if (status === 'playing') {
      coach('active', hasText(turn.feedback) ? turn.feedback : turn.reply.text);
      tip.replaceChildren(feedback);
      progress(2);
    } else return;
    seen.add(turn.reply.lineId);
    acknowledge.remove();
    show(true);
  }

  function practice(value) {
    if (disposed || stage !== 3) return;
    if (!atCafe) {
      atCafe = true;
      next.remove();
      if (!restored) {
        evidence.append(element('strong', 'Why it worked'), marketDiagnosis, workedExample);
        tip.replaceChildren(feedback, debrief, evidence);
      }
    }
    evidence.hidden = true;
    debrief.setAttribute('aria-expanded', 'false');
    if (!hasText(value?.feedback)) {
      feedback.replaceChildren();
      feedback.className = 'lesson-coach';
      return;
    }
    coach(value.state, value.feedback);
    show(true);
  }

  progress(stage);
  show(true);
  root.append(hud);
  return {
    review,
    attempt,
    practice,
    dispose() {
      disposed = true;
      toggle.onclick = acknowledge.onclick = debrief.onclick = null;
      hud.remove();
    },
  };
}
