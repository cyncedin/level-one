import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';

const maxBytes = 2 * 1024 * 1024;
const wavHeader = 44;
const maxWav = wavHeader + 12 * 16000 * 2;

function failure(status = 503, code = 'audio_unavailable') {
  return Object.assign(new Error(code), { status, code });
}

function timing(event, start) {
  console.info(event, Math.round(performance.now() - start));
}

function run(exec, command, args, input, maxBuffer, signal) {
  return new Promise((resolve, reject) => {
    const child = exec(command, args, {
      encoding: 'buffer', maxBuffer, signal, killSignal: 'SIGKILL',
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    }, (error, output) => {
      if (signal?.aborted) return reject(signal.reason);
      if (!error) return resolve(output);
      if (command === 'ffmpeg') {
        if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(failure(413, 'audio_too_large'));
        if (typeof error.code === 'number') return reject(failure(400, 'invalid_audio'));
      }
      reject(failure());
    });
    // A failed decoder can close its pipe before the write finishes.
    child.stdin.on('error', () => child.kill('SIGKILL'));
    child.stdin.end(input);
  });
}

function cleanTranscript(output) {
  const text = output.toString().trim();
  return /^\[BLANK_AUDIO\]$/i.test(text) ? '' : text;
}

// Send only the decoded samples. Omitting language_code enables autodetection.
async function scribeTranscript(wav, key, request, signal) {
  const body = new FormData();
  body.set('model_id', 'scribe_v2');
  body.set('file_format', 'pcm_s16le_16');
  body.set('file', new Blob([wav.subarray(wavHeader)]), 'voice.pcm');
  body.set('tag_audio_events', 'false');
  body.set('timestamps_granularity', 'none');
  const timeout = AbortSignal.timeout(1000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await request('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST', body, redirect: 'error', cache: 'no-store', signal: deadline,
      headers: { 'xi-api-key': key },
    });
    if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type'))) {
      void response.body?.cancel().catch(() => {});
      return '';
    }
    const { text } = await response.json();
    deadline.throwIfAborted();
    if (typeof text === 'string' && text.length <= 16384) return cleanTranscript(text);
  } catch {
    // Only a caller cancellation should stop the turn. Provider failures fall back locally.
    signal?.throwIfAborted();
  }
  return '';
}

async function whisperConfig(env) {
  const model = env.WHISPER_MODEL_PATH?.trim();
  const port = env.WHISPER_SERVER_PORT?.trim();
  if (port) {
    if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw failure();
  } else if (!model || !(await stat(model).catch(() => null))?.isFile()) throw failure();
  return { model, port };
}

// A resident whisper.cpp model avoids loading the weights for every turn.
// Accept only a port and refuse redirects so the clip stays on this computer.
async function warmTranscript(wav, port, request, signal) {
  const body = new FormData();
  body.set('file', new Blob([wav], { type: 'audio/wav' }), 'voice.wav');
  body.set('language', 'en');
  body.set('response_format', 'json');
  const timeout = AbortSignal.timeout(3000);
  try {
    const response = await request('http://127.0.0.1:' + port + '/inference', {
      method: 'POST', body, redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw failure();
    }
    const { text } = await response.json();
    if (typeof text !== 'string' || text.length > 16384) throw failure();
    return text;
  } catch {
    signal?.throwIfAborted();
    throw failure();
  }
}

/** @param {{bytes: Uint8Array, signal?: AbortSignal}} input
 *  @param {{exec?: (...args: Parameters<typeof execFile>) => ReturnType<typeof execFile>, env?: NodeJS.ProcessEnv, request?: typeof fetch}} [options] */
export async function transcribe({ bytes, signal }, { exec = execFile, env = process.env, request = fetch } = {}) {
  const start = performance.now();
  signal?.throwIfAborted();
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw failure(400, 'invalid_audio');
  if (bytes.length > maxBytes) throw failure(413, 'audio_too_large');
  const localOnly = env.STT_PROVIDER?.trim().toLowerCase() === 'whisper';
  const key = localOnly ? '' : env.ELEVENLABS_API_KEY?.trim();
  const local = key ? undefined : await whisperConfig(env);
  signal?.throwIfAborted();

  const wav = await run(exec, 'ffmpeg', [
    '-nostdin', '-loglevel', 'quiet', '-protocol_whitelist', 'pipe', '-f', 'webm', '-i', 'pipe:0',
    '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le',
    '-fflags', '+bitexact', '-f', 'wav', 'pipe:1',
  ], bytes, maxWav, signal);
  // The bitexact PCM muxer omits metadata. Finalize the unknown pipe lengths in memory.
  if (wav.length <= wavHeader || wav.toString('ascii', 36, 40) !== 'data') throw failure(400, 'invalid_audio');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - wavHeader, 40);
  signal?.throwIfAborted();
  let text = key ? await scribeTranscript(wav, key, request, signal) : '';
  signal?.throwIfAborted();
  if (!text) {
    const { model, port } = local ?? await whisperConfig(env);
    signal?.throwIfAborted();
    const output = port ? await warmTranscript(wav, port, request, signal) : await run(exec, 'whisper-cli', [
      '-m', model, '-l', 'en', '-nt', '-np', '-sns', '-f', '-',
    ], wav, 16384, signal);
    text = cleanTranscript(output);
  }
  signal?.throwIfAborted();
  timing('transcript_ms', start);
  return { text };
}

// The caller must resolve (id, lineId) to a server-issued line before calling.
export async function speak({ text, signal, speaker }, { request = fetch, env = process.env } = {}) {
  const start = performance.now();
  signal?.throwIfAborted();
  const key = env.ELEVENLABS_API_KEY?.trim();
  const barista = speaker === 'barista' && env.ELEVENLABS_BARISTA_VOICE_ID?.trim();
  const voice = barista || env.ELEVENLABS_VOICE_ID?.trim();
  if (!key || !voice) throw failure();
  if (typeof text !== 'string' || !text.trim()) throw failure(400, 'invalid_line');

  const url = 'https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voice) +
    '/stream?output_format=mp3_44100_128';
  let upstream;
  try {
    upstream = await request(url, {
      method: 'POST', signal, redirect: 'error',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      // The fallback badge stays in the caption. The barista speaks the line itself.
      body: JSON.stringify({
        text: speaker === 'barista' ? text.replace(/^\[Sample\] /, '') : text,
        model_id: 'eleven_flash_v2_5',
      }),
    });
  } catch {
    signal?.throwIfAborted();
    throw failure();
  }
  if (!upstream.ok || !upstream.body || !/^audio\/mpeg(?:;|$)/i.test(upstream.headers.get('content-type'))) {
    await upstream.body?.cancel().catch(() => {});
    throw failure();
  }

  const reader = upstream.body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  const cleanup = () => signal?.removeEventListener('abort', abort);
  let abort;
  let first = true;
  const body = new ReadableStream({
    start(controller) {
      abort = () => {
        controller.error(signal.reason);
        void cancel();
      };
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (signal?.aborted) return;
        if (done) {
          cleanup();
          if (first) controller.error(failure());
          else controller.close();
          return;
        }
        if (!value.length) return;
        if (first) timing('first_audio_byte_ms', start);
        first = false;
        controller.enqueue(value);
      } catch {
        cleanup();
        controller.error(failure());
      }
    },
    cancel() {
      cleanup();
      return cancel();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}
