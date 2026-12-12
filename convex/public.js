const places = /** @type {const} */ (['market', 'cafe', 'temple']);
const nonblank = value => typeof value === 'string' && value.trim().length > 0;

// The game server mints the bearer ID. Accept UUIDs and URL-safe random tokens.
export function validId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{22,128}$/.test(id);
}

export function publicProgress(value) {
  const { id, title, cards, completed } = value ?? {};
  if (!validId(id) || !nonblank(title) ||
      !Array.isArray(completed) || completed.length !== 1 || completed[0] !== 'market' ||
      !Array.isArray(cards) || cards.length !== places.length) return null;

  const clean = [];
  for (const [index, place] of places.entries()) {
    const card = cards[index];
    if (card?.place !== place || !nonblank(card.title) || !nonblank(card.objective)) return null;
    clean.push({ place, title: card.title, objective: card.objective });
  }
  return { id, title, cards: clean, completed: [/** @type {const} */ ('market')] };
}
