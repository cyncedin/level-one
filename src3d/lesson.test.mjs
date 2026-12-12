import test from 'node:test';
import assert from 'node:assert/strict';
import { boundaryConversation, discountConversation } from '../fixtures/adventures.mjs';
import { mountLesson } from './lesson.js';

// Minimal DOM for the dependency-free Node suite.
class Element {
  constructor(tag) { this.tag = tag; }
  ownerDocument = { createElement: tag => new Element(tag) };
  children = [];
  setAttribute(name, value) { this[name] = value; }
  focus() {}
  append(...items) {
    for (const item of items) {
      if (item instanceof Element) {
        item.remove();
        item.parent = this;
      }
      this.children.push(item);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
  }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  set textContent(value) { this.replaceChildren(value); }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  all(tag) {
    return this.children.flatMap(child => typeof child === 'string' ? [] :
      child.tag === tag ? [child] : child.all(tag));
  }
}

function fixture(adventure) {
  const root = new Element('main');
  root.append(new Element('canvas'));
  const lesson = mountLesson({ root, adventure });
  const bar = root.all('div').find(node => node.role === 'progressbar');
  const tip = root.all('div').find(node => node.className === 'lesson-tip');
  function check(stage) {
    assert.equal(bar['aria-valuenow'], String(stage));
    assert.equal(bar['aria-valuemax'], '3');
    assert.equal(bar.textContent, 'LearnPractiseApply');
    assert.equal(bar.children.filter(child => child.className === 'filled').length, stage);
    const header = root.all('header')[0];
    assert.equal(header.all('strong')[0].textContent, stage + '/3');
    assert.equal(header.all('span')[0].textContent, adventure.mode === 'sample' ? 'Sample lesson' : 'Market lesson');
    assert.doesNotMatch(root.textContent, /\bstops?\b|temple/i);
    assert.ok(root.all('summary').every(node => node.textContent === 'Sources'));
  }
  return { ...lesson, root, check, tip, toggle: root.all('button')[0] };
}

test('review, bad input and hints earn nothing; only acknowledgement fills Learn', () => {
  const { adventure, steps } = boundaryConversation();
  const { root, toggle, tip, review, check, attempt } = fixture(adventure);
  assert.match(tip.textContent, /Sample.*drive you/);
  assert.ok(!tip.textContent.includes(adventure.cards[1].objective));
  toggle.onclick();
  assert.equal(tip.hidden, true);
  review();
  assert.equal(tip.hidden, false);
  for (const input of [null, steps[0].hint, { error: 'audio' }, { status: 'playing' },
    { ...steps[0].turn, status: 'completed' }, { reply: steps[0].turn.reply }]) attempt(input);
  check(0);
  root.all('button')[1].onclick();
  check(1);
  assert.equal(tip.hidden, true);
  toggle.onclick();
  check(1);
  assert.equal(root.all('button').length, 1);
});

test('confirmed retries replace feedback, stale replays cannot reopen or overwrite it', () => {
  const { adventure, steps } = boundaryConversation();
  const { attempt, check, tip, toggle, root } = fixture(adventure);
  const retry = { ...steps[0].turn, feedback: 'Mali is still unsure.' };
  attempt(retry);
  check(2);
  assert.ok(tip.textContent.includes(retry.feedback));
  attempt({ ...retry, reply: { lineId: 'second', text: 'And tonight?' }, feedback: 'Be specific.' });
  toggle.onclick();
  attempt(structuredClone(retry));
  assert.equal(tip.hidden, true);
  assert.match(tip.textContent, /Be specific/);
  check(2);
  const win = { ...steps[1].turn, feedback: 'A definite answer helped.' };
  win.result.saved = false;
  attempt(win);
  attempt(retry);
  check(3);
  assert.equal(root.all('blockquote')[0].textContent, win.result.quote);
  for (const text of [win.feedback, win.result.effect, win.result.next.objective, 'Not saved']) {
    assert.ok(tip.textContent.includes(text));
  }
  assert.ok(!tip.textContent.includes(adventure.cards[1].objective));
});

test('café practice retires the preview without changing the market debrief, even after restore', () => {
  const { adventure, steps, progress } = boundaryConversation();
  const current = fixture(adventure);
  current.attempt(steps[1].turn);
  for (const lesson of [current, fixture(progress)]) {
    const objective = progress.cards[1].objective;
    assert.ok(lesson.tip.textContent.includes(objective));
    lesson.practice({ state: 'active', goal: 'Decline the closing shift.' });
    lesson.toggle.onclick();
    lesson.review();
    lesson.practice({ state: 'complete' });
    lesson.check(3);
    assert.equal(lesson.root.all('section')[0].textContent, '');
    assert.ok(!lesson.tip.textContent.includes(objective));
    assert.ok(!lesson.tip.textContent.includes(progress.cards[2].objective));
  }
  assert.equal(current.root.all('blockquote')[0].textContent, steps[1].turn.result.quote);
  assert.ok(current.tip.textContent.includes(steps[1].turn.result.effect));
});

test('a restored market has no lesson data to cite or invent for a café diagnosis', () => {
  const { progress } = boundaryConversation();
  const lesson = fixture(progress);
  const feedback = 'The barista has a definite answer.';
  lesson.practice({ state: 'complete', goal: 'Decline the shift.', feedback });
  const coach = lesson.root.all('section')[0];
  assert.match(coach.textContent, /Coach.*Why it worked/);
  assert.ok(coach.textContent.includes(feedback));
  assert.doesNotMatch(coach.textContent, /Principle|Researched|Sample/);
  assert.equal(coach.all('a').length, 0);
  lesson.check(3);
});

test('legacy response, first-try win, restore, teardown and fresh goal', () => {
  const { adventure, steps, progress } = boundaryConversation();
  const old = fixture(adventure);
  old.attempt(steps[0].turn);
  old.check(2);
  assert.ok(old.tip.textContent.includes(steps[0].turn.reply.text));
  const resume = fixture(progress);
  resume.check(3);
  assert.ok(resume.tip.textContent.includes(progress.cards[1].objective));
  assert.equal(resume.root.all('blockquote').length, 0);
  resume.dispose();
  resume.dispose();
  resume.review();
  assert.deepEqual(resume.root.children.map(child => child.tag), ['canvas']);
  const fresh = discountConversation();
  const goal = fixture(fresh.adventure);
  goal.check(0);
  goal.attempt(fresh.steps[0].turn);
  goal.check(3);
});

function researched() {
  return {
    ...boundaryConversation().adventure, mode: 'live',
    sources: [
      { title: 'Unrelated', url: 'https://example.org' },
      { title: 'Example source', url: 'https://example.org/tip' },
      { title: 'Unsafe', url: 'javascript:alert(1)' },
    ],
    learning: { research: 'grounded', steps: [
      { place: 'market', skill: 'Decide', principle: 'Be clear.', example: 'I can’t lend my bike.',
        sourceIndexes: [1, 1, 2, 9] },
      { place: 'cafe', skill: 'Repeat', principle: 'Acknowledge a new offer.', sourceIndexes: [0] },
      { place: 'temple', skill: 'Combine' },
    ] },
  };
}

test('lesson uses the indexed sources and distinguishes research from unverified content', () => {
  const adventure = researched();
  const { tip } = fixture(adventure);
  assert.match(tip.textContent, /Researched.*Be clear.*lend my bike/);
  assert.deepEqual(tip.all('details')[0].all('a').map(a => a.href), ['https://example.org/tip']);
  adventure.learning.research = 'unverified';
  assert.match(fixture(adventure).tip.textContent, /Unverified/);
});

function activeCoach(lesson, label, diagnosis, adventure) {
  const [coach, ...others] = lesson.root.all('section').filter(node =>
    node.role === 'status' && !node.hidden && node.textContent);
  assert.ok(coach && !others.length && !lesson.tip.hidden);
  assert.match(coach.className, /\blesson-coach\b/);
  assert.equal(coach.className.includes('lesson-success'), label === 'Why it worked');
  assert.equal(coach.all('small')[0].textContent, 'Coach');
  assert.equal(coach.all('strong')[0].textContent, label);
  assert.equal(coach.all('p')[0].textContent, diagnosis);
  const principle = coach.all('div').find(node => node.className === 'lesson-principle');
  assert.equal(principle.all('p')[0].textContent, adventure.learning.steps[0].principle);
  assert.equal(coach.all('details').length, 0);
  return coach;
}

test('Coach keeps the taught principle and its indexed citation beside only the current diagnosis', () => {
  const { steps } = boundaryConversation();
  const adventure = researched();
  // Skip invalid indexes and unsafe links before the first usable source.
  adventure.sources.push({ title: 'Login', url: 'https://user@example.org/source' });
  adventure.learning.steps[0].sourceIndexes = [9, 2, 3, 1, 1];
  const lesson = fixture(adventure);
  const seen = [];
  function checkCoach(stage, label, diagnosis) {
    lesson.check(stage);
    const coach = activeCoach(lesson, label, diagnosis, adventure);
    for (const previous of seen) assert.ok(!coach.textContent.includes(previous));
    seen.push(diagnosis);
    const [link, ...others] = coach.all('a');
    assert.equal(others.length, 0);
    assert.equal(link.href, adventure.sources[1].url);
    assert.equal(link.textContent, adventure.sources[1].title);
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.ok(!coach.textContent.includes(adventure.learning.steps[1].principle));
  }

  const retry = { ...steps[0].turn, feedback: 'Mali still expects you to cover her shift.' };
  lesson.attempt(retry);
  checkCoach(2, 'Try again', retry.feedback);
  const win = { ...steps[1].turn, feedback: 'Mali knows to ask her sister.' };
  lesson.attempt(win);
  checkCoach(3, 'Why it worked', win.feedback);
  const greeting = { state: 'active', goal: 'Decline the closing shift.' };
  lesson.practice(greeting);
  assert.ok(lesson.root.all('section').every(node => node.hidden || !node.textContent.includes(win.feedback)));
  const debrief = lesson.root.all('button').find(button => button.textContent === 'Market debrief');
  const evidence = lesson.root.all('blockquote')[0].parent;
  assert.equal(debrief['aria-expanded'], 'false');
  assert.equal(evidence.hidden, true);
  debrief.onclick();
  assert.equal(debrief['aria-expanded'], 'true');
  assert.equal(evidence.hidden, false);
  assert.ok(evidence.textContent.includes(win.feedback));
  debrief.onclick();
  assert.equal(evidence.hidden, true);
  for (const [state, label, feedback] of [
    ['active', 'Try again', 'The barista is unsure who will close.'],
    ['review', 'For review', 'Your answer still leaves closing undecided.'],
    ['complete', 'Why it worked', 'The barista can now arrange cover.'],
  ]) {
    lesson.practice({ ...greeting, state, feedback });
    checkCoach(3, label, feedback);
    if (state === 'review') {
      lesson.practice(greeting);
      assert.ok(lesson.root.all('section').every(node => node.hidden || !node.textContent.includes(feedback)));
    }
  }
  assert.equal(lesson.root.all('blockquote')[0].textContent, win.result.quote);
});

test('Coach never credits a sample, unverified lesson or invalid market reference to a source', () => {
  const { steps } = boundaryConversation();
  const feedback = 'A clear refusal helps the other person plan.';
  for (const [mode, research, indexes, provenance] of [
    ['sample', 'unverified', [1], 'Sample'],
    ['live', 'unverified', [1], 'Unverified'],
    ['live', 'grounded', [2, 9], 'Unverified'],
  ]) {
    const adventure = researched();
    adventure.mode = mode;
    adventure.learning.research = research;
    adventure.learning.steps[0].sourceIndexes = indexes;
    const lesson = fixture(adventure);
    lesson.attempt({ ...steps[1].turn, feedback });
    for (const place of ['market', 'cafe']) {
      if (place === 'cafe') lesson.practice({ state: 'complete', goal: 'Decline clearly.', feedback });
      const coach = activeCoach(lesson, 'Why it worked', feedback, adventure);
      assert.ok(coach.textContent.includes(provenance));
      assert.equal(coach.all('a').length, 0);
      lesson.check(3);
    }
  }
});

// Optional real layout check: install playwright-core locally and set LESSON_CHROME to Chrome.
test('laptop and narrow HUD keep the centre playable', { skip: !process.env.LESSON_CHROME }, async t => {
  const { chromium } = await import('playwright-core');
  const { readFile } = await import('node:fs/promises');
  const browser = await chromium.launch({ executablePath: process.env.LESSON_CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.setContent('<style>canvas{position:fixed;inset:0;width:100%;height:100%}</style><canvas></canvas>');
  await page.addStyleTag({ path: new URL('./lesson.css', import.meta.url).pathname });
  const code = await readFile(new URL('./lesson.js', import.meta.url), 'utf8');
  await page.evaluate(async ({ code, adventure }) => {
    const mod = await import('data:text/javascript,' + encodeURIComponent(code));
    window.lesson = mod.mountLesson({ root: document.body, adventure });
  }, { code, adventure: researched() });
  await page.getByText('Sources', { exact: true }).click();
  for (const [width, height] of [[1366, 768], [320, 640]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.locator('aside').evaluate(hud =>
      hud.getBoundingClientRect().right <= innerWidth && hud.scrollWidth <= hud.clientWidth &&
      [...hud.querySelectorAll('div')].every(el => el.scrollWidth <= el.clientWidth) &&
      parseFloat(getComputedStyle(hud.querySelector('p')).fontSize) >= 14 &&
      getComputedStyle(hud.querySelector('[role=progressbar] span')).transitionDuration === '0s' &&
      [0.42, 0.65].every(y => document.elementFromPoint(innerWidth / 2, innerHeight * y).matches('canvas'))));
  }
  await page.getByText('Got it').click();
  assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '1');
  const { steps } = boundaryConversation();
  await page.evaluate(win => window.lesson.attempt(win), { ...steps[1].turn, feedback: 'Mali can arrange cover.' });
  const coach = page.locator('.lesson-coach');
  const citation = coach.getByRole('link', { name: 'Example source' });
  assert.ok(await citation.isVisible());
  await page.evaluate(() => window.lesson.practice({
    state: 'active', goal: 'Decline the closing shift.', feedback: 'The barista is still unsure.',
  }));
  assert.ok(await citation.isVisible());
  assert.equal(await citation.getAttribute('href'), 'https://example.org/tip');
  assert.ok(await coach.getByText('The barista is still unsure.', { exact: true }).isVisible());
  assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '3');
  await page.evaluate(() => window.lesson.dispose());
  assert.equal(await page.locator('aside').count(), 0);
});
