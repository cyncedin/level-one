import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import Exa from 'exa-js';
import { speak, transcribe } from './audio.mjs';
import { respond } from './dialogue.mjs';
import { createGame } from './game.mjs';
import { generateJSON as grok } from './grok.mjs';
import { planAdventure } from './planner.mjs';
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

// Allowlisted fields can still contain a verbatim copy of the private rubric.
function checkCopy(criterion, fields) {
  const words = text => ' ' + text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const privateText = words(criterion);
  if (fields.some(text => words(text).includes(privateText))) throw new Error('Private output');
}

async function plan(input) {
  const result = await planAdventure(input);
  const { adventure, privateBrief: { criterion, guided, stretch } } = result;
  checkCopy(criterion, [
    adventure.title, adventure.opening.text,
    ...[...adventure.cards, guided, stretch].flatMap(card => [card.title, card.objective]),
    ...adventure.sources.flatMap(source => [source.title, source.url]),
  ]);
  return result;
}

async function dialogue(input) {
  const proposal = await respond(input);
  checkCopy(input.brief.criterion, [proposal.reply, proposal.winReply, proposal.effect]);
  return proposal;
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
  generateJSON = process.env.XAI_API_KEY?.trim() ? grok : null,
  convex = undefined, exec = execFile, speechRequest = fetch,
} = {}) {
  // Without a generator the game skips research and uses its built-in sample.
  const game = createGame({
    exa, generateJSON, planAdventure: generateJSON && plan, respond: dialogue,
    ...createProgressStore(convex),
  });
  function audioExec(command, args, options, done) {
    // whisper.cpp 1.9.5 treats stdin "-" as an output filename and suppresses
    // stdout. Override the stem without enabling any file output.
    if (command === 'whisper-cli') args = [...args, '-of', devNull];
    return exec(command, args, options, done);
  }
  const voice = {
    ELEVENLABS_BARISTA_VOICE_ID: process.env.ELEVENLABS_BARISTA_VOICE_ID,
    ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    ELEVENLABS_VOICE_ID: process.env.ELEVENLABS_VOICE_ID?.trim() || 'EXAVITQu4vr4xnSDxMaL', // Sarah, English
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
