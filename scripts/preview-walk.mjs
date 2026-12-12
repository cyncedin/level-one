// node scripts/preview-walk.mjs > node_modules/level-one-walk.html
// Open the file directly. No server, models or services are needed.
import { build } from 'esbuild';

function preview(createWalk) {
  const canvas = document.querySelector('canvas');
  const goal = document.querySelector('#goal');
  const prompt = document.querySelector('#prompt');
  const focus = document.querySelector('#focus');
  const visits = document.querySelector('#visits');
  const win = /** @type {HTMLButtonElement} */ (document.querySelector('#win'));
  const names = { mali: 'Mali', barista: 'the barista' };
  let count = 0;
  const walk = createWalk({
    canvas,
    onPrompt(id) {
      prompt.textContent = id ? 'E  ·  Talk to ' + names[id] : '';
    },
    onFocus(id) {
      visits.textContent = String(++count);
      focus.textContent = 'Talking to ' + names[id] + '  ·  Esc to leave';
      win.hidden = id !== 'mali';
      walk.setActorState(id, 'speak');
    },
    onLeave() {
      focus.textContent = '';
      win.hidden = true;
    },
  });
  win.onclick = () => {
    walk.setMarketComplete(true);
    goal.textContent = 'Follow the gold arrows to the café';
    win.hidden = true;
  };
  return walk;
}

export async function previewHtml() {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `import { createWalk } from '../src3d/walk.js';
        import '../src3d/walk.css';
        window.walk = (${preview})(createWalk);`,
    },
    bundle: true, minify: true, write: false, outfile: 'preview.js', target: 'es2022',
  });
  const content = ext => outputFiles.find(file => file.path.endsWith(ext)).text;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Level One · Walk preview</title>
<style>${content('.css')}</style>
<body class="walk-preview">
  <canvas aria-label="Chiang Mai night market"></canvas>
  <header><small>Walk preview · Simulated talks · Visits <span id="visits">0</span></small>
    <strong id="goal">Find Mali at the red market stall</strong></header>
  <aside aria-live="polite">
    <output id="prompt"></output><output id="focus"></output>
    <button id="win" hidden>Simulate market win</button>
  </aside>
  <footer>WASD or arrows to walk · Drag to look</footer>
  <script>${content('.js')}</script>
</body></html>\n`;
}

if (process.argv[1] === import.meta.filename) process.stdout.write(await previewHtml());
