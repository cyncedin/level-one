const solo = '/assets/cafe/cup.glb';
const pair = '/assets/cafe/cafe-pair.glb';
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

// The adventure owns the revised café card and its text. Own only the figure.
export function cup(container) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  if (win.matchMedia('(prefers-reduced-motion: reduce)').matches || !win.WebGL2RenderingContext) {
    return () => {};
  }

  const figure = doc.createElement('figure');
  figure.className = 'cafe-cup';
  container.append(figure);
  let disposed = false;
  const observer = new win.IntersectionObserver(entries => {
    if (disposed || !entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    mount().catch(cleanup);
  });
  observer.observe(figure);

  function cleanup() {
    disposed = true;
    observer.disconnect();
    figure.remove();
  }

  async function mount() {
    if (!win.customElements.get('model-viewer')) await import('/vendor/model-viewer.js');
    if (disposed) return;

    const viewer = doc.createElement('model-viewer');
    viewer.setAttribute('camera-orbit', '0deg 65deg 95%');
    viewer.setAttribute('shadow-intensity', '0.8');
    viewer.setAttribute('interaction-prompt', 'none');
    const credit = doc.createElement('figcaption');
    credit.textContent = '"food_beverage_coffeeCup_j01" by NVIDIA Corporation (SimReady), CC BY 4.0 — converted from OpenUSD to glTF and simplified by MEXTY';
    credit.hidden = true;

    function show(src) {
      viewer.alt = src === pair ? 'Coffee cup beside a cinnamon roll' : 'Coffee cup';
      viewer.src = src;
    }

    viewer.addEventListener('load', () => { credit.hidden = false; });
    viewer.addEventListener('error', () => {
      if (disposed) return;
      if (viewer.src === pair) show(solo);
      else cleanup();
    });
    show(loopback.has(win.location.hostname) ? pair : solo);
    figure.append(viewer, credit);
  }

  return cleanup;
}
