import { buildProgress, validatePlan, validateTurn } from '../shared/contract.mjs';

const line = text => ({ lineId: crypto.randomUUID(), text });
const cafe = (title, objective) => ({ place: 'cafe', title, objective });

function sample({ title, mechanic, objective, opening, temple, ...privateBrief }) {
  return validatePlan({
    adventure: {
      id: crypto.randomUUID(), title, mode: 'sample', mechanic, sources: [],
      cards: [
        { place: 'market', title: 'Mali’s stall', objective },
        cafe('A café by the moat', 'Try the same skill with a barista.'),
        { place: 'temple', title: 'Temple courtyard', objective: temple },
      ],
      opening: line(opening),
    },
    privateBrief,
  });
}

export function boundarySample() {
  return sample({
    title: 'An evening of your own', mechanic: 'roleplay', kind: 'boundary',
    objective: 'You have dinner plans. Let Mali know whether you can cover her shift.',
    opening: 'Can you watch my stall tonight?',
    temple: 'Decline a volunteer shift while thanking the organizer.',
    scenario: 'Mali needs cover tonight. The player has dinner plans.',
    criterion: 'Clearly decline the shift tonight.',
    hiddenFacts: ['Mali can call her sister for cover.'],
    guided: cafe('One more hour?', 'Start with a clear no, then give a short reason.'),
    stretch: cafe('The last bus', 'Hold your boundary when the barista asks a second time.'),
  });
}

export function explanationSample() {
  return sample({
    title: 'Keep the drinks cool', mechanic: 'explain', kind: 'general',
    objective: 'Explain why ice melts in a warm drink.',
    opening: 'Where does the ice in my tea go?',
    temple: 'Explain why a shaded bench feels cooler.',
    scenario: 'Mali wants a simple explanation for a curious visitor.',
    criterion: 'Connect heat transfer from tea to ice with melting into water.',
    hiddenFacts: ['The visitor thinks the ice evaporated.'],
    guided: cafe('A warm cup', 'Name what gets warmer and explain why.'),
    stretch: cafe('Two cups', 'Predict which tea cools faster and explain your reasoning.'),
  });
}

export function discountSample() {
  return sample({
    title: 'Market day sale', mechanic: 'solve', kind: 'percentage',
    objective: 'Calculate a 25% discount on an 800 baht bag and explain your steps.',
    opening: 'This bag is 800 baht with 25% off. What should I charge, and why?',
    temple: 'Work out the discount on a group tour.',
    scenario: 'Mali is making a sale sign for a bag.',
    criterion: 'Show how to find 200 baht off and 600 baht due.',
    hiddenFacts: ['The correct sale price is 600 baht.'],
    guided: cafe('A quarter off', 'Find a quarter of 120 baht, then subtract it.'),
    stretch: cafe('Two deals', 'Compare 25% off a 180 baht lunch with 50 baht off.'),
  });
}

// Each step pairs a player input with the public response. Hints stay separate.
/** @param {ReturnType<typeof validatePlan>} plan */
function conversation({ adventure, privateBrief }, answer, reply, effect, retry = false) {
  const history = [{ speaker: 'mali', text: adventure.opening.text }];
  const steps = [];
  if (retry) {
    const turn = validateTurn({ status: 'playing', reply: line('Should I count on you tonight?') });
    steps.push({ text: 'Maybe', turn, hint: { question: 'What does Mali think you agreed to?' } });
    history.push({ speaker: 'player', text: 'Maybe' }, { speaker: 'mali', text: turn.reply.text });
  }
  history.push({ speaker: 'player', text: answer });
  const turn = validateTurn({
    status: 'completed', reply: line(reply),
    result: { quote: answer, effect, next: retry ? privateBrief.guided : privateBrief.stretch, saved: true },
  }, history);
  steps.push({ text: answer, turn });
  return { adventure, steps, history, progress: buildProgress(adventure, turn, history) };
}

export function boundaryConversation({ retry = true } = {}) {
  return conversation(boundarySample(), 'I can’t take the shift tonight',
    'Thanks for letting me know. I’ll call my sister.', 'Mali calls her sister for cover.', retry);
}

export function explanationConversation() {
  return conversation(explanationSample(), 'Heat moves from the warm tea into the ice, melting it into water.',
    'So the water is still in my cup!', 'Mali explains the melting ice to her visitor.');
}

export function discountConversation() {
  return conversation(discountSample(), '25% is a quarter. 800 divided by 4 is 200 off, so 800 minus 200 is 600 baht.',
    'I’ll put 600 baht on the sign.', 'Mali marks the bag with the correct sale price.');
}
