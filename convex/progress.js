import { mutationGeneric, queryGeneric } from 'convex/server';
import { v } from 'convex/values';
import { fields } from './schema.js';
import { publicProgress, validId } from './public.js';

function find(db, id) {
  return db.query('progress').withIndex('by_adventure_id', q => q.eq('id', id)).unique();
}

export async function record({ db }, args) {
  const progress = publicProgress(args);
  if (!progress) return false;
  // The indexed read and insert run in one serializable Convex transaction.
  const existing = await find(db, progress.id);
  if (!existing) await db.insert('progress', progress);
  else if (JSON.stringify(publicProgress(existing)) !== JSON.stringify(progress)) {
    await db.replace(existing._id, progress);
  }
  return true;
}

export async function resume({ db }, { id }) {
  return validId(id) ? publicProgress(await find(db, id)) : null;
}

export const save = mutationGeneric({ args: fields, returns: v.boolean(), handler: record });
export const load = queryGeneric({
  args: { id: v.string() },
  returns: v.union(v.object(fields), v.null()),
  handler: resume,
});
