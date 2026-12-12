const WEBM = 'audio/webm';
const MAX_BYTES = 2_000_000;
const MAX_MS = 12_000;

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

function isTyping(target) {
  return target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/i.test(target?.tagName)
    || target?.closest?.('[role="textbox"], [contenteditable="true"]');
}

// Play complete MP3 frames as they arrive. A SourceBuffer accepts one append
// at a time, so let the stream wait for updateend before pulling more bytes.
function streamMp3(body, signal, unavailable) {
  const source = new MediaSource();
  source.addEventListener('sourceopen', async () => {
    try {
      const buffer = source.addSourceBuffer('audio/mpeg');
      let received = false;
      await body.pipeTo(new WritableStream({
        write(bytes) {
          if (!bytes.byteLength) return;
          received = true;
          return new Promise((resolve, reject) => {
            buffer.onupdateend = () => resolve(undefined);
            buffer.onerror = buffer.onabort = reject;
            buffer.appendBuffer(bytes);
          });
        },
      }), { signal });
      if (!received) throw new Error('Empty audio');
      signal.throwIfAborted();
      source.endOfStream();
    } catch {
      unavailable();
    }
  }, { once: true, signal });
  return source;
}

// The host displays Line.text even when speech is muted or fails.
export function createVoice({ transcribe, speech }) {
  let active;
  let muted = false;
  let unbind;
  /** @type {(state: string, timing?: {startedAt: number, latencyMs: number}) => void} */
  let report = () => {};

  function endCapture(turn) {
    clearTimeout(turn.timer);
    try {
      if (turn.recorder?.state === 'recording') turn.recorder.stop();
    } finally {
      stopTracks(turn.stream);
      turn.stream = null;
    }
  }

  // Invalidate first. Permissions, recorder events and providers can outlive abort.
  function finish(turn, state = 'idle') {
    if (!turn || turn !== active) return;
    active = null;
    turn.controller.abort();
    endCapture(turn);
    turn.audio?.pause();
    if (turn.url) URL.revokeObjectURL(turn.url);
    report(state);
  }

  function stop() {
    finish(active);
  }

  async function play(id, lineId) {
    if (muted || active?.kind === 'capture') return;
    stop();
    const turn = { kind: 'speech', controller: new AbortController() };
    active = turn;
    const requestedAt = performance.now();
    try {
      const response = await speech(id, lineId, turn.controller.signal);
      if (active !== turn) return;
      if (!response.ok) throw new Error('Speech unavailable');
      const unavailable = () => finish(turn, 'unavailable');
      if (response.body && globalThis.MediaSource?.isTypeSupported?.('audio/mpeg')) {
        turn.url = URL.createObjectURL(streamMp3(response.body, turn.controller.signal, unavailable));
      } else {
        const blob = await response.blob();
        if (active !== turn) return;
        if (!blob.size) throw new Error('Empty audio');
        turn.url = URL.createObjectURL(blob);
      }
      const audio = turn.audio = new Audio(turn.url);
      audio.onended = () => finish(turn);
      audio.onerror = unavailable;
      await audio.play();
      if (active === turn) {
        const startedAt = performance.now();
        report('speaking', { startedAt, latencyMs: startedAt - requestedAt });
      }
    } catch {
      finish(turn, 'unavailable');
    }
  }

  function setMuted(value) {
    muted = value;
    if (muted && active?.kind === 'speech') stop();
  }

  async function send(turn, onText) {
    if (turn !== active || turn.sent) return;
    if (!turn.released || !turn.bytes) return finish(turn, 'unavailable');
    turn.sent = true;
    const blob = new Blob(turn.chunks, { type: WEBM });
    let text;
    try {
      const result = await transcribe(blob, turn.controller.signal);
      text = result.text.trim();
    } catch {
      return finish(turn, 'unavailable');
    }
    if (turn !== active) return;
    finish(turn, text ? 'idle' : 'unavailable');
    if (text) onText(text);
  }

  function release(source) {
    const turn = active;
    if (turn?.kind !== 'capture' || turn.source !== source || turn.released) return;
    if (!turn.recorder) return stop();
    turn.released = true;
    report('transcribing');
    endCapture(turn);
  }

  async function record(source, onText) {
    if (active?.kind === 'capture' && !active.released) return;
    stop();
    const turn = {
      kind: 'capture', source, controller: new AbortController(), chunks: [], bytes: 0,
    };
    active = turn;
    try {
      if (!MediaRecorder.isTypeSupported(WEBM)) return finish(turn, 'unavailable');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (turn !== active) return stopTracks(stream);
      turn.stream = stream;
      for (const track of stream.getTracks()) {
        track.onended = () => {
          if (!turn.released) finish(turn, 'unavailable');
        };
      }
      const recorder = turn.recorder = new MediaRecorder(stream, { mimeType: WEBM });
      recorder.onerror = () => finish(turn, 'unavailable');
      recorder.ondataavailable = ({ data }) => {
        if (turn !== active || turn.sent || !data.size) return;
        turn.bytes += data.size;
        if (turn.bytes > MAX_BYTES) return finish(turn, 'unavailable');
        turn.chunks.push(data);
      };
      recorder.onstop = () => send(turn, onText);
      recorder.start(250);
      turn.timer = setTimeout(() => {
        if (active === turn) release(source);
      }, MAX_MS);
      report('listening');
    } catch {
      finish(turn, 'unavailable');
    }
  }

  function bind(button, onText, onState) {
    unbind?.();
    report = onState;
    const listeners = new AbortController();
    const listen = (target, name, fn) =>
      target.addEventListener(name, fn, { signal: listeners.signal });
    const space = event => event.code === 'Space' || event.key === ' ';
    listen(window, 'keydown', event => {
      if (!space(event) || isTyping(event.target) || event.defaultPrevented ||
          event.altKey || event.ctrlKey || event.metaKey || button.disabled) return;
      event.preventDefault();
      if (!event.repeat) record('space', onText);
    });
    listen(window, 'keyup', event => {
      if (space(event)) release('space');
    });
    listen(button, 'pointerdown', event => {
      if (event.button !== 0 || event.isPrimary === false || button.disabled) return;
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      record(event.pointerId, onText);
    });
    listen(button, 'pointerup', event => release(event.pointerId));
    listen(window, 'pointerup', event => release(event.pointerId));
    function cancelPointer(event) {
      if (active?.kind === 'capture' && active.source === event.pointerId && !active.released) stop();
    }
    listen(button, 'pointercancel', cancelPointer);
    listen(button, 'lostpointercapture', cancelPointer);
    for (const event of ['blur', 'pagehide', 'popstate', 'hashchange']) listen(window, event, stop);
    listen(document, 'visibilitychange', () => {
      if (document.hidden) stop();
    });
    report('idle');
    unbind = () => {
      if (listeners.signal.aborted) return;
      listeners.abort();
      stop();
      report = () => {};
    };
    return unbind;
  }

  return { bind, play, stop, setMuted };
}
