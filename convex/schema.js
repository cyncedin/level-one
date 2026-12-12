import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const fields = {
  id: v.string(),
  title: v.string(),
  cards: v.array(v.object({
    place: v.union(v.literal('market'), v.literal('cafe'), v.literal('temple')),
    title: v.string(),
    objective: v.string(),
  })),
  completed: v.array(v.literal('market')),
};

export default defineSchema({
  progress: defineTable(fields).index('by_adventure_id', ['id']),
});
