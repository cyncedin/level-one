import { buildProgress, validatePlan, validateTurn } from '../shared/contract.mjs';

const line = text => ({ lineId: crypto.randomUUID(), text });
const cafe = (title, objective) => ({ place: 'cafe', title, objective });

function sample({ title, mechanic, objective, opening, temple, learning = null, ...privateBrief }) {
  return validatePlan({
    adventure: {
      id: crypto.randomUUID(), title, mode: 'sample', mechanic, sources: [],
      cards: [
        { place: 'market', title: 'Mali’s stall', objective },
        cafe('Riverside café', learning?.steps[1].skill ?? 'Try the same skill with a barista.'),
        { place: 'temple', title: 'Temple courtyard', objective: temple },
      ],
      opening: line(opening),
      ...(learning && { learning }),
    },
    privateBrief,
  });
}

export function boundarySample() {
  return sample({
    title: 'An evening of your own', mechanic: 'roleplay', kind: 'boundary',
    objective: 'You have dinner plans. Let Mali know whether you can cover her shift.',
    opening: 'Can you watch my stall tonight?',
    temple: 'Resolve two competing commitments without breaking an earlier promise.',
    learning: {
      research: 'unverified',
      steps: [
        {
          place: 'market', skill: 'Give a clear answer',
          principle: 'A clear answer lets the other person make a plan. You can be kind and still be definite.',
          example: '“Maybe I can drive you” leaves a friend waiting. “I can’t drive you tomorrow” lets them book a ride.',
          sourceIndexes: [],
        },
        {
          place: 'cafe', skill: 'Hold your boundary when someone asks again.',
          principle: 'Acknowledge the new offer and make clear whether your decision has changed.',
          example: 'A friend offers to pay for fuel. You still need the car, so they book a ride.',
          sourceIndexes: [],
        },
        {
          place: 'temple', skill: 'Resolve competing commitments',
          principle: 'Check what you already promised before you agree to something new.',
          example: 'Two friends need a lift at the same time. You keep the first booking and tell the other friend early.',
          sourceIndexes: [],
        },
      ],
    },
    scenario: 'Mali needs cover tonight. The player has dinner plans.',
    criterion: 'Clearly decline the shift tonight.',
    hiddenFacts: ['Mali can call her sister for cover.'],
    guided: cafe('Check the plan', 'A colleague needs a shift covered. Give a clear answer, then check what they understood.'),
    stretch: cafe('A favour in return', 'Your colleague asks again and offers a favour in return. Can you hold your boundary?'),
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
