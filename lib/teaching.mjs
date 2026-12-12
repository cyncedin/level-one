// The model can select a diagnosis, but cannot write arbitrary text into the HUD.
// Keep these separate from evidence, NPC lines and the server's success decision.
const unclear = 'Mali still thinks you might cover the shift. Make your decision clear so she can plan.';
const accepted = 'Mali heard an offer to help. Tell her whether she needs to find someone else.';
const needs = 'Mali’s priorities are still unclear. Ask what matters to her before making an offer.';
const terms = 'Mali needs to weigh the whole offer. Connect your price and pickup plan to what she told you.';
const rate = 'A percentage is a share of the price, not a baht amount. Find that share of the original price first.';
const addition = 'Adding the saving raises the price. Take the saving off the original price instead.';
const division = 'Dividing by the percentage does not find the saving. Multiply the price by the rate as a decimal.';
const reversed = 'The saving and the amount due are different parts of the price. Check which part comes off.';
const balance = 'The discount tells you how much comes off. Show what remains after you subtract it.';
const guess = 'A price alone leaves the saving unclear. Show how you found the discount from the original price.';
const cause = 'Mali can hear what happens but not why. Connect the cause to the result in one step.';
const example = 'The idea is still abstract for Mali. Show how it works in a familiar example.';
const plain = 'Mali needs a simpler starting point. Explain the key term in everyday words.';
const reasoning = 'Mali cannot follow the calculation yet. Explain what each quantity represents.';
const action = 'Mali is unsure what to do next. Make one concrete request or decision.';

export function feedbackOptions(kind, mechanic) {
  if (kind === 'boundary') return [unclear, accepted];
  if (kind === 'negotiation') return [needs, terms];
  if (kind === 'percentage') return [rate, addition, division, reversed, balance, guess];
  if (mechanic === 'explain') return [cause, example, plain];
  if (mechanic === 'solve') return [reasoning];
  return [action, needs];
}

export function boundaryRetry(text, suggested) {
  if (/\b(?:maybe|perhaps|might|vielleicht)\b/i.test(text)) return unclear;
  if (/\b(?:no problem|kein problem|sure|i can (?:watch|cover|help))\b/i.test(text)) return accepted;
  return suggested === accepted ? accepted : unclear;
}

function discountRetry(text, suggested) {
  if (/(?:[÷/]|divide(?:d)? by)\s*25\b/i.test(text)) return division;
  if (/\b(?:add|plus)\b|\+/i.test(text)) return addition;
  if (/(?:[-−]|\b(?:minus|subtract|take off)\b)\s*25\b|\b25 baht\b/i.test(text)) return rate;
  if (/^\s*(?:pay\s+)?\d+(?:\s*baht)?[.!]?\s*$/i.test(text)) return guess;
  if (suggested) return suggested;
  if (/\b(?:off|save)\b/i.test(text) && /\b(?:pay|owe|due)\b/i.test(text)) return reversed;
  if (/\b(?:off|save|saving|quarter|of)\b|[×*/÷]/i.test(text)) return balance;
  return guess;
}

export function teachingFeedback({ adventure, history, proposal, verdict }) {
  const current = history.at(-1);
  if (current?.speaker !== 'player' || !current.text.trim()) return '';
  const { text } = current;
  const { mechanic } = adventure;
  const lesson = adventure.learning?.steps?.[0];
  const focus = [adventure.cards[0].objective, adventure.opening?.text, lesson?.skill, lesson?.principle].join(' ');
  const boundary = mechanic === 'roleplay' && /\b(?:shift|declin\w*|refus\w*|boundar\w*|say(?:ing)? no|watch (?:my |the )?stall)\b/i.test(focus);
  const negotiation = mechanic === 'roleplay' && /\b(?:negotiat\w*|bargain\w*|pickup|pick up|make an offer|haggl\w*)\b/i.test(focus);
  const discount = mechanic === 'solve' && /discount|%\s*off|sale price/i.test(focus);

  // The result card displays the original quote. Never repeat untrusted text here.
  const quote = verdict.quote;
  if (verdict.complete === true && typeof quote === 'string' && quote.trim() && text.includes(quote)) {
    if (boundary) return 'Your clear refusal let Mali know she needed to call her sister for cover.';
    if (negotiation) return 'Your offer matched the pickup plan to Mali’s needs, so she could agree on a price.';
    if (discount) return 'You distinguished the saving from the amount due, so Mali knows what to charge.';
    if (mechanic === 'explain') {
      if (/\b(?:for example|like|imagine)\b/i.test(quote)) return 'Your example gave Mali a familiar way to picture the idea.';
      if (!/\b(?:because|so|causes?|makes?|melting|leads? to)\b/i.test(quote)) {
        return 'Your explanation gave Mali a way to describe the idea in her own words.';
      }
      return 'You connected the cause to the result, so Mali can explain why it happens.';
    }
    if (mechanic === 'solve') return 'Your reasoning showed Mali how to check the result for herself.';
    return 'Your specific response gave Mali enough information to decide what to do next.';
  }

  if (boundary) return boundaryRetry(text, proposal.feedback);
  if (negotiation) return verdict.discovered ? terms : needs;
  const options = feedbackOptions(discount ? 'percentage' : 'general', mechanic);
  const suggested = options.includes(proposal.feedback) ? proposal.feedback : undefined;
  if (discount) return discountRetry(text, suggested);
  if (suggested) return suggested;
  if (mechanic === 'explain') {
    if (/\b(?:because|so|causes?)\b/i.test(text) || /\bexample\b/i.test(lesson?.principle)) return example;
    if (/everyday|plain language/i.test(lesson?.principle)) return plain;
  }
  return options[0];
}
