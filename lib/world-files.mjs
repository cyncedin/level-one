import { constants } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const types = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
};

// Match the server's café-pair policy for files outside the checkout.
function localRequest(req) {
  const { host, origin, referer, 'sec-fetch-site': site } = req.headers;
  const port = req.socket.localPort === 80 ? '' : ':' + req.socket.localPort;
  const expected = 'http://' + host;
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    && req.headersDistinct.host?.length === 1
    && ['127.0.0.1', 'localhost', '[::1]'].some(name => host === name + port)
    && (origin === undefined || origin === expected)
    && (referer === undefined || URL.parse(referer)?.origin === expected)
    && (site === undefined || site === 'same-origin');
}

export function createWorldFileServer(root, local) {
  const files = new Map();
  for (const path of [
    '/build/world.js', '/build/world.css',
    '/assets/district/actors/player.glb', '/assets/district/actors/mali.glb',
    '/assets/district/actors/barista.glb',
  ]) files.set(path, [join(root, path)]);

  const models = new Map();
  for (const name of ['palm', 'fern', 'stall', 'lamp', 'ramen']) {
    const paths = [join(local, 'travel-assets', name + '.glb')];
    const staged = { stall: 'market-stall', lamp: 'lantern' }[name];
    if (staged) paths.unshift(join(local, 'higgsfield', staged, staged + '.glb'));
    models.set('/assets/district/' + name + '.glb', paths);
  }

  return async function serveWorldFile(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const paths = files.get(req.url) ?? models.get(req.url);
    if (!paths) return false;

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (!models.has(req.url) || localRequest(req)) {
      for (const path of paths) {
        let data;
        try {
          if (await realpath(path) !== path) continue;
          data = await readFile(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
        } catch {
          continue;
        }
        res.writeHead(200, { 'Content-Type': types[extname(path)], 'Content-Length': data.length });
        res.end(req.method === 'HEAD' ? undefined : data);
        return true;
      }
    }
    res.writeHead(404);
    res.end();
    return true;
  };
}

export const serveWorldFile = createWorldFileServer(
  resolve(import.meta.dirname, '..'), join(homedir(), '.local/share/level-one'),
);
