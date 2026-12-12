import { randomUUID } from 'node:crypto';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { publicProgress, validId } from '../convex/public.js';

export const newAdventureId = randomUUID;
/** @type {import('convex/server').FunctionReference<'mutation'>} */
const save = makeFunctionReference('progress:save');
/** @type {import('convex/server').FunctionReference<'query'>} */
const load = makeFunctionReference('progress:load');

function configuredClient(url) {
  if (!url) return null;
  try {
    return new ConvexHttpClient(url, {
      logger: false,
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(3000) }),
    });
  } catch {
    return null;
  }
}

export function createProgressStore(client = configuredClient(process.env.CONVEX_URL)) {
  const local = new Map();

  async function saveProgress(value) {
    const progress = publicProgress(value);
    if (!progress) return false;
    local.set(progress.id, progress);
    try {
      return await client?.mutation(save, progress, { skipQueue: true }) === true;
    } catch {
      return false;
    }
  }

  async function loadProgress(id) {
    if (!validId(id)) return null;
    if (local.has(id)) return publicProgress(local.get(id));
    try {
      const progress = publicProgress(await client?.query(load, { id }));
      return progress?.id === id ? progress : null;
    } catch {
      return null;
    }
  }

  return { saveProgress, loadProgress };
}

export const { saveProgress, loadProgress } = createProgressStore();
