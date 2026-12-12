const talkRange = 2.5;

function inReach(player, npc) {
  const { x, y, z } = player.position;
  const counter = npc.position;
  // Both counters face +Z, independent of the actor's animated rotation.
  return z > counter.z &&
    Math.hypot(x - counter.x, y - counter.y, z - counter.z) <= talkRange;
}

function typing(target) {
  return target?.isContentEditable || /^(input|textarea|select)$/i.test(target?.tagName);
}

export function createInteraction({ player, npcs, onPrompt, onFocus, onLeave }) {
  let completed = false;
  let nearby = null;
  let active = null;
  let blurred = false;
  let disposed = false;

  function prompt(id) {
    if (nearby === id) return;
    nearby = id;
    onPrompt(id);
  }

  function update() {
    if (disposed || blurred) return;
    if (active) {
      if (!inReach(player, npcs[active])) leave();
      return;
    }
    // Only one speaker accepts turns at a time. Completed markets are read-only.
    const id = completed ? 'barista' : 'mali';
    prompt(inReach(player, npcs[id]) ? id : null);
  }

  function setCompleted(value) {
    if (disposed || completed === value) return;
    completed = value;
    // Keep Mali's closing line on screen until the player exits.
    if (active === 'barista' && !completed) leave();
    else update();
  }

  function leave() {
    if (!active) return;
    active = null;
    onLeave();
    update();
  }

  function keydown(event) {
    if (disposed || blurred || event.defaultPrevented || event.repeat || event.isComposing) return;
    if (event.key === 'Escape' && active) {
      event.preventDefault();
      leave();
      return;
    }
    if (active || event.ctrlKey || event.metaKey || event.altKey ||
        !['e', 'E'].includes(event.key) || typing(event.target) || typing(document.activeElement)) return;

    // Movement may have changed the distance since the last animation frame.
    update();
    if (!nearby) return;
    event.preventDefault();
    active = nearby;
    prompt(null);
    onFocus(active);
  }

  function blur() {
    blurred = true;
    prompt(null);
    leave();
  }

  function focus() {
    blurred = false;
    update();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('blur', blur);
    window.removeEventListener('focus', focus);
    prompt(null);
    leave();
  }

  window.addEventListener('keydown', keydown);
  window.addEventListener('blur', blur);
  window.addEventListener('focus', focus);
  return { update, setCompleted, leave, dispose };
}
