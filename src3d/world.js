import { createWalk } from './walk.js';
import { mountProps } from './props.js';
import { mountLesson } from './lesson.js';
import { mountTalk } from './talk.js';
import './lesson.css';
import './talk.css';
import './world.css';

// Only the market is saved remotely. Remember a café win for this tab's restored adventure.
const cafeKey = 'level-one.cafe-complete';

function marketObjective({ mechanic, cards, opening, learning }) {
  const { objective } = cards[0];
  const task = [objective, opening?.text, learning?.steps[0]?.skill, learning?.steps[0]?.principle].join(' ');
  const shift = /\b(?:shift|(?:watch|cover|take over|mind|run) my stall|my stall tonight|meinen Stand|Schicht)\b/i;
  if (mechanic === 'roleplay' && shift.test(task)) {
    return 'Decline the shift tonight so Mali can find cover.';
  }
  return objective;
}

function element(parent, tag, className, text = '') {
  const node = parent.ownerDocument.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

// The public cards survive a restore. The private assessment kind stays on the server.
function isNegotiation({ title, cards, learning }) {
  const market = cards[0];
  return /\b(?:negotiat\w*|bargain\w*|haggl\w*|make an offer|pickup|pick up)\b/i.test(
    [title, market.title, market.objective, learning?.steps[0]?.skill].join(' '));
}

function offerCase(parent, api, signal) {
  const area = element(parent, 'div', 'world-case');
  const load = element(area, 'button', '', 'Explore a real case');
  const status = element(area, 'div', '');
  status.setAttribute('role', 'status');
  load.onclick = async () => {
    if (load.disabled || signal.aborted) return;
    load.disabled = true;
    status.textContent = 'Finding a case with Exa…';
    try {
      const { conflict, agreement, sources } = await api.practice();
      if (signal.aborted) return;
      const links = [];
      for (const { title, url } of sources) {
        const href = URL.parse(url);
        if (href?.protocol !== 'https:' || href.username || href.password) continue;
        const link = area.ownerDocument.createElement('a');
        link.href = href.href;
        link.textContent = title;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        links.push(link);
      }
      if (!links.length) throw new Error();
      load.remove();
      status.textContent = '';
      const story = element(area, 'details', '');
      const summary = element(story, 'summary', '', 'Real case · Exa · German');
      story.open = true;
      element(story, 'p', '', conflict).lang = 'de';
      element(story, 'p', '', 'What would you offer?');
      const reveal = element(story, 'details', '');
      element(reveal, 'summary', '', 'Reveal the agreement');
      element(reveal, 'p', '', agreement).lang = 'de';
      reveal.append(...links);
      summary.focus({ preventScroll: true });
    } catch {
      if (signal.aborted) return;
      status.textContent = 'Case unavailable. Your progress is unchanged.';
      load.disabled = false;
    }
  };
}

export function mountWorld({ root, api, voice, adventure, onReset, onFallback }) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const world = element(root, 'div', 'world');
  const canvas = element(world, 'canvas', 'world-view');
  canvas.tabIndex = -1;
  canvas.setAttribute('aria-label', 'Chiang Mai night market and riverside café');
  const guide = element(world, 'div', 'world-guide');
  const mission = element(guide, 'div', 'world-mission');
  mission.setAttribute('aria-live', 'polite');
  const destination = element(mission, 'strong', 'world-destination');
  const objective = element(mission, 'p', 'world-objective');
  const nav = element(world, 'nav', 'world-actions');
  nav.setAttribute('aria-label', 'Adventure');
  const score = element(nav, 'output', 'world-score');
  const map = element(nav, 'button', '', '2D map');
  const reset = element(nav, 'button', 'world-reset', 'New goal');
  const prompt = element(world, 'output', 'world-prompt');
  const controls = element(world, 'div', 'world-controls', 'WASD or arrows to walk · Drag to look');
  let walk, lesson, talk, removeProps;
  let active = null;
  let nearby = null;
  const restored = adventure.completed?.includes('market');
  const win = root.ownerDocument.defaultView;
  let cafe = restored ? adventure.cards[1] : null;
  let practice;
  try {
    if (restored && win.sessionStorage.getItem(cafeKey) === adventure.id) practice = { state: 'complete' };
  } catch { /* The walk also works without browser storage. */ }

  function cleanup() {
    if (signal.aborted) return;
    lifetime.abort();
    talk?.dispose();
    api.cancel?.();
    lesson?.dispose();
    removeProps?.();
    walk?.dispose();
    world.remove();
  }

  function showPrompt(id) {
    nearby = id;
    prompt.textContent = !id ? '' : id === 'mali' ? 'E · Talk to Mali'
      : practice?.state === 'complete' ? 'E · Review with the barista' : 'E · Talk to the barista';
  }

  function directions() {
    controls.hidden = !!active;
    const finished = practice?.state === 'complete';
    score.textContent = (finished ? 2 : cafe ? 1 : 0) + ' / 2 stops complete';
    objective.hidden = finished;
    if (finished) {
      destination.textContent = 'Journey Complete!';
      objective.textContent = '';
      if (!mission.classList.contains('world-complete')) {
        mission.classList.add('world-complete');
        mission.querySelector('.world-case')?.remove();
        element(mission, 'p', 'world-result', 'You completed the Night Market and Riverside Café.');
        mission.append(reset);
        mission.scrollTop = 0;
      }
    } else if (!cafe) {
      destination.textContent = active ? 'Night Market · Mali' : 'Find Mali at the red stall and press E';
      objective.textContent = marketObjective(adventure);
    } else if (practice?.state === 'review') {
      destination.textContent = 'Café practice incomplete';
      objective.textContent = active === 'barista' ? 'Choose Try again to practise with the barista.'
        : 'Press E at the barista, then choose Try again.';
    } else if (active === 'barista') {
      destination.textContent = 'Riverside Café · Practice';
      objective.textContent = practice?.goal ?? cafe.objective;
    } else {
      destination.textContent = 'Market complete — follow the arrows to the Café';
      objective.textContent = practice?.goal ?? cafe.objective;
    }
  }

  function unlock(next) {
    if (signal.aborted) return;
    cafe = next;
    // Keep the current visit, camera and voice binding through Mali's closing line.
    walk.setMarketComplete(true, practice?.state === 'complete');
    if (practice) lesson.practice(practice);
    directions();
    if (!practice && api.practice && isNegotiation(adventure)) offerCase(mission, api, signal);
  }

  try {
    walk = createWalk({
      canvas,
      onPrompt: showPrompt,
      onFocus(id) {
        active = id;
        directions();
        // Return keyboard focus to the scene after using the lesson controls.
        canvas.focus({ preventScroll: true });
        talk.open(id);
      },
      onLeave() {
        if (signal.aborted) return;
        if (active === 'mali' && cafe) {
          // Free the view for the walk. Review still opens the full debrief.
          guide.querySelector('.lesson-hud header button[aria-expanded="true"]')?.click();
        }
        active = null;
        talk.close();
        directions();
        canvas.focus({ preventScroll: true });
      },
    });
    removeProps = mountProps(walk.scene, walk.anchors);
    lesson = mountLesson({ root: guide, adventure });
    const conversation = {
      root: world, api, voice, adventure, cafeComplete: practice?.state === 'complete',
      onState: walk.setActorState,
      onEvaluated: lesson.attempt,
      onComplete: result => unlock(result.next),
      onPractice: value => {
        if (signal.aborted || !cafe || practice?.state === 'complete') return;
        practice = value;
        lesson.practice(value);
        if (value.state === 'complete') {
          walk.setMarketComplete(true, true);
          // A reply can finish after the player has already left the panel.
          if (nearby) showPrompt(nearby);
          try { win.sessionStorage.setItem(cafeKey, adventure.id); } catch { /* In-memory win. */ }
        }
        directions();
      },
      onExit: walk.leave,
    };
    talk = mountTalk(conversation);
    if (cafe) unlock(cafe);
    else directions();
    map.addEventListener('click', () => { cleanup(); onFallback(); }, { signal });
    reset.addEventListener('click', () => {
      try { win.sessionStorage.removeItem(cafeKey); } catch { /* No storage access. */ }
      cleanup();
      onReset();
    }, { signal });
    canvas.focus({ preventScroll: true });
  } catch {
    cleanup();
    onFallback();
  }
  return cleanup;
}
