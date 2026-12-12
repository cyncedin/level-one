const WEBM = 'audio/webm';
const MAX_BYTES = 2_000_000;
const MAX_MS = 12_000;
const OPTION_HOLD_MS = 180;
const TRANSCRIBE_MS = 15_000;

export const micLabel = 'Hold to talk · Option (Alt)';
export const micStatus = {
  opening: 'Allow the mic if asked. Keep holding…',
  listening: 'Listening…',
  transcribing: 'Transcribing…',
  short: 'Hold again until you see Listening, then speak and release.',
  denied: 'Mic unavailable. Allow microphone access, then hold again or type.',
  micError: 'Mic unavailable. Check your mic, then hold again or type.',
  retry: 'Couldn’t transcribe. Hold again and speak, or type your reply.',
};

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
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
  let holdTimer;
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

  function cancelHold() {
    clearTimeout(holdTimer);
    holdTimer = undefined;
  }

  function stop() {
    cancelHold();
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
    if (!turn.released || !turn.bytes) return finish(turn, 'retry');
    turn.sent = true;
    const blob = new Blob(turn.chunks, { type: WEBM });
    let text;
    try {
      const result = await transcribe(blob, turn.controller.signal);
      text = result.text.trim();
    } catch {
      return finish(turn, 'retry');
    }
    if (turn !== active) return;
    finish(turn, text ? 'idle' : 'retry');
    if (text) onText(text);
  }

  function release(source) {
    const turn = active;
    if (turn?.kind !== 'capture' || turn.source !== source || turn.released) return;
    if (!turn.recorder) return finish(turn, 'short');
    turn.released = true;
    report('transcribing');
    endCapture(turn);
    turn.timer = setTimeout(() => finish(turn, 'retry'), TRANSCRIBE_MS);
  }

  async function record(source, onText) {
    // A release owns its transcription until it completes or is explicitly cancelled.
    if (active?.kind === 'capture') return;
    stop();
    const turn = {
      kind: 'capture', source, controller: new AbortController(), chunks: [], bytes: 0,
    };
    active = turn;
    try {
      if (!MediaRecorder.isTypeSupported(WEBM)) return finish(turn, 'micError');
      report('opening');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (turn !== active) return stopTracks(stream);
      turn.stream = stream;
      for (const track of stream.getTracks()) {
        track.onended = () => {
          if (!turn.released) finish(turn, 'micError');
        };
      }
      const recorder = turn.recorder = new MediaRecorder(stream, { mimeType: WEBM });
      recorder.onerror = () => finish(turn, 'micError');
      recorder.ondataavailable = ({ data }) => {
        if (turn !== active || turn.sent || !data.size) return;
        turn.bytes += data.size;
        if (turn.bytes > MAX_BYTES) return finish(turn, 'retry');
        turn.chunks.push(data);
      };
      recorder.onstop = () => send(turn, onText);
      recorder.start(250);
      turn.timer = setTimeout(() => {
        if (active === turn) release(source);
      }, MAX_MS);
      report('listening');
    } catch (error) {
      finish(turn, error?.name === 'NotAllowedError' ? 'denied' : 'micError');
    }
  }

  function bind(button, onText, onState) {
    unbind?.();
    const label = button.textContent;
    report = (state, ...details) => {
      button.textContent = state === 'listening' ? 'Release to send' : label;
      onState(state, ...details);
    };
    const listeners = new AbortController();
    const listen = (target, name, fn) =>
      target.addEventListener(name, fn, { signal: listeners.signal });
    const option = event => event.key === 'Alt' || event.code === 'AltLeft' || event.code === 'AltRight';
    listen(window, 'keydown', event => {
      if (event.key === 'Escape') return stop();
      if (!option(event) || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
          event.key === 'AltGraph' || event.getModifierState?.('AltGraph') || event.defaultPrevented) {
        cancelHold();
        if (active?.source === 'alt' && !active.released) stop();
        return;
      }
      if (button.disabled || event.repeat || holdTimer != null || active?.kind === 'capture') return;
      event.preventDefault();
      // Leave ordinary Option shortcuts alone, including word navigation in a draft.
      holdTimer = setTimeout(() => {
        holdTimer = undefined;
        if (!button.disabled) record('alt', onText);
      }, OPTION_HOLD_MS);
    });
    listen(window, 'keyup', event => {
      if (!option(event)) return;
      if (holdTimer != null) {
        cancelHold();
        report('short');
      } else release('alt');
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
