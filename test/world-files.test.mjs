import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createWorldFileServer } from '../lib/world-files.mjs';
import { buildWorld, smoke } from '../scripts/build-3d.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'world-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  async function put(path, value) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, value);
  }
  const serve = createWorldFileServer(root, join(root, 'private'));
  const server = createServer(async (req, res) => {
    if (!await serve(req, res)) res.writeHead(404).end('fallthrough');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  // Preserve raw traversal attempts that fetch would normalise.
  function get(path, method = 'GET', headers = {}) {
    return new Promise((resolve, reject) => {
      request({ host: '127.0.0.1', port: server.address().port, path, method, headers }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      }).on('error', reject).end();
    });
  }
  return { root, put, get };
}

test('Three.js and its loader and decoder run from a standalone ES module', smoke);

test('only startup tolerates an absent entry, and failed builds clear stale output', async t => {
  const { root, put, get } = await fixture(t);
  await buildWorld(root, true);
  await assert.rejects(buildWorld(root), /world.js/);
  await put('src3d/world.js', "import './world.css'; export function mountWorld() {}");
  await put('src3d/world.css', '.lesson { color: green }');
  await buildWorld(root);
  for (const [ext, type, content] of [
    ['js', 'text/javascript', /export\s*\{\s*mountWorld/], ['css', 'text/css', /\.lesson/],
  ]) {
    const path = '/build/world.' + ext;
    const { status, headers, body } = await get(path);
    assert.equal(status, 200);
    assert.equal(headers['content-type'].split(';')[0], type);
    assert.match(body, content);
    assert.equal(body, await readFile(join(root, path), 'utf8'));
    const head = await get(path, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.headers['content-length'], String(Buffer.byteLength(body)));
    assert.equal(head.body, '');
  }
  for (const entry of ['export function mountWorld() {}', "import './world.css';", 'export {']) {
    await put('src3d/world.js', entry);
    await assert.rejects(buildWorld(root, true));
    for (const ext of ['js', 'css']) assert.equal((await get('/build/world.' + ext)).status, 404);
  }
});

test('individual district models prefer staged stall and lantern only', async t => {
  const { put, get, root } = await fixture(t);
  for (const name of ['palm', 'fern', 'stall', 'lamp', 'ramen']) {
    const path = '/assets/district/' + name + '.glb';
    assert.equal((await get(path)).status, 404);
    await put('private/travel-assets/' + name + '.glb', name);
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.equal(response.body, name);
    assert.equal(response.headers['content-type'], 'model/gltf-binary');
    assert.equal(response.headers['cache-control'], 'no-store');
    const model = { stall: 'market-stall', lamp: 'lantern' }[name] ?? name;
    await put(`private/higgsfield/${model}/${model}.glb`, 'new ' + name);
    assert.equal((await get(path)).body, model === name ? name : 'new ' + name);
    assert.equal((await get(path, 'HEAD')).body, '');
  }
  const palm = '/assets/district/palm.glb';
  for (const headers of [{ origin: 'https://example.org' }, { host: 'example.org' },
    { referer: 'https://example.org/' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await get(palm, 'GET', headers)).status, 404);
  }
  await symlink(join(root, 'private'), join(root, 'build'));
  await put('private/world.js', 'secret');
  assert.equal((await get('/build/world.js')).status, 404);
});

test('only named actors are served and unrelated requests fall through untouched', async t => {
  const { put, get, root } = await fixture(t);
  const actors = '/assets/district/actors/';
  for (const name of ['player', 'mali', 'barista', 'other']) {
    await put(actors + name + '.glb', name);
    if (name !== 'other') assert.equal((await get(actors + name + '.glb')).body, name);
  }
  await put('private/travel-assets/manifest.json', 'secret');
  await symlink(join(root, 'private/travel-assets/manifest.json'), join(root, 'private/travel-assets/fern.glb'));
  assert.equal((await get('/assets/district/fern.glb')).status, 404);
  for (const path of [
    '/build/', '/build/world.js.map', '/build/../package.json', '/node_modules/three/build/three.module.js',
    '/assets/district/', '/assets/district/manifest.json', '/assets/district/../district/palm.glb',
    '/assets/district/%2e%2e%2fmanifest.json', '/private/travel-assets/manifest.json',
    '/assets/cafe/cafe-pair.glb', '/assets/cafe/cup.glb', actors, actors + 'other.glb',
    actors + 'player.glb?raw', actors + '../actors/player.glb', actors + 'player.glb/manifest.json',
  ]) assert.equal((await get(path)).body, 'fallthrough', path);
  assert.equal((await get(actors + 'player.glb', 'POST')).body, 'fallthrough');
});
