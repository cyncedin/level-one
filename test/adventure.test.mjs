import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { mountAdventure } from '../public/adventure.js'

// Only the DOM operations used by the view. Text stays separate from elements.
class Node {
  children = []
  constructor(tag, ownerDocument) { Object.assign(this, { tag, ownerDocument }) }
  append(...items) { this.children.push(...items) }
  prepend(...items) { this.children.unshift(...items) }
  replaceChildren(...items) { this.children = items }
  get childElementCount() { return this.children.filter(item => item instanceof Node).length }
  get textContent() { return this.children.map(item => item.textContent ?? item).join('') }
  set textContent(value) { this.replaceChildren(value) }
  setAttribute(key, value) { this[key] = value }
  focus() { this.ownerDocument.activeElement = this }
  remove() { this.ownerDocument.root.replaceChildren() }
  nodes() { return [this, ...this.children.flatMap(item => item instanceof Node ? item.nodes() : [])] }
  querySelector(selector) {
    return this.nodes().find(node => node.tag === selector || '.' + node.className === selector)
  }
}

const quote = 'I can’t take the shift tonight'
const next = { place: 'cafe', title: 'Guided refusal', objective: 'Decline a second invitation.' }
const cards = [
  { place: 'market', title: 'Night shift', objective: 'Keep your dinner plans.' },
  { place: 'cafe', title: 'Coffee break', objective: 'Meet a friend.' },
  { place: 'temple', title: 'At the summit', objective: 'Reflect.' },
]
const adventure = {
  id: 'trip', mode: 'sample', title: 'Setting boundaries', mechanic: 'roleplay', cards,
  opening: { lineId: 'open', text: 'Can you watch my stall tonight?' },
  sources: [{ title: 'Reading', url: 'https://example.org/' }, { title: 'Unsafe', url: 'javascript:alert(1)' }],
}
const completion = {
  status: 'completed', reply: { lineId: 'end', text: 'I’ll call my sister.' },
  result: { quote, effect: 'Mali found cover.', next, saved: false },
}

function setup(t, api, options = {}) {
  const doc = {
    createElement: tag => new Node(tag, doc),
    addEventListener(key, fn) { this[key] = fn },
    removeEventListener(key) { delete this[key] },
  }
  const root = doc.root = new Node('root', doc)
  const cleanup = mountAdventure(root, { api: { create: async () => adventure, ...api }, ...options })
  t.after(cleanup)
  const find = selector => root.querySelector(selector)
  function click(text) {
    const button = root.nodes().find(node => node.tag === 'button' && node.textContent === text)
    assert.ok(button && !button.disabled, text)
    button.onclick()
    return settle()
  }
  function enter(value) {
    find('input').value = value
    find('form').onsubmit({ preventDefault() {} })
    return settle()
  }
  return { root, doc, click, enter, find }
}

test('Plan my route starts the prefilled demo in one click and an example can replace it', async t => {
  const create = t.mock.fn(async () => adventure)
  const { find, click } = setup(t, { create })
  const goal = "I'm trying to learn to say no"
  assert.equal(find('input').value, goal)
  assert.equal(find('.adv-primary').textContent, 'Plan my route')
  assert.equal(create.mock.callCount(), 0)
  find('form').onsubmit({ preventDefault() {} })
  await settle()
  assert.equal(create.mock.callCount(), 1)
  assert.deepEqual(create.mock.calls[0].arguments, [goal])
  await click('New goal')
  await click('Calculate a 25% discount')
  assert.equal(find('input').value, 'Calculate a 25% discount')
  find('form').onsubmit({ preventDefault() {} })
  await settle()
  assert.deepEqual(create.mock.calls[1].arguments, ['Calculate a 25% discount'])
})

