import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import Exa from 'exa-js';
import { speak, transcribe } from './audio.mjs';
import { createGame } from './game.mjs';
import { generateJSON as grok } from './grok.mjs';
import { createProgressStore } from './progress.mjs';

function createExa() {
  const key = process.env.EXA_API_KEY?.trim();
  if (!key) return null;
  try {
    return new Exa(key, { timeout: 20_000, warnings: 'silent' });
  } catch {
    return null;
  }
}

function timed(event, run) {
  return async (...args) => {
    const start = performance.now();
    try {
      return await run(...args);
    } finally {
      console.info(event, Math.round(performance.now() - start));
    }
  };
}

export function createServices({
  exa = createExa(),
  generateJSON = undefined,
  convex = undefined, exec = execFile, speechRequest = fetch,
} = {}) {
  // An injected generator serves both roles. Explicit null keeps the game offline.
  const live = generateJSON === undefined && process.env.XAI_API_KEY?.trim();
  const game = createGame({
    exa, generatePlanJSON: live ? grok : generateJSON,
    generateJSON: live ? request => grok(request, 'dialogue') : generateJSON,
    ...createProgressStore(convex),
  });
  function audioExec(command, args, options, done) {
    // whisper.cpp 1.9.5 treats stdin "-" as an output filename and suppresses
    // stdout. Override the stem without enabling any file output.
    if (command === 'whisper-cli') args = [...args, '-of', devNull];
    return exec(command, args, options, done);
  }
  const mali = process.env.ELEVENLABS_VOICE_ID?.trim() || 'EXAVITQu4vr4xnSDxMaL'; // Sarah
  const barista = process.env.ELEVENLABS_BARISTA_VOICE_ID?.trim();
  const brian = 'nPczCjzI2devNBz1zQrb';
  const chris = 'iP95p4xoKVk53GoZ742B';
  const voice = {
    ELEVENLABS_BARISTA_VOICE_ID: barista && barista !== mali ? barista : mali === brian ? chris : brian,
    ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    ELEVENLABS_VOICE_ID: mali,
  };
  return {
    exa,
    game: {
      ...game,
      create: timed('adventure_ms', game.create),
      cafe: timed('cafe_ms', game.cafe),
      turn: timed('turn_ms', game.turn),
      hint: timed('hint_ms', game.hint),
      progress: timed('progress_ms', game.progress),
    },
    transcribe: input => transcribe(input, { exec: audioExec }),
    speak: input => speak(input, { env: voice, request: speechRequest }),
  };
}
