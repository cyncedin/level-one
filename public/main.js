import { mountAdventure } from './adventure.js';
import { createApi } from './api.js';
import { cup } from './cup.js';
import { createVoice } from './voice.js';

const resumeKey = 'level-one.resume';
// Match the progress store's UUID and URL-safe token format.
const resumable = id => typeof id === 'string' && /^[A-Za-z0-9_-]{22,128}$/.test(id);

export function mountBrowser(doc, showClassicMap) {
  const win = doc.defaultView;
  const root = doc.getElementById('adventure');
  const classic = doc.getElementById('classic');
  const notice = doc.getElementById('notice');
  let unmount, classicMode;

  function resumeId() {
    try {
      const id = win.localStorage.getItem(resumeKey);
      if (resumable(id)) return id;
      if (id != null) forget();
    } catch { /* Storage may be disabled. Playing still works. */ }
  }

  function forget() {
    try { win.localStorage.removeItem(resumeKey); } catch { /* No storage access. */ }
  }

  const api = createApi({
    fetch: win.fetch.bind(win),
    onSaved(id) {
      if (resumable(id)) {
        try {
          win.localStorage.setItem(resumeKey, id);
          return;
        } catch { /* Keep the completed map visible. */ }
      }
      notice.textContent = 'This browser can’t restore your route after a refresh.';
    },
    onExpired(id) {
      if (resumeId() === id) forget();
      unmount();
      notice.textContent = 'Your saved route is no longer available. Choose a new goal.';
      startAdventure();
    },
  });

  function startAdventure(id) {
    const voice = createVoice(api);
    if (!win.navigator.mediaDevices?.getUserMedia || !win.MediaRecorder?.isTypeSupported?.('audio/webm')) {
      voice.bind = button => {
        button.disabled = true;
        button.textContent = 'Mic unavailable';
        button.removeAttribute('aria-keyshortcuts');
        return () => {};
      };
    }
    unmount = mountAdventure(root, {
      api, voice, cup, resumeId: id,
      onReset() {
        api.cancel();
        forget();
        notice.textContent = '';
      },
      onClassic() {
        win.location.hash = 'classic';
        render();
      },
    });
  }

  function leave() {
    unmount?.();
    unmount = undefined;
    api.cancel();
    showClassicMap();
    notice.textContent = '';
    classicMode = undefined;
  }

  function render() {
    const next = win.location.hash === '#classic';
    if (next === classicMode) return;
    leave();
    classicMode = next;
    root.hidden = next;
    classic.hidden = !next;
    doc.documentElement.lang = next ? 'de' : 'en';
    if (next) doc.getElementById('start').focus({ preventScroll: true });
    else startAdventure(resumeId());
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  root.addEventListener('submit', () => { notice.textContent = ''; }, { signal });
  // Keep Space activation on focused controls out of the global push-to-talk shortcut.
  root.addEventListener('keydown', event => {
    if ((event.code === 'Space' || event.key === ' ') && event.target.closest('button:not(.adv-mic), a, summary')) {
      event.stopPropagation();
    }
  }, { signal });
  win.addEventListener('hashchange', render, { signal });
  win.addEventListener('pagehide', leave, { signal });
  win.addEventListener('pageshow', render, { signal });
  render();
  return () => {
    listeners.abort();
    leave();
  };
}
