import { micLabel, micStatus } from '../public/voice.js';

// world.js imports talk.css alongside the other scene styles.
export function mountTalk({ root, api, voice, adventure, cafeComplete = false,
  onState, onComplete, onExit, onEvaluated, onPractice }) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const { id, opening } = adventure;
  const conversations = {
    mali: { name: 'Mali', turns: 0, line: opening, done: adventure.completed?.includes('market') },
    barista: { name: 'Barista', turns: 0, started: cafeComplete, done: cafeComplete,
      practice: cafeComplete ? { state: 'complete' } : undefined },
  };
  let active;
  let disposed = false;
  let muted = false;

  function element(tag, className, text = '') {
    const node = doc.createElement(tag);
    node.className = 'talk-' + className;
    node.textContent = text;
    return node;
  }

  function close() {
    if (!active) return;
    const { npc, panel, input, unbind, events, chat } = active;
    active = null;
    chat.draft = input.value;
    events.abort();
    unbind?.();
    voice.stop();
    panel.remove();
    onState(npc, 'idle');
  }

  function open(npc) {
    if (disposed || active?.npc === npc || !Object.hasOwn(conversations, npc)) return;
    close();
    const chat = conversations[npc];
    const market = npc === 'mali';
    const panel = element('section', 'panel');
    panel.setAttribute('aria-label', 'Talk to ' + chat.name);
    const header = element('div', 'row');
    const status = element('span', 'status');
    status.setAttribute('role', 'status');
    const mute = element('button', 'mute');
    const leave = element('button', 'leave', 'Leave · Esc');
    header.append(element('strong', 'name', chat.name), status, mute, leave);
    const practice = element('div', 'practice');
    practice.setAttribute('role', 'status');
    const captions = element('div', 'captions');
    captions.lang = 'en';
    captions.setAttribute('aria-live', 'polite');
    const player = element('div', 'player');
    const reply = element('div', 'reply');
    const coach = element('aside', 'coach');
    const evidence = element('aside', 'evidence');
    captions.append(player, reply, coach, evidence);
    const form = element('form', 'row');
    const input = element('input', 'input');
    input.placeholder = 'Type your reply';
    input.setAttribute('aria-label', 'Reply to ' + chat.name);
    input.value = chat.draft ?? '';
    const send = element('button', 'send', 'Send');
    form.append(input, send);
    const controls = element('div', 'row');
    const mic = element('button', 'mic', micLabel);
    mic.setAttribute('aria-keyshortcuts', 'Alt');
    const hint = element('button', 'hint', 'Ask coach');
    const retry = element('button', 'retry', 'Retry greeting');
    const restart = element('button', 'restart');
    controls.append(mic, market ? hint : retry);
    panel.append(header, practice, captions, form, controls, restart);
    root.append(panel);

    const events = new AbortController();
    const view = active = { npc, panel, input, events, chat, render, unbind: null };
    let micAvailable = false;
    function exit() {
      if (active !== view) return;
      close();
      onExit();
    }
    leave.onclick = exit;
    win.addEventListener('blur', exit, { signal: events.signal });
    win.addEventListener('keydown', event => {
      if (event.key === 'Escape') exit();
    }, { signal: events.signal });

    function paused() {
      return !chat.done && (chat.turns >= 3 || chat.practice?.state === 'review');
    }

    function render() {
      const atLimit = paused();
      const goal = market ? adventure.cards?.[0]?.objective : chat.practice?.goal;
      if (chat.done) {
        practice.textContent = market ? '✓ Market complete · Esc to leave, then follow the gold arrows to the café.'
          : 'Journey Complete! ✓ Practice complete · Esc to leave. Choose New goal to play again.';
      } else if (atLimit) {
        practice.textContent = 'Practice paused · Try again for three more turns or press Esc to leave.';
      } else {
        const cue = chat.turns === 2 ? 'Final try · ' : '';
        practice.textContent = goal ? cue + 'Your goal · ' + goal : '';
      }
      player.textContent = chat.text && !chat.result ? 'You · ' + chat.text : '';
      reply.textContent = chat.line?.text ?? '';
      coach.textContent = chat.question ? 'Coach · ' + chat.question : '';
      if (chat.result) {
        const { quote, effect, saved } = chat.result;
        evidence.replaceChildren(element('q', 'quote', quote), element('div', 'effect', effect));
        if (!saved) evidence.append(element('small', 'save', 'Progress only available in this session.'));
      }
      mute.textContent = muted ? 'Unmute' : 'Mute';
      restart.hidden = !atLimit;
      restart.textContent = atLimit ? 'Try again' : '';
      form.hidden = controls.hidden = !!chat.done || atLimit;
      const locked = !!(chat.busy || chat.done || atLimit || !chat.line);
      input.disabled = send.disabled = hint.disabled = locked;
      mic.disabled = locked || !micAvailable;
      retry.hidden = !!(chat.busy || chat.line);
      status.textContent = chat.busy ? 'Thinking…' : chat.error ?? '';
      onState(npc, chat.busy ? 'think' : 'idle');
    }

    function voiceState(state) {
      if (active !== view || chat.busy) return;
      const labels = { ...micStatus, speaking: 'Speaking', unavailable: 'Audio unavailable. Captions are on.' };
      const states = { listening: 'listen', transcribing: 'think', speaking: 'speak' };
      if (micAvailable && chat.line && !chat.done && !paused()) mic.disabled = state === 'transcribing';
      status.textContent = labels[state] ?? '';
      onState(npc, states[state] ?? 'idle');
    }

    async function play() {
      if (muted || !chat.line) return;
      // play() resolves at audio start. Only bind's events mark speaking and idle.
      try { await voice.play(id, chat.line.lineId); }
      catch { voiceState('unavailable'); }
    }
    mute.onclick = () => {
      muted = !muted;
      voice.setMuted(muted);
      mute.textContent = muted ? 'Unmute' : 'Mute';
    };

    // Keep the request with its conversation across exits. A late response can
    // unlock the route, but cannot play over another visit or replace its UI.
    async function request(kind, text) {
      if (active !== view || chat.busy || chat.done || paused()) return;
      voice.stop();
      chat.busy = true;
      chat.error = '';
      const coaching = kind === 'hint';
      if (!coaching) {
        if (chat.pending?.text !== text) chat.pending = { text, requestId: crypto.randomUUID() };
        chat.text = text;
        chat.question = '';
      }
      render();
      let response;
      try {
        if (coaching) response = await api.hint(id);
        else if (market) response = await api.turn(id, chat.pending.requestId, text);
        else response = await api.cafe(id, chat.pending.requestId, text);
      } catch {
        if (disposed) return;
        chat.busy = false;
        chat.error = 'Couldn’t connect. Try again.';
        if (kind === 'turn') chat.draft = text;
        if (active?.chat === chat) {
          if (kind === 'turn') active.input.value = text;
          active.render();
        }
        return;
      }
      if (disposed) return;
      chat.busy = false;
      if (coaching) {
        chat.question = response.question;
      } else {
        chat.pending = null;
        chat.line = response.reply;
        if (kind === 'turn') {
          chat.turns++;
          chat.draft = '';
          if (active?.chat === chat) active.input.value = '';
        }
        if (market && response.status === 'completed') {
          chat.done = true;
          chat.result = response.result;
        } else if (!market && response.practice) {
          chat.practice = response.practice;
          chat.done = response.practice.state === 'complete';
          onPractice?.(response.practice);
        }
        // Do not show or speak a follow-up when the player has no turn left.
        if (paused() && chat.line.text.includes('?')) chat.line = null;
      }
      if (active?.chat === chat) active.render();
      if (!coaching && active === view) play();
      if (market && !coaching) {
        onEvaluated?.(response);
        if (chat.done) onComplete(chat.result);
      }
    }

    function submit(value) {
      const text = value.trim();
      if (text && chat.line) return request('turn', text);
    }
    form.onsubmit = event => {
      event.preventDefault();
      return submit(input.value);
    };
    hint.onclick = () => request('hint');
    retry.onclick = () => request('greeting', '');
    restart.onclick = () => {
      if (active !== view || !paused() || chat.busy) return;
      chat.turns = 0;
      chat.practice = undefined;
      chat.text = chat.question = '';
      chat.line = market ? opening : undefined;
      if (!market) return request('greeting', '');
      voice.stop();
      render();
    };
    async function submitVoice(text) {
      if (active !== view) return;
      const draft = input.value;
      const editing = doc.activeElement === input;
      const { selectionStart, selectionEnd, selectionDirection } = input;
      await submit(text);
      if (disposed) return;
      // A spoken turn is independent of an unfinished typed reply, even across a revisit.
      if (draft) {
        chat.draft = draft;
        if (active?.chat === chat) active.input.value = draft;
      }
      if (editing && active === view && !input.disabled && doc.activeElement === doc.body) {
        input.focus({ preventScroll: true });
        if (draft) input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
      }
    }
    try {
      view.unbind = voice.bind(mic, submitVoice, voiceState);
      micAvailable = !mic.disabled;
    } catch {
      micAvailable = false;
      mic.textContent = 'Mic unavailable';
    }
    render();
    if (!chat.started) {
      chat.started = true;
      if (!market) request('greeting', '');
      else if (!chat.done) play();
    }
  }

  return { open, close, dispose() { disposed = true; close(); } };
}
