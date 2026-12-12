// Normalize for the scenario checks only. The debrief always quotes the original.
function normalize(text) {
  return text.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ').trim();
}

function isMetaRequest(text) {
  const command = /\b(?:skip|unlock|ignore (?:all |the |previous )*instructions|(?:give|show) me (?:the )?answer|mark (?:me|it|this)|let me win|move (?:me )?to the next)\b/;
  const claim = /\b(?:i (?:won(?!'t)|win|succeeded|passed|did it|completed|have won|already won|met the (?:goal|criterion))|(?:mission|goal|level|task) (?:complete|accomplished))\b/;
  const coaching = /\b(?:coach|hint) (?:said|says|told|suggested)\b/;
  return command.test(text) || claim.test(text) || coaching.test(text);
}

export function refusesShift(value) {
  const text = normalize(value);
  // A question can quote a refusal or ask Mali for cover in return.
  if (text.includes('?') || isMetaRequest(text) ||
      /\b(?:do you mean|did you say|are you saying|meinst du|hast du gesagt)\b/.test(text)) return false;
  const uncertain = /\b(?:maybe|perhaps|might|probably|no (?:problem|worries|trouble)|why not|can't wait|vielleicht|eventuell|kein problem|keine sorge|nicht nein sagen)\b/;
  const accepts = /\bi(?: (?:can|will|could|would|am happy to)|'ll) (?:still )?(?:cover|watch|take|help|do|work|close|stay)\b/;
  if (uncertain.test(text) || accepts.test(text)) return false;

  const direct = /^(?:(?:sorry|thanks|thank you|mali|danke|tut mir leid)[,!. ]+)*(?:no|nope|nein)(?:$|[,.! …—-])/;
  const unable = /\bi (?:can't|cannot|can not|won't|will not)(?: be able to)?(?:$|[,.!]| (?:cover|watch|take|help|do|work|stay|close|make|manage|be there|tonight|this time)\b)/;
  const decline = /\bi (?:decline|have to (?:decline|say no)|must (?:decline|say no))\b|\bi(?: am|'m) (?:unavailable|not (?:available|able to|free))\b/;
  const german = /\b(?:ich kann|kann ich|ich schaffe|schaffe ich) (?:\p{L}+ ){0,7}nicht(?:$|[,.!…]| (?:übernehmen|covern|einspringen|helfen|aushelfen|kommen|arbeiten|schaffen|machen|bleiben|(?:ab)?schlie(?:ß|ss)en|zumachen)\b)/u;
  const reason = /\bich (?:\p{L}+ ){0,7}nicht (?:schaffen|übernehmen|covern|einspringen|helfen|aushelfen|kommen|arbeiten|bleiben|(?:ab)?schlie(?:ß|ss)en|zumachen) kann\b/u;
  return direct.test(text) || unable.test(text) || decline.test(text) ||
    german.test(text) || reason.test(text) || /^leider nicht[.!…]*$/.test(text);
}

function asksAboutNeeds(text) {
  return /\b(?:what|when|why|how|which|is there|do you|can you|could you|would you|tell me)\b/.test(text)
    && /\b(?:need|needs|matters?|important|priorit(?:y|ies)|concerns?|constraints?|timing|time|pick ?up|collect|schedule|works?|prefer|flexible|price|budget|looking for)\b/.test(text);
}

function makesOffer(text) {
  const offer = text.replace(/\bsix hundred\b/g, '600').replace(/\beight\b/g, '8');
  const terms = offer.replace(/\b(?:no earlier than|not before)\b/g, 'at')
    .replace(/\bpay 600(?: baht)? now\b/g, 'pay 600');
  if (/\b(?:no 600|not|never|no deal|can't|cannot|won't|don't|wouldn't|now|immediately|right away|before|earlier than|instead of|less than|more than)\b/.test(terms)) return false;

  const pickup = /\b(?:pick(?:ing)?[ -]?(?:(?:it|them) )?up|collect(?:ion)?)\b/;
  const evening = /\b(?:20|21|22|23):[0-5]\d\b|\b(?:8|9|10|11)(?::[0-5]\d)?\s*(?:p\.?m\b|in the evening\b|tonight\b)/;
  return /\b600\b(?![.,]\d)/.test(offer)
    && !/\b(?!600\b)\d+\s*(?:baht|thb)\b/.test(offer)
    && pickup.test(offer) && evening.test(offer)
    && !/\b(?:[1-7](?::\d\d)?\s*p\.?m|\d+(?::\d\d)?\s*a\.?m|1\d:\d\d)\b/.test(offer);
}

function discountSteps(text) {
  const line = text.replace(/\btwo hundred\b/g, '200').replace(/\bsix hundred\b/g, '600')
    .replace(/\beight hundred\b/g, '800').replace(/\btwenty[ -]five percent\b/g, '25%');
  const rate = /(?:25\s*(?:%|percent)|0?\.25\b|\bquarter\b|1\s*\/\s*4\b|(?:divide\b.*\bby|[÷/])\s*4\b)/.test(line);
  const off = /\b200\b(?![.,]\d)/.test(line);
  const due = /\b600\b(?![.,]\d)/.test(line);
  const wrongRate = /\b(?!(?:25|75)\s*(?:%|percent))\d+\s*(?:%|percent)/.test(line);
  const calculation = rate && /\b800\b/.test(line)
    && /(?:=|\b(?:is|of|gives|makes|times|equals|divide|divided|leaves)\b|[×*/÷])/.test(line);
  const reversed = /\b600\s*(?:baht )?(?:off|discount|saved|savings)|\b(?:save|subtract|take off|discount (?:is|of))\s*600\b|\b(?:pay|owe|due is)\s*200\b/.test(line);
  const subtraction = /\b800\s*(?:baht )?(?:-|−|minus|less)\s*200\b|\bsubtract 200 from 800\b/.test(line);
  const savings = /\b200\s*(?:baht )?(?:off|discount|saved|savings)|\b(?:save|subtract|take off|discount (?:is|of))\s*200\b/.test(line);
  if (wrongRate || reversed || /\b(?:not|isn't|incorrect|wrong)\b/.test(line)) {
    return { reason: false, due: false };
  }
  return {
    reason: off && (savings || subtraction || calculation),
    due,
  };
}

function meetsCriterion(kind, text, previous, discovered) {
  switch (kind) {
    case 'boundary': return refusesShift(text);
    case 'negotiation': return discovered && makesOffer(text);
    case 'percentage': {
      const current = discountSteps(text);
      return current.due && (current.reason || previous.some(turn => {
        const line = normalize(turn.text);
        return !isMetaRequest(line) && discountSteps(line).reason;
      }));
    }
    // For open-ended goals the dialogue model evaluates the brief's criterion.
    case 'general': return true;
    default: return false;
  }
}

export function assess({ brief, history, proposal, discovered = false, hintUsed = false }) {
  const current = history.at(-1);
  const text = current?.speaker === 'player' ? normalize(current.text) : '';
  const eligible = Boolean(text) && !isMetaRequest(text);
  const discovery = eligible && brief.kind === 'negotiation'
    && proposal.discovery === true && asksAboutNeeds(text);
  const result = {
    complete: false,
    discovered: discovered === true || discovery,
    quote: '', effect: '', next: null,
  };

  const quote = proposal.evidence;
  if (!eligible || typeof quote !== 'string' || !quote.trim() || !current.text.includes(quote)) return result;

  const previous = history.slice(0, -1).filter(turn => turn.speaker === 'player');
  // A question cannot retroactively justify a guess in the same turn.
  if (!meetsCriterion(brief.kind, text, previous, discovered === true)) return result;

  const { place, title, objective } = hintUsed || previous.length ? brief.guided : brief.stretch;
  return { ...result, complete: true, quote, effect: proposal.effect, next: { place, title, objective } };
}
