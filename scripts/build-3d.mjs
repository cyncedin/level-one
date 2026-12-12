import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

/** @satisfies {import('esbuild').BuildOptions} */
const options = {
  bundle: true, platform: 'browser', format: 'esm', target: 'es2022',
  write: false, metafile: true, logLevel: 'silent',
};

export async function smoke() {
  const { outputFiles } = await build({
    ...options,
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `
        import { Scene } from 'three';
        import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
        import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
        await MeshoptDecoder.ready;
        new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        new Scene();
      `,
    },
  });
  const code = Buffer.from(outputFiles[0].contents).toString('base64');
  await import('data:text/javascript;base64,' + code);
  console.log('3D smoke passed in memory (Three.js, GLTFLoader, MeshoptDecoder).');
}

export async function buildWorld(root, optional = false) {
  const js = join(root, 'build/world.js');
  const css = join(root, 'build/world.css');
  const entry = join(root, 'src3d/world.js');
  // A failed rebuild must never leave yesterday's scene available.
  await Promise.all([js, css].map(file => rm(file, { force: true })));
  if (optional && !existsSync(entry)) {
    console.warn('No src3d/world.js yet. Starting without a 3D bundle.');
    return;
  }

  const { outputFiles, metafile } = await build({
    ...options, absWorkingDir: root, entryPoints: [entry], outfile: js,
  });
  const module = metafile.outputs['build/world.js'];
  if (!module.exports.includes('mountWorld') || !module.cssBundle ||
      outputFiles.length !== 2 || !outputFiles.some(file => file.path === css && file.text.trim())) {
    throw new Error('src3d/world.js must export mountWorld and import the world styles.');
  }
  if (Object.values(metafile.outputs).some(output => output.imports.length)) {
    throw new Error('The world bundle must be self-contained.');
  }
  await mkdir(join(root, 'build'), { recursive: true });
  for (const file of outputFiles) await writeFile(file.path, file.contents);
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === '--smoke') await smoke();
  else await buildWorld(resolve(import.meta.dirname, '..'), process.argv[2] === '--if-present');
}
