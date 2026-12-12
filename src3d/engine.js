import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';

const maxStep = 0.05;
const maxPixelRatio = 2;

// Three r183 shares this lighting texture across materials. Its dispose
// listener retains the renderer, even if the district later removes every mesh.
function findLightingTexture(renderer, scene) {
  if (!renderer.info.memory.textures) return;
  const lists = renderer.renderLists.get(scene, 0);
  for (const list of [lists.opaque, lists.transmissive, lists.transparent]) {
    for (const { material } of list) {
      const texture = renderer.properties.get(material).uniforms?.dfgLUT?.value;
      if (texture) return texture;
    }
  }
}

// Components can unmount first. Release what is still attached, including
// resources shared by several meshes, before dropping the renderer's caches.
function releaseResources(scene, lightingTexture) {
  const resources = new Set();
  function texture(value) {
    if (value?.isTexture) resources.add(value);
  }
  function material(value) {
    if (!value || resources.has(value)) return;
    resources.add(value);
    Object.values(value).forEach(texture);
    for (const { value: uniform } of Object.values(value.uniforms ?? {})) {
      if (Array.isArray(uniform)) uniform.forEach(texture);
      else texture(uniform);
    }
  }

  texture(lightingTexture);
  texture(scene.background);
  texture(scene.environment);
  material(scene.overrideMaterial);
  scene.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.skeleton) resources.add(object.skeleton);
    if (object.isInstancedMesh || object.isLight) resources.add(object);
    if (Array.isArray(object.material)) object.material.forEach(material);
    else material(object.material);
  });
  for (const resource of resources) resource.dispose();
}

export function createEngine(canvas, Renderer = WebGLRenderer) {
  const context = canvas.getContext('webgl2', { antialias: true });
  if (!context || context.isContextLost()) throw new Error('WebGL2 is unavailable');

  // A canvas texture (e.g. the café sign) can leave these set across restarts.
  // WebGL2 forbids both flags when Three initializes its 3D textures.
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const renderer = new Renderer({ canvas, context });
  renderer.shadowMap.enabled = true;
  const scene = new Scene();
  const camera = new PerspectiveCamera(62, 1, 0.05, 100);
  camera.position.set(0, 2.85, 11.6);
  camera.lookAt(0, 1.12, 8);

  const listeners = new AbortController();
  const { signal } = listeners;
  const pixelRatio = () => Math.min(win.devicePixelRatio || 1, maxPixelRatio);
  let frame, request = null, previous = null;
  let width, height, ratio, lightingTexture;

  function syncLoop() {
    if (!frame || !width || !height || doc.hidden || context.isContextLost()) {
      if (request !== null) win.cancelAnimationFrame(request);
      request = previous = null;
    } else if (request === null) {
      request = win.requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    request = null;
    // Changing displays can change density without a layout or resize event.
    if (ratio !== pixelRatio()) resize();
    if (!frame || !width || !height) return;
    const dt = previous === null ? 0 : Math.min(maxStep, Math.max(0, (now - previous) / 1000));
    previous = now;
    frame(dt);
    // The world may reset itself inside the update.
    if (signal.aborted) return;
    renderer.render(scene, camera);
    lightingTexture ??= findLightingTexture(renderer, scene);
    syncLoop();
  }

  function resize() {
    if (signal.aborted) return;
    const scale = pixelRatio();
    if (width === canvas.clientWidth && height === canvas.clientHeight && ratio === scale) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    ratio = scale;
    if (width && height) {
      renderer.setDrawingBufferSize(width, height, ratio);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    syncLoop();
  }

  const observer = win.ResizeObserver && new win.ResizeObserver(resize);
  observer?.observe(canvas);
  win.addEventListener('resize', resize, { signal });
  doc.addEventListener('visibilitychange', syncLoop, { signal });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    syncLoop();
    // Drop the old context's disposal listeners while its handles are invalid.
    // Keep the scene intact so Three can upload it again on restoration.
    releaseResources(scene, lightingTexture);
    lightingTexture = null;
  }, { signal });
  canvas.addEventListener('webglcontextrestored', syncLoop, { signal });
  resize();

  function start(update) {
    if (signal.aborted) return;
    frame = update;
    syncLoop();
  }

  function dispose() {
    if (signal.aborted) return;
    listeners.abort();
    observer?.disconnect();
    frame = null;
    syncLoop();
    releaseResources(scene, lightingTexture);
    scene.clear();
    scene.background = scene.environment = scene.overrideMaterial = null;
    renderer.resetState();
    renderer.dispose();
    // The internal shadow pass can leave a program after material disposal.
    for (const program of renderer.info.programs ?? []) program.destroy();
  }

  return { scene, camera, start, dispose };
}
