const elements = Object.fromEntries(
  [
    'status', 'invite', 'game', 'seat', 'turns', 'opponent-turns',
    'discovery', 'reply', 'composer', 'turn-text', 'send', 'result',
    'outcome', 'debrief', 'error',
  ].map(id => [id, document.getElementById(id)]),
);

const input = /** @type {HTMLInputElement} */ (elements['turn-text']);
const send = /** @type {HTMLButtonElement} */ (elements.send);
const invite = /** @type {HTMLAnchorElement} */ (elements.invite);
let credentials;
let state;
let sending = false;
let turnVersion = 0;

async function request(action, parameters = {}) {
  const response = await fetch('/api/match', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-level-one': 'practice',
    },
    body: JSON.stringify({ action, ...parameters }),
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(typeof data.error === 'string' ? data.error : 'The match request failed.');
  }
  return data;
}

function showError(message = '') {
  elements.error.textContent = message;
  elements.error.hidden = !message;
}

function setText(element, value) {
  const text = String(value);
  if (element.textContent !== text) element.textContent = text;
}

function updateComposer() {
  input.disabled = sending;
  send.disabled = sending || !input.value.trim();
  send.textContent = sending ? 'Sending…' : 'Send';
}

function render(next) {
  state = next;
  const waiting = state.phase === 'waiting';
  const finished = state.phase === 'finished';

  setText(elements.status, waiting
    ? 'Waiting for player 2 to join'
    : finished ? 'Match complete' : 'Match in progress');
  invite.hidden = !waiting || state.seat !== 1;
  elements.game.hidden = waiting;
  elements.composer.hidden = state.phase !== 'playing';
  elements.result.hidden = !finished;

  elements.seat.textContent = `Player ${state.seat} · Your turns`;
  elements.turns.textContent = state.turns ?? 0;
  elements['opponent-turns'].textContent = state.opponentTurns ?? 0;
  setText(elements.discovery, state.discovered
    ? state.edge
      ? 'Coin flip advantage. Mali needs pickup after 8 pm.'
      : 'Constraint discovered. Mali needs pickup after 8 pm.'
    : 'Ask Mali what matters to her about this sale.');
  setText(elements.reply, state.reply || 'Mali is ready to talk.');

  if (finished) {
    const winner = state.winner === state.seat ? 'You' : `Player ${state.winner}`;
    elements.outcome.textContent = winner === 'You' ? 'You won!' : `${winner} won`;
    elements.debrief.textContent = `${winner} bought Mali’s bag for 600 baht. Mali needed pickup after 8 pm. Agreeing to her timing closed the deal.`;
    elements.outcome.focus();
  }
}

async function poll() {
  const version = turnVersion;
  try {
    if (!sending) {
      const next = await request('status', credentials);
      if (!sending && version === turnVersion) render(next);
    }
  } catch {
    if (!sending && version === turnVersion) {
      setText(elements.status, 'Connection interrupted. Reconnecting…');
    }
  } finally {
    if (state.phase !== 'finished') setTimeout(poll, 800);
  }
}

elements.composer.addEventListener('submit', async event => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message || sending || state?.phase !== 'playing') return;

  sending = true;
  turnVersion += 1;
  showError();
  updateComposer();
  try {
    const next = await request('turn', { ...credentials, text: message });
    input.value = '';
    render(next);
  } catch (error) {
    showError(error.message || 'Could not send your offer. Try again.');
  } finally {
    sending = false;
    updateComposer();
    if (state.phase === 'playing') input.focus();
  }
});

input.addEventListener('input', updateComposer);

async function start() {
  try {
    const room = decodeURIComponent(location.hash.slice(1));
    const initial = room ? await request('join', { room }) : await request('create');
    credentials = { room: initial.room || room, token: initial.token };
    invite.href = `/match#${encodeURIComponent(credentials.room)}`;
    render(initial.phase ? initial : await request('status', credentials));
    updateComposer();
    if (state.phase !== 'finished') setTimeout(poll, 800);
  } catch (error) {
    elements.status.textContent = 'Could not open the match';
    showError(error.message || 'Refresh the page to try again.');
  }
}

start();
