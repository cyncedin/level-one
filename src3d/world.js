import { createWalk } from './walk.js';
import { mountProps } from './props.js';
import { mountLesson } from './lesson.js';
import { mountTalk } from './talk.js';
import './lesson.css';
import './talk.css';
import './world.css';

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
  if (adventure.mode === 'sample') world.classList.add('world-sample');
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
  const score = element(nav, 'output', 'world-score', '0 / 3 stops complete');
  const map = element(nav, 'button', '', '2D map');
  const reset = element(nav, 'button', '', 'New goal');
  const prompt = element(world, 'output', 'world-prompt');
  const controls = element(world, 'div', 'world-controls', 'WASD or arrows to walk · Drag to look');
  let walk, lesson, talk, removeProps;
  let active = null;
  let complete = false;
  let practice;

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

  function directions() {
    controls.hidden = !!active;
    if (!complete) {
      destination.textContent = active ? 'Night Market · Mali' : 'Find Mali at the red stall';
    } else if (practice && practice.state !== 'active') {
      destination.textContent = practice.state === 'complete' ? 'Café practice complete' : 'Café practice finished';
      objective.textContent = active ? 'Press Esc to keep walking.'
        : 'Keep exploring or choose New goal to practise another skill.';
    } else if (active === 'barista') {
      destination.textContent = 'Riverside Café · Practice';
    } else {
      destination.textContent = active ? 'Esc to leave · Follow the gold arrows'
        : 'Follow the gold arrows to the café';
    }
  }

  function unlock(cafe) {
    if (complete || signal.aborted) return;
    complete = true;
    // Keep the current visit, camera and voice binding through Mali's closing line.
    walk.setMarketComplete(true);
    score.textContent = '1 / 3 stops complete';
    objective.textContent = cafe.objective;
    // The revised brief is already pinned above the lesson.
    guide.querySelector('.lesson-tip > details')?.removeAttribute('open');
    directions();
    if (api.practice && isNegotiation(adventure)) offerCase(mission, api, signal);
  }

  try {
    walk = createWalk({
      canvas,
      onPrompt(id) {
        prompt.textContent = id ? 'E · Talk to ' + (id === 'mali' ? 'Mali' : 'the barista') : '';
      },
      onFocus(id) {
        active = id;
        directions();
        // Return keyboard focus to the scene after using the lesson controls.
        canvas.focus({ preventScroll: true });
        talk.open(id);
      },
      onLeave() {
        if (signal.aborted) return;
        if (active === 'mali' && complete) {
          // Free the view for the walk. Review still opens the full debrief.
          guide.querySelector('.lesson-hud button[aria-expanded="true"]')?.click();
        }
        active = null;
        talk.close();
        directions();
        canvas.focus({ preventScroll: true });
      },
    });
    removeProps = mountProps(walk.scene, walk.anchors);
    lesson = mountLesson({ root: guide, adventure });
    talk = mountTalk({
      root: world, api, voice, adventure,
      onState: walk.setActorState,
      onEvaluated: lesson.attempt,
      onComplete: result => unlock(result.next),
      onPractice: value => {
        practice = value;
        objective.textContent = value.goal;
        directions();
      },
      onExit: walk.leave,
    });
    objective.textContent = adventure.cards[0].objective;
    directions();
    if (adventure.completed?.includes('market')) unlock(adventure.cards[1]);
    map.addEventListener('click', () => { cleanup(); onFallback(); }, { signal });
    reset.addEventListener('click', () => { cleanup(); onReset(); }, { signal });
    canvas.focus({ preventScroll: true });
  } catch {
    cleanup();
    onFallback();
  }
  return cleanup;
}
