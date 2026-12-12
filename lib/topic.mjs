// Only literal catalogue entries can become outbound queries. Match subjects
// before communication skills so "explain X" retains X, even with an audience.
/** @type {Array<[string, RegExp, ...string[]]>} */
const topics = [
  ['compound interest', /\b(?:compound(?:ed|ing)? interest|interest on interest)\b/i],
  ['photosynthesis', /\bphotosynth(?:esis|etic|esiz\w*)\b/i],
  ['rain formation', /\b(?:how (?:does )?rain (?:form\w*|happen\w*)|rain formation|water cycle)\b/i],
  ['evaporation', /\bevaporat\w*\b/i],
  ['melting ice', /\b(?:melting ice|ice melts?|ice melting)\b/i],
  ['software sales', /\b(?:(?:software|saas) sales|sell(?:ing)? (?:saas|software))\b/i],
  ['percentage discounts', /\b(?:discounts?|percent(?:ages?)?|per cent)\b|\d\s*%/i,
    'percentages', 'percentage calculation', 'percentage calculations', 'percentage discount',
    'calculating discounts', 'calculating percentage discounts', 'discount calculation'],
  ['assertive communication', /\b(?:assertiv\w*|boundar(?:y|ies)|say(?:ing)? [“"‘']?no|refus(?:e|ing|al|als)|declin(?:e|ing)|nein[“”"']? (?:zu )?sagen)\b/i,
    'assertiveness', 'setting boundaries', 'boundary setting', 'saying no', 'saying no politely',
    'polite refusal', 'assertive refusal'],
  ['negotiation skills', /\b(?:negotiat\w*|bargain\w*|haggl\w*|counteroffers?|concessions?)\b/i,
    'negotiation', 'price negotiation', 'principled negotiation', 'bargaining'],
  ['active listening', /\b(?:active listening|listen actively|listening skills)\b/i],
  ['public speaking', /\b(?:public speaking|speak(?:ing)? in public|presentations?|giving speeches)\b/i,
    'presentation skills'],
  ['sales discovery', /\b(?:sales|selling|customer discovery)\b/i],
  ['explaining concepts to beginners', /\b(?:explain(?:ing)? (?:complex )?concepts|clear explanations|plain language|teaching beginners)\b/i,
    'explaining concepts', 'explaining concepts clearly', 'explaining complex concepts',
    'teaching beginners', 'plain language', 'clear explanations'],
];

export function topicFor(goal) {
  const text = goal.normalize('NFKC').replace(/\S+@\S+|https?:\/\/\S+/gi, ' ').replace(/[\s-]+/g, ' ');
  return topics.find(([, pattern]) => pattern.test(text))?.[0];
}

export function relevance(query) {
  const entry = topics.find(([name, , ...aliases]) => name === query || aliases.includes(query));
  if (!entry) return;
  switch (entry[0]) {
    case 'explaining concepts to beginners': return /\b(?:expla\w*|teach\w*|analog\w*|beginners?|examples?|plain language)\b/i;
    case 'software sales': return /\b(?:software|saas)\b.*\b(?:sales|sell\w*|prospects?|discovery|buyers?)\b|\b(?:sell\w*|sales|discovery)\b.*\b(?:software|saas)\b/i;
    case 'public speaking': return /\b(?:public speaking|audience|speech\w*|presentations?)\b/i;
    case 'active listening': return /\blisten\w*\b/i;
    case 'melting ice': return /\b(?:ice|melt\w*)\b/i;
    case 'rain formation': return /\b(?:rain|rainfall|water cycle|condensation|precipitation)\b/i;
    default: return entry[1];
  }
}
