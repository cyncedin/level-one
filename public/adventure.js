const places = ['Market', 'Café', 'Temple']
const examples = [
  'I want to get better at saying no',
  'Explain how rain forms',
  'Calculate a 25% discount',
]

export function mountAdventure(root, { api, voice, cup, onClassic, resumeId, onReset }) {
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
    for (const { title, url } of items) {
      if (!URL.canParse(url)) continue
      const href = new URL(url)
      if (href.protocol !== 'https:' || href.username || href.password) continue
      const link = element('a', '', title + ' ↗')
      link.href = href.href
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
  view.append(div('adv-bar', label('✦ Level One · Chiang Mai'), nav), content, status, error)
  root.replaceChildren(view)

  let generation = 0
  let busy = false
  let muted = false
  let unbind, removeCup
  function clear() {
    generation++
    busy = false
    unbind?.()
    removeCup?.()
    unbind = removeCup = undefined
    voice?.stop?.()
    content.replaceChildren()
    status.replaceChildren()
    error.replaceChildren()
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
    if (event.key === 'Escape') reset()
  }
  function reset() {
    clear()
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
  async function run(message, request, success, lock = locked => {}) {
    if (busy) return
    const current = generation
    busy = true
    lock(true)
    error.replaceChildren()
    status.textContent = message
    let response
    try {
      response = await request()
    } catch {
      if (current !== generation) return
      error.replaceChildren('Could not finish this request. ', button('Retry', () =>
        run(message, request, success, lock)))
      return
    } finally {
      if (current === generation) {
        busy = false
        lock(false)
        status.replaceChildren()
      }
    }
    if (current === generation) success(response)
  }

  function goal() {
    const { form, input, submit } = entry('Your learning goal', 'Plan my route', text => {
      if (!nav.querySelector('.adv-reset')) nav.prepend(button('Reset', reset, 'adv-reset'))
      run('Planning your route…', () => api.create(text), adventure => route(adventure), locked => {
        submit.disabled = input.disabled = locked
        for (const chip of chips) chip.disabled = locked
      })
    })
    const chips = examples.map(example => button(example, () => {
      input.value = example
      input.focus()
    }))
    scene('map', 'What would you like to practice?', form, div('adv-row adv-examples', ...chips))
  }

  function route(adventure, result, restored = false, reply) {
    clear()
    nav.prepend(button('New goal', reset))
    const { cards, mode, title } = adventure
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
    if (mode === 'sample') panel.append(div('adv-note', 'Sample adventure'))
    if (result) {
      panel.append(div('adv-line', label('Mali'), div('', reply.text)))
      if (voice?.play) {
        const mute = muteButton()
        nav.prepend(mute)
        play(adventure.id, reply)
      }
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
      voice.setMuted?.(muted)
      if (muted) {
        voice.stop()
        if (!busy) status.replaceChildren()
      }
      mute.textContent = muted ? 'Unmute' : 'Mute'
    })
    return mute
  }

  function play(id, line) {
    if (muted || !voice?.play) return
    const current = generation
    status.textContent = 'Speaking…'
    function finish(message) {
      if (current === generation && status.textContent === 'Speaking…') status.textContent = message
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
    const mic = button('Hold to talk · Space', null, 'adv-mic')
    mic.setAttribute('aria-keyshortcuts', 'Space')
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
      status.textContent = ({
        listening: 'Listening…', transcribing: 'Transcribing…', speaking: 'Speaking…',
        unavailable: 'Audio unavailable. You can type your reply.',
      })[value] || ''
    }
    if (voice?.bind) {
      try { unbind = voice.bind(mic, send, state) }
      catch { mic.disabled = true; state('unavailable') }
    }
    function lock(locked) {
      submit.disabled = input.disabled = coach.disabled = locked
      if (unbind) mic.disabled = locked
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
    function send(text) {
      if (current !== generation || busy || !text.trim()) return
      voice?.stop?.()
      if (pending?.text !== text) pending = { text, requestId: crypto.randomUUID() }
      const { requestId } = pending
      run('Thinking…', () => api.turn(id, requestId, text), turn => {
        pending = undefined
        input.value = ''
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
    run('Restoring your route…', () => api.progress(resumeId), progress => route(progress, null, true))
  } else goal()
  return cleanup
}
