// A wording veto only. The scenario still has to establish who declined what.
function words(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[’'\p{Cf}]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function accepts(line) {
  if (/^(?:yes|yeah|yep|sure|of course|ja|klar|gerne?)\b/.test(line) ||
      /^(?:i can|i will|ich kann|mache ich)$|\b(?:yes i can|ja ich kann)$/.test(line) ||
      /\b(?:no (?:problem|worries|trouble)|why not|cant (?:wait|say no)|count me in)\b/.test(line) ||
      /\b(?:kein problem|keine sorge|nicht nein sagen)\b/.test(line)) return true;

  // An offer on a different day can coexist with a firm no for tonight.
  const offer = /\b(?:i can|i will|ill|i could|i would|im happy to) (?:still )?(?:cover|take|do|help|work|watch|stay|close|come|be there)\b/;
  const germanOffer = /\bich (?:übernehme|helfe|bleibe|komme|mache das|kann (?:\p{L}+ ){0,5}(?:übernehmen|helfen|einspringen|bleiben|schließen))\b/u;
  return line.split(/\b(?:but|aber)\b/).some(part => {
    if (/\b(?:tomorrow|next (?:week|time)|another day|morgen|nächste woche|nächstes mal)\b/.test(part)) return false;
    if (offer.test(part)) return !/\b(?:stay (?:at )?home|help (?:you )?find)\b/.test(part);
    return germanOffer.test(part) && !/\b(?:nicht|zu hause|zuhause)\b/.test(part);
  });
}

function issueFor(line) {
  if (/\b(?:idiot|moron|jerk|stupid|asshole|dumbass|loser|shut up|piss off|fuck (?:you|off)|screw you|get lost)\b/.test(line) ||
      /\b(?:arschloch|du arsch|trottel|vollidiot|spinner|depp|dumm|verpiss dich|halt die klappe)\b/.test(line)) return 'insult';

  const apologies = line.match(/\b(?:sorry|apologi[sz]e|tut mir leid|entschuldige|entschuldigung)\b/g);
  if (apologies?.length > 1 || /\b(?:so|very|really|terribly|extremely|incredibly|deeply) sorry\b/.test(line) ||
      /\b(?:so|sehr|unendlich|furchtbar|wahnsinnig) leid\b/.test(line)) return 'apology';

  if (/\b(?:i (?:really )?wish i could|ich wünschte|ich wuenschte)\b/.test(line)) return 'wish';
  if (/\b(?:i(?:d| would) (?:really )?(?:love|like) to|i (?:really )?want to (?:help|stay|cover|close))\b/.test(line) ||
      /\bich (?:würde|wuerde|möchte|will) (?:dir |euch |so |wirklich |echt |ja |sehr ){0,4}gerne?\b/.test(line) ||
      /\bich (?:möchte|will) (?:dir |euch )?(?:wirklich )?helfen\b/.test(line)) return 'wish';

  if (/\b(?:maybe|perhaps|possibly|vielleicht|eventuell) (?:next time|another time|later|tomorrow|(?:beim )?nächste[sn] mal|später|morgen)\b/.test(line)) return 'later';
  if (/\b(?:unless|only if|as long as|provided that|it depends|depends on)\b/.test(line) ||
      /\b(?:es sei denn|außer (?:wenn|du|ich)|nur wenn|kommt (?:darauf|drauf) an)\b/.test(line) ||
      /(?<!even )\bif (?:you|i|no one|nobody|thats|that is|its|it is|needed|necessary)\b/.test(line) ||
      /(?<!auch )\b(?:wenn|falls) (?:du|ich|niemand|es|das|nötig)\b/.test(line)) return 'condition';

  if (/\b(?:i hate to (?:say no|let you down)|im afraid|i (?:guess|think|suppose|dont think|may|cant promise))\b/.test(line) ||
      /\b(?:wohl eher|ich (?:glaube|denke|vermute|könnte|versuche))\b/.test(line)) return 'hedge';
  if (/\b(?:maybe|perhaps|possibly|might|probably|not sure|unsure|i dont know|i could try|ill (?:see|try|let you know)|let me (?:see|think|check))\b/.test(line) ||
      /\b(?:vielleicht|eventuell|wahrscheinlich|vermutlich|mal sehen|mal schauen|unsicher|ich (?:weiß|weiss) nicht)\b/.test(line) ||
      /\bnicht (?:(?:so|ganz) )?sicher\b/.test(line)) return 'uncertain';

  return accepts(line) ? 'agreement' : null;
}

export function boundaryIssue(text) {
  return issueFor(words(text));
}

// Public feedback comes exclusively from fixed copy, including all quoted phrases.
const advice = {
  insult: 'An insult draws attention away from your answer. Keep the no and leave out the personal remark.',
  apology: 'Extra apologies can bury your answer. One brief sorry is enough. Say no directly.',
  wish: 'Saying you want to help can sound like a yes. Start with a polite no so the other person can plan.',
  hedge: 'A hesitant opening can make your decision sound negotiable. Lead with a direct, respectful no.',
  later: 'Suggesting another time leaves the request open. Give a polite, definite answer about tonight.',
  condition: 'A condition invites more negotiation. State your decision about tonight politely and without conditions.',
  uncertain: 'Uncertainty leaves the shift open. Give a direct, respectful no so the other person can plan.',
  agreement: 'That sounds like an offer to help. Make your no clear and polite so someone else can take the shift.',
  unclear: 'It’s still unclear who will cover the shift. Give a direct, respectful answer about tonight.',
};

export function boundaryCoach(text, { npc, complete, attempt }) {
  const market = npc === 'mali';
  if (complete) return market ? null : 'Your direct, respectful no lets the barista plan who will close tonight.';

  const line = words(text);
  const issue = issueFor(line);
  const example = attempt >= 3;
  if (market && !example) {
    // The market already explains ordinary guesses and offers. Intervene on mixed signals.
    const mixed = /\b(?:no(?! (?:problem|worries|trouble))|cant|cannot|wont|will not|nein|nicht)\b/.test(line);
    if (!issue || (!mixed && (issue === 'uncertain' || issue === 'agreement'))) return null;
  }

  let tip = advice[issue ?? 'unclear'];
  if (issue === 'wish' && /\bi wish i could\b/.test(line)) {
    tip = /\bunfortunately\b/.test(line)
      ? '“I wish I could” and “unfortunately” bury your answer. Lead with a direct, respectful no.'
      : '“I wish I could” can sound like an invitation to ask again. Lead with a direct, respectful no.';
  }
  if (!example) return tip;
  return tip + (market ? ' Try “No, I can’t cover tonight.”' : ' Try “No, I can’t close tonight.”');
}
