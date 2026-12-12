import { micLabel, micStatus } from './voice.js'

const places = ['Market', 'Café', 'Temple']
const examples = [
  'I want to get better at saying no',
  'Explain how rain forms',
  'Calculate a 25% discount',
]

function safeSource({ url }) {
  if (!/^https:\/\/[^/\\\s]/i.test(url) || /[\s\\\u0000-\u001f]/u.test(url) || !URL.canParse(url)) return false
  const href = new URL(url)
  return !href.username && !href.password
}

function checkedAdventure(adventure) {
  const sources = adventure.sources.filter(safeSource)
  if (sources.length === adventure.sources.length) return adventure
  // Filtering an indexed lesson could silently attribute a step to the wrong source.
  if (adventure.learning) throw new Error('Invalid lesson source')
  return { ...adventure, sources }
}

function researched({ mode, learning, sources }) {
  return mode === 'live' && sources.length > 0 && (!learning || learning.research === 'grounded')
}

function lessonLabel(adventure) {
  if (adventure.mode === 'sample') return 'Sample adventure'
  return researched(adventure) ? 'Live · Researched lesson' : 'Live · Unverified lesson'
}

export function mountAdventure(root, { api, voice, cup, onClassic, resumeId, onReset, loadWorld }) {
  const doc = root.ownerDocument
  function element(tag, className, ...children) {
    const node = doc.createElement(tag)
    node.className = className
    node.append(...children)
    return node
  }
  const div = (name, ...children) => element('div', name, ...children)
  const label = text => element('span', 'adv-label', text)
  function button(text, action, style = '') {
    const node = element('button', style, text)
    node.type = 'button'
    node.onclick = action
    return node
  }
  function entry(prompt, submitText, send) {
    const input = element('input', '')
    input.type = 'text'
    input.placeholder = prompt
    input.setAttribute('aria-label', prompt)
    input.required = true
    const submit = element('button', 'adv-primary', submitText)
    submit.type = 'submit'
    const form = element('form', 'adv-row', input, submit)
    form.onsubmit = event => {
      event.preventDefault()
      if (input.value.trim()) send(input.value.trim())
    }
    return { form, input, submit }
  }
  function sources(items) {
    const links = div('adv-row')
    for (const { title, url } of items.filter(safeSource)) {
      const link = element('a', '', title + ' ↗')
      link.href = new URL(url).href
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      links.append(link)
    }
    if (links.childElementCount) return div('adv-sources', label('Sources'), links)
    return links
  }

  const view = div('level-adventure')
  view.lang = 'en'
  const nav = div('adv-row')
  const content = div('adv-content')
  const status = div('adv-status')
  status.setAttribute('role', 'status')
  const error = div('adv-error')
  error.setAttribute('role', 'alert')
  const brand = label('✦ Level One · Chiang Mai')
  view.append(div('adv-bar', brand, nav), content, status, error)
  root.replaceChildren(view)

  let generation = 0
  let busy = false
  let muted = false
  let use3D = !!loadWorld
  let unbind, removeCup, world, removeWorld, timer, requestedGoal
  function clear() {
    generation++
    busy = false
    clearTimeout(timer)
    if (world) {
      world.abort()
      world = undefined
      try { removeWorld?.() } catch { /* A failed renderer must still release the page. */ }
      removeWorld = undefined
      api.cancel?.()
      root.replaceChildren(view)
    }
    unbind?.()
    removeCup?.()
    unbind = removeCup = undefined
    voice?.stop?.()
    content.setAttribute('aria-busy', 'false')
    content.replaceChildren()
    status.replaceChildren()
    error.replaceChildren()
    brand.textContent = '✦ Level One · Chiang Mai'
    nav.replaceChildren()
    if (onClassic) nav.append(button('Classic', () => {
      cleanup()
      onClassic()
    }))
  }
  let disposed = false
  function cleanup() {
    if (disposed) return
    disposed = true
    doc.removeEventListener('keydown', escape)
    clear()
    view.remove()
  }
  function escape(event) {
    // In the world, Escape leaves the conversation at the player's current spot.
    if (!removeWorld && event.key === 'Escape' && !event.defaultPrevented) reset()
  }
  function reset() {
    clear()
    requestedGoal = undefined
    onReset?.()
    goal()
  }
  function scene(name, title, ...children) {
    const heading = element('h1', '', title)
    heading.tabIndex = -1
    content.replaceChildren(div('adv-art adv-' + name), div('adv-panel', heading, ...children))
    heading.focus({ preventScroll: true })
    view.scrollIntoView?.({ block: 'start' })
  }

  // A retry retains the original request ID, even if the first response was lost.
  async function run(message, request, success, lock = locked => {}, timeout = 0) {
    if (busy) return
    const current = generation
    busy = true
    content.setAttribute('aria-busy', 'true')
    lock(true)
    error.replaceChildren()
    status.textContent = message
    let response, timedOut = false
    try {
      const pending = request()
      response = timeout ? await Promise.race([pending, new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true
          reject()
          api.cancel?.()
        }, timeout)
      })]) : await pending
    } catch {
      if (current !== generation) return
      error.replaceChildren(timedOut ? 'The request timed out. ' : 'Could not finish this request. ',
        button('Retry', () => run(message, request, success, lock, timeout)))
      return
    } finally {
      if (current === generation) {
        clearTimeout(timer)
        busy = false
        content.setAttribute('aria-busy', 'false')
        lock(false)
        status.replaceChildren()
      }
    }
    if (current === generation) success(response)
  }

  function goal(retry = '') {
    const walk = button('3D walk', () => selectMode(true))
    const map = button('2D map', () => selectMode(false))
    function selectMode(enabled) {
      use3D = enabled
      walk.setAttribute('aria-pressed', String(enabled))
      map.setAttribute('aria-pressed', String(!enabled))
    }
    if (loadWorld) {
      selectMode(use3D)
      nav.prepend(div('adv-modes', walk, map))
    }
    brand.textContent = 'grok it'
    const pair = element('a', 'landing-pair', 'Two players')
    pair.href = '/match'
    nav.append(pair)
    const { form, input, submit } = entry('Your learning goal', 'Plan my route', plan)
    const begin = button('Begin', () => form.requestSubmit(), 'landing-begin')
    input.value = "I'm trying to learn to say no"
    input.onfocus = () => {
      input.select()
      input.onfocus = null
    }
    function plan(text) {
      if (!nav.querySelector('.adv-reset')) nav.prepend(button('Reset', reset, 'adv-reset'))
      const create = async () => checkedAdventure(await api.create(text))
      run('Checking sources and planning your route…', create, enter, locked => {
        if (locked) requestedGoal = input.value = text
        submit.textContent = locked ? 'Planning…' : 'Plan my route'
        begin.textContent = locked ? 'Planning…' : 'Begin'
        begin.disabled = submit.disabled = input.disabled = walk.disabled = map.disabled = locked
        for (const chip of chips) chip.disabled = locked
      }, 30_000)
    }
    const chips = examples.map(example => button(example, () => {
      input.value = example
      input.focus()
    }))
    const lines = (...parts) => parts.map(part => element('span', '', part))
    const title = element('h1', '', ...lines('Don’t ', 'study it. ', 'Play it.'))
    const intro = element('p', 'landing-sub', ...lines('Name anything. ', 'It becomes a game. ', 'Play until you understand.'))
    const hero = div('landing-hero', title, div('landing-action', intro, begin,
      element('p', 'landing-note', 'No sign-up. One sentence. Free.')))
    const goalEntry = div('landing-goal', element('h2', '', 'Name anything.'), form)
    content.replaceChildren(div('adv-landing', hero, goalEntry, div('adv-row adv-examples', ...chips)))
    view.scrollIntoView?.({ block: 'start' })
    if (retry) plan(retry)
  }

  async function enter(adventure) {
    const restored = adventure.completed?.includes('market')
    if (!use3D) return route(adventure, null, restored)
    clear()
    const current = generation
    world = new AbortController()
    let result
    function fallback(message = '') {
      if (current !== generation) return
      route(adventure, result, restored, undefined, message)
    }
    nav.prepend(button('New goal', reset), button('2D map', () => fallback()))
    scene('map', adventure.title, label(restored ? 'Market complete' : lessonLabel(adventure)),
      element('p', '', adventure.cards[restored ? 1 : 0].objective))
    content.setAttribute('aria-busy', 'true')
    status.textContent = 'Opening the 3D walk…'
    timer = setTimeout(() => fallback('3D took too long to load. Continuing in 2D.'), 10_000)
    try {
      const mountWorld = await loadWorld(world.signal)
      if (current !== generation) return
      clearTimeout(timer)
      if (!mountWorld) return fallback('WebGL 2 is unavailable. Continuing in 2D.')

      // Keep the existing 2D view and its styles outside the full-viewport scene.
      const host = div('adv-world')
      root.replaceChildren(host)
      const cleanup = mountWorld({
        root: host, voice, adventure,
        api: {
          ...api,
          async turn(...args) {
            const turn = await api.turn(...args)
            // Switching to the map must retain a win even when persistence is offline.
            if (turn.status === 'completed') result = turn.result
            return turn
          },
        },
        onReset() { if (current === generation) reset() },
        onFallback: () => fallback('Continuing in 2D.'),
      })
      // An unsupported renderer can request fallback during mount itself.
      if (current !== generation) cleanup?.()
      else if (typeof cleanup === 'function') removeWorld = cleanup
      else fallback('3D could not start. Continuing in 2D.')
    } catch {
      fallback('3D could not load. Continuing in 2D.')
    }
  }

  function route(adventure, result, restored = false, reply, message = '') {
    clear()
    nav.prepend(button('New goal', reset))
    const { cards, title } = adventure
    const done = restored || !!result
    const map = div('adv-art adv-map')
    const deck = div('adv-deck')
    /** @type {HTMLDivElement | undefined} */
    let cupSlot
    cards.forEach((original, index) => {
      const card = index === 1 && result ? result.next : original
      const number = index === 0 && done ? '✓' : String(index + 1)
      const marker = element('span', 'adv-marker', number)
      marker.setAttribute('aria-hidden', 'true')
      map.append(marker)
      const state = index === 0 ? (done ? 'Complete' : 'Play') :
        (index === 1 && done ? 'Updated preview' : 'Preview')
      const tile = element('article', 'adv-card', label(number + ' · ' + places[index] + ' · ' + state),
        element('h2', '', card.title), element('p', '', card.objective))
      if (index === 0 && !done) tile.append(button('Meet Mali', () => market(adventure), 'adv-primary'))
      if (index === 1 && done) {
        cupSlot = div('adv-cup')
        tile.append(cupSlot)
      }
      deck.append(tile)
    })
    const heading = element('h1', '', title)
    heading.tabIndex = -1
    const panel = div('adv-panel', heading, label(done ? '✓ 1 / 3 complete' : '0 / 3 complete'))
    if (!restored) {
      const note = div('adv-row adv-note', lessonLabel(adventure))
      if (!done && !researched(adventure)) note.append(button('Retry research', () => {
        clear()
        goal(requestedGoal)
      }))
      panel.append(note)
    }
    if (message) panel.append(div('adv-note', message))
    if (reply) {
      panel.append(div('adv-line', label('Mali'), div('', reply.text)))
      if (voice?.play) {
        const mute = muteButton()
        nav.prepend(mute)
        play(adventure.id, reply)
      }
    }
    if (result) {
      panel.append(div('adv-evidence', label('You said'), element('blockquote', '', result.quote),
        label('What changed'), element('p', '', result.effect)))
      if (!result.saved) panel.append(div('adv-note', 'Progress not saved. This result is only available here.'))
    }
    panel.append(deck, sources(adventure.sources || []))
    if (done) panel.append(practice())
    content.replaceChildren(map, panel)
    heading.focus({ preventScroll: true })
    view.scrollIntoView?.({ block: 'start' })
    if (cupSlot && cup) {
      try { removeCup = cup(cupSlot) } catch { cupSlot.replaceChildren() }
    }
  }

  function practice() {
    const area = div('adv-practice')
    const load = button('Find a German negotiation case with Exa', () => {
      run('Finding a case…', () => api.practice(), lesson => {
        const conflict = div('', lesson.conflict)
        conflict.lang = 'de'
        const agreement = div('', lesson.agreement)
        agreement.lang = 'de'
        area.replaceChildren(conflict, element('details', '',
          element('summary', '', 'Reveal the agreement'), agreement), sources(lesson.sources))
      }, locked => { load.disabled = locked })
    })
    area.append(load)
    return area
  }

  function muteButton() {
    const mute = button(muted ? 'Unmute' : 'Mute', () => {
      muted = !muted
      if (voice.setMuted) voice.setMuted(muted)
      else if (muted) voice.stop()
      if (muted && !busy && status.textContent === 'Loading audio…') {
        status.replaceChildren()
      }
      mute.textContent = muted ? 'Unmute' : 'Mute'
    })
    return mute
  }

  function play(id, line) {
    if (muted || !voice?.play) return
    const current = generation
    // The voice binding reports actual playback until the audio ends.
    status.textContent = 'Loading audio…'
    function finish(message) {
      if (current === generation && status.textContent === 'Loading audio…') status.textContent = message
    }
    try {
      Promise.resolve(voice.play(id, line.lineId)).then(() => finish(''), () => finish('Audio unavailable.'))
    } catch { finish('Audio unavailable.') }
  }

  function market(adventure) {
    const { id, opening, cards, mode } = adventure
    const current = generation
    const log = div('adv-log')
    log.setAttribute('role', 'log')
    const hint = div('adv-hint')
    hint.setAttribute('aria-live', 'polite')
    const mic = button(micLabel, null, 'adv-mic')
    mic.setAttribute('aria-keyshortcuts', 'Alt')
    const mute = muteButton()
    const coach = button('Ask coach', () => {
      voice?.stop?.()
      run('Thinking…', () => api.hint(id), ({ question }) => {
        hint.replaceChildren(label('Coach'), div('', question))
      }, lock)
    })
    const { form, input, submit } = entry('Your reply to Mali', 'Send', send)
    const controls = div('adv-row', coach)
    if (voice?.bind) controls.append(mic, mute)
    scene('market', cards[0].title, label(mode === 'sample' ? 'Market · Sample adventure' : 'Market'),
      element('p', '', cards[0].objective), log, hint, form, controls)
    function state(value) {
      if (current !== generation || busy) return
      if (micAvailable) mic.disabled = value === 'transcribing'
      status.textContent = ({
        ...micStatus, speaking: 'Speaking…',
        unavailable: 'Audio unavailable. You can type your reply.',
      })[value] || ''
    }
    let micAvailable = false
    if (voice?.bind) {
      try {
        unbind = voice.bind(mic, text => send(text, true), state)
        micAvailable = !mic.disabled
      }
      catch { mic.disabled = true; state('unavailable') }
    }
    function lock(locked) {
      submit.disabled = input.disabled = coach.disabled = locked
      if (micAvailable) mic.disabled = locked
    }
    function caption(speaker, text) {
      log.append(div('adv-line', label(speaker), div('', text)))
      log.scrollTop = log.scrollHeight
    }
    function mali(line) {
      caption('Mali', line.text)
      play(id, line)
    }
    let pending
    function send(text, spoken = false) {
      if (current !== generation || busy || !text.trim()) return
      voice?.stop?.()
      if (pending?.text !== text) pending = { text, requestId: crypto.randomUUID() }
      const { requestId } = pending
      run('Thinking…', () => api.turn(id, requestId, text), turn => {
        pending = undefined
        if (!spoken) input.value = ''
        hint.replaceChildren()
        if (turn.status === 'completed') {
          route(adventure, turn.result, false, turn.reply)
          return
        }
        caption('You', text)
        mali(turn.reply)
        input.focus()
      }, lock)
    }
    mali(opening)
  }

  doc.addEventListener('keydown', escape)
  clear()
  if (resumeId) {
    nav.prepend(button('New goal', reset))
    run('Restoring your route…', () => api.progress(resumeId), enter, undefined, 10_000)
  } else goal()
  return cleanup
}