test('typed route keeps coaching separate and revises only the café after success', async t => {
  let searches = 0
  const { root, click, enter, find } = setup(t, {
    hint: async () => ({ question: 'What does Mali think you agreed to?' }),
    turn: async (id, requestId, text) => text === quote ? completion :
      { status: 'playing', reply: { lineId: 'again', text: 'Can I count on you?' } },
    practice: async () => {
      searches++
      return { conflict: 'Preis', agreement: 'Rabatt', sources: [] }
    },
  })
  await click('I want to get better at saying no')
  assert.equal(find('input').value, 'I want to get better at saying no')
  await enter(find('input').value)
  assert.match(root.textContent, /Sample adventure.*Coffee break.*At the summit/)
  assert.equal(find('a').href, 'https://example.org/')
  assert.doesNotMatch(root.textContent, /Unsafe|✓/)
  await click('Meet Mali')
  await enter('Maybe')
  await click('Ask coach')
  assert.match(find('.adv-log').textContent, /Maybe.*Can I count/)
  assert.doesNotMatch(find('.adv-log').textContent, /Coach/)
  assert.match(find('.adv-hint').textContent, /What does Mali/)
  assert.doesNotMatch(root.textContent, /1 \/ 3|Guided refusal|Mali found cover/)
  await enter(quote)
  assert.equal(find('blockquote').textContent, quote)
  assert.match(root.textContent, /✓ 1 \/ 3.*Mali found cover.*not saved.*Updated preview.*Guided refusal.*Temple · Preview/)
  assert.doesNotMatch(root.textContent, /Coffee break|Meet Mali|Coach/)
  assert.equal(searches, 0)
  await click('Find a German negotiation case with Exa')
  assert.equal(searches, 1)
  assert.match(find('details').textContent, /Rabatt/)
})

test('voice, retry, cleanup and late callbacks respect the current route', async t => {
  let speak, state, released = 0, removed = 0, stopped = 0
  const calls = [], played = []
  const { root, enter, click } = setup(t, {
    turn: async (...args) => {
      calls.push(args)
      if (calls.length === 1) throw Error('private')
      return completion
    },
  }, {
    voice: {
      bind(button, text, update) { speak = text; state = update; return () => released++ },
      play(...args) { played.push(args) },
      stop() { stopped++ },
    },
    cup: slot => { slot.append('Cup'); return () => removed++ },
  })
  await enter('Boundaries')
  await click('Meet Mali')
  state('listening')
  assert.match(root.textContent, /Listening/)
  await click('Mute')
  speak(quote)
  await settle()
  assert.doesNotMatch(root.textContent, /private|Cup/)
  await click('Retry')
  assert.deepEqual(calls[0], calls[1])
  assert.ok(calls[0][1])
  assert.deepEqual(played, [['trip', 'open']])
  assert.equal(released, 1)
  assert.match(root.textContent, /Cup/)
  await click('New goal')
  speak('late')
  state('listening')
  assert.equal(calls.length, 2)
  assert.ok(stopped)
  assert.equal(removed, 1)
  assert.doesNotMatch(root.textContent, /Listening|Guided refusal/)
})

for (const mechanic of ['explain', 'solve']) {
  test(mechanic + ' uses the same exchange and ignores a stale completion', async t => {
    const pending = Promise.withResolvers()
    const { doc, root, enter, click } = setup(t, {
      create: async goal => ({ ...adventure, mechanic, title: goal }),
      turn: () => pending.promise,
    })
    await enter(mechanic)
    await click('Meet Mali')
    const sent = enter('Attempt')
    assert.match(root.textContent, /Thinking/)
    doc.keydown({ key: 'Escape' })
    await enter('Fresh goal')
    pending.resolve(completion)
    await sent
    assert.match(root.textContent, /Fresh goal.*0 \/ 3/)
    assert.doesNotMatch(root.textContent, /Guided refusal/)
  })
}

test('restores public progress without invented evidence and exits to Classic', async t => {
  let classic = false
  const { root, click, doc } = setup(t, {
    progress: async id => ({ id, title: id, completed: ['market'], cards: [cards[0], next, cards[2]] }),
  }, { resumeId: 'saved-trip', onClassic: () => { classic = true }, cup() { throw Error() } })
  await settle()
  assert.match(root.textContent, /saved-trip.*1 \/ 3.*Guided refusal/)
  assert.doesNotMatch(root.textContent, /You said|Meet Mali/)
  await click('Classic')
  assert.ok(classic)
  assert.equal(doc.keydown, undefined)
  assert.equal(root.textContent, '')
})
