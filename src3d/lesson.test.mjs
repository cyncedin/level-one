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
    lesson.practice();
    lesson.toggle.onclick();
    lesson.review();
    lesson.practice();
    lesson.check(3);
    assert.ok(!lesson.tip.textContent.includes(objective));
    assert.ok(!lesson.tip.textContent.includes(progress.cards[2].objective));
  }
  assert.equal(current.root.all('blockquote')[0].textContent, steps[1].turn.result.quote);
  assert.ok(current.tip.textContent.includes(steps[1].turn.result.effect));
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
      { place: 'cafe', skill: 'Repeat' }, { place: 'temple', skill: 'Combine' },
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
  await page.evaluate(() => window.lesson.dispose());
  assert.equal(await page.locator('aside').count(), 0);
});
