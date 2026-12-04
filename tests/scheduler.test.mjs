// Planner tests. Plans are checked with an order check written independently of
// validatePlan, as well as with validatePlan itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDataSync } from './helpers.mjs';
import { computeModel, makePlan } from '../js/model.js';
import { defaultState } from '../js/state.js';
import { rebuildPlan, capacityFor, generatePlan, STRATEGIES } from '../js/scheduler.js';
import { courseAtoms, withLinks } from '../js/requisites.js';
import { termOrd, seasonOf, isMainTerm, termLabel } from '../js/terms.js';

const data = loadDataSync();
const TODAY = new Date(2026, 11, 4); // Dec 4, 2026 -> plans start Spring 2027
const START = termOrd(2027, 'fall');

const CASES = {
  'Public Health, coursework track': { programId: 'HPBSX', choices: { stats: 'sta', track: 'coursework' } },
  'Public Health, internship track': { programId: 'HPBSX', choices: { stats: 'sta', track: 'internship' } },
  'Public Health, OT track': { programId: 'HPBSX', choices: { stats: 'psy', track: 'ot' } },
  'Nutrition, DPD, CHM 230, PSY 230': { programId: 'HSNUFBS', choices: { chem: 'chm230', stats: 'psy230', option: 'dpd' } },
  'Nutrition, general, CHM 235, STA 270': { programId: 'HSNUFBS', choices: { chem: 'chm235', stats: 'sta270', option: 'general' } },
  'Fitness Wellness, standard': { programId: 'HSFITWBS', choices: { pathway: 'standard' } },
  'Fitness Wellness, accelerated': { programId: 'HSFITWBS', choices: { pathway: 'accelerated', 'acc-chem': 'chm151' } },
  'Allied Health': { programId: 'HSAHBS', choices: {} },
};

function makeState({ programId, choices = {}, status = {}, settings = {}, pins = {}, inputs = {}, extras = [], otherCourses = [] }) {
  const s = defaultState();
  s.programId = programId;
  s.choices = choices;
  s.status = status;
  s.settings = { ...s.settings, startTerm: START, ...settings };
  s.pins = pins;
  s.inputs = { ...s.inputs, ...inputs };
  s.extras = extras;
  s.otherCourses = otherCourses;
  return s;
}

function planFor(opts) {
  const model = computeModel(data, makeState(opts), { today: TODAY });
  return { model, plan: makePlan(model) };
}

/** Independent check: every course atom in a placed course's resolved requisites is placed in time. */
function orderProblems(model, plan) {
  const problems = [];
  const done = model.planInput.done;
  for (const [id, ord] of plan.placements) {
    const item = model.items.find((i) => i.id === id);
    if (item.kind !== 'course') continue;
    for (const { course, timing } of courseAtoms(model.needs.resolved.get(id))) {
      if (done.has(course) || model.other.has(course)) continue;
      const p = plan.placements.get(course);
      if (p == null) problems.push(`${id} needs ${course}, which is not in the plan`);
      else if (timing === 'before' ? p >= ord : p > ord) problems.push(`${id} (${termLabel(ord)}) needs ${course} (${termLabel(p)}) ${timing}`);
    }
  }
  return problems;
}

for (const [name, opts] of Object.entries(CASES)) {
  test(`${name}: a plan from scratch places everything, in valid order, within load`, () => {
    const { model, plan } = planFor(opts);
    assert.equal(model.targets.issues.length, 0, JSON.stringify(model.targets.issues));
    assert.deepEqual(plan.unplaced.map((u) => u.id), []);
    assert.deepEqual(orderProblems(model, plan), []);
    assert.deepEqual(plan.validation.violations, [], 'validatePlan reports no errors or warnings');
    assert.equal(plan.validation.ok, true);
    const settings = plan.settings;
    for (const t of plan.terms) {
      assert.ok(isMainTerm(t.ord), `${termLabel(t.ord)}: Summer/Winter are off by default`);
      const oversizeAlone = t.items.length === 1;
      assert.ok(t.majorUnits <= capacityFor(t.ord, settings) || oversizeAlone, `${termLabel(t.ord)}: ${t.majorUnits} units`);
    }
  });
}

test('corequisites ("with") share a term', () => {
  for (const opts of Object.values(CASES)) {
    const { model, plan } = planFor(opts);
    for (const [id, ord] of plan.placements) {
      for (const w of withLinks(model.needs.resolved.get(id))) {
        if (plan.placements.has(w)) assert.equal(plan.placements.get(w), ord, `${id} and ${w} should share a term`);
      }
    }
  }
  const { plan } = planFor(CASES['Nutrition, DPD, CHM 230, PSY 230']);
  assert.equal(plan.placements.get('BIO 201'), plan.placements.get('BIO 201L'));
  assert.equal(plan.placements.get('BIO 205'), plan.placements.get('BIO 205L'));
});

test('season heuristic: Spring-only courses land in Spring; turning it off removes the constraint check', () => {
  const { plan } = planFor(CASES['Nutrition, DPD, CHM 230, PSY 230']);
  for (const code of ['NTS 335', 'NTS 456C']) assert.equal(seasonOf(plan.placements.get(code)), 'spring', code);
  assert.equal(seasonOf(plan.placements.get('CHM 130')), 'fall');
  const off = planFor({ ...CASES['Nutrition, DPD, CHM 230, PSY 230'], settings: { useOfferings: false } }).plan;
  assert.ok(off.terms.length <= plan.terms.length);
  assert.equal(off.validation.ok, true);
});

test('class standing: NTS 456C (senior standing) starts only once 90 units are reached', () => {
  const { model, plan } = planFor(CASES['Nutrition, DPD, CHM 230, PSY 230']);
  const ord = plan.placements.get('NTS 456C');
  let credits = model.planInput.startCredits;
  for (const t of plan.terms) if (t.ord < ord) credits += t.majorUnits + t.reserved;
  assert.ok(credits >= 90, `estimated ${credits} units before ${termLabel(ord)}`);
});

test('Summer terms are used only when enabled, and respect the Summer cap', () => {
  const opts = CASES['Fitness Wellness, standard'];
  const base = planFor(opts).plan;
  const withSummer = planFor({ ...opts, settings: { includeSummer: true, summerCredits: 6 } }).plan;
  const summers = withSummer.terms.filter((t) => seasonOf(t.ord) === 'summer');
  assert.ok(summers.length > 0);
  for (const t of summers) {
    assert.ok(t.majorUnits <= 6);
    assert.equal(t.reserved, 0);
    assert.ok(t.items.every((i) => i.kind === 'course'), 'elective slots stay in Fall/Spring');
  }
  assert.equal(withSummer.validation.ok, true);
  assert.deepEqual(withSummer.unplaced, []);
  const last = (p) => p.terms[p.terms.length - 1].ord;
  assert.ok(last(withSummer) <= last(base));
});

test('reserved credits reduce the major load per term', () => {
  const opts = CASES['Public Health, coursework track'];
  const heavy = planFor({ ...opts, settings: { targetCredits: 15, reservedCredits: 0 } }).plan;
  const light = planFor({ ...opts, settings: { targetCredits: 15, reservedCredits: 9 } }).plan;
  for (const t of light.terms) assert.ok(t.majorUnits <= 6 || t.items.length === 1);
  assert.ok(light.terms.length > heavy.terms.length);
  assert.equal(light.validation.ok, true);
});

test('pins are honored and other courses are planned around them', () => {
  const opts = CASES['Public Health, coursework track'];
  const free = planFor(opts).plan;
  const late = termOrd(2030, 'fall');
  const { model, plan } = planFor({ ...opts, pins: { 'HS 410': late } });
  assert.equal(plan.placements.get('HS 410'), late);
  assert.deepEqual(orderProblems(model, plan), []);
  assert.equal(plan.validation.ok, true);
  assert.notEqual(free.placements.get('HS 410'), late);
});

test('a pin that breaks a prerequisite is reported as an error', () => {
  const { plan } = planFor({ ...CASES['Public Health, coursework track'], pins: { 'HS 404': START } });
  assert.equal(plan.placements.get('HS 404'), START);
  assert.equal(plan.validation.ok, false);
  assert.ok(plan.validation.violations.some((v) => v.level === 'error' && v.id === 'HS 404'));
});

test('manual moves are re-validated', () => {
  const { model, plan } = planFor(CASES['Public Health, coursework track']);
  const placements = new Map(plan.placements);
  placements.set('HS 306', placements.get('HS 305') + 1); // split a corequisite pair the wrong way
  placements.set('HS 305', START);
  const moved = rebuildPlan(plan, model.planInput, placements);
  assert.equal(moved.validation.ok, false);
  const messages = moved.validation.violations.map((v) => v.message).join('\n');
  assert.match(messages, /HS 305/);
  // Moving a course into a term outside the generated range adds that term to the plan.
  const later = new Map(plan.placements);
  const farAway = termOrd(2033, 'spring');
  later.set('HS 410', farAway);
  const moved2 = rebuildPlan(plan, model.planInput, later);
  assert.ok(moved2.terms.some((t) => t.ord === farAway));
});

test('partial progress: completed and in-progress courses are not planned', () => {
  const status = { 'BIO 181': 'done', 'BIO 201': 'done', 'BIO 201L': 'done', 'HS 200': 'done', 'NTS 135': 'ip', 'STA 270': 'done', 'HS 205': 'ip' };
  const { model, plan } = planFor({ ...CASES['Public Health, coursework track'], status, inputs: { creditsEarned: 45 } });
  for (const code of Object.keys(status)) assert.equal(plan.placements.has(code), false, code);
  assert.deepEqual(plan.unplaced, []);
  assert.deepEqual(orderProblems(model, plan), []);
  assert.equal(plan.validation.ok, true);
  assert.equal(model.planInput.startCredits, 45 + 6, 'in-progress units count toward standing');
  const full = planFor(CASES['Public Health, coursework track']).plan;
  assert.ok(plan.terms.length <= full.terms.length);
});

test('a zero major load places nothing and explains why', () => {
  const { plan } = planFor({ ...CASES['Allied Health'], settings: { targetCredits: 6, reservedCredits: 6 } });
  assert.equal(plan.placements.size, 0);
  assert.ok(plan.unplaced.length > 0);
  for (const u of plan.unplaced) assert.ok(u.reasons.length > 0);
});

test('placeholders for elective slots appear only in Fall or Spring', () => {
  const { plan } = planFor({ ...CASES['Allied Health'], settings: { includeSummer: true, includeWinter: true } });
  const slots = [...plan.placements].filter(([id]) => id.includes('#'));
  assert.equal(slots.length, 3, 'Allied Health: 9 units of electives = three 3-unit slots');
  for (const [, ord] of slots) assert.ok(isMainTerm(ord));
});

test('the default ordering puts the Year 1 Fall courses of the progression plan first', () => {
  const { model } = planFor(CASES['Nutrition, DPD, CHM 230, PSY 230']);
  const plan = generatePlan(model.planInput, { strategies: [STRATEGIES[0]] });
  const first = plan.terms[0].items.map((i) => i.id).sort();
  assert.deepEqual(first, ['BIO 181', 'BIO 181L', 'HS 200']);
});

test('the chosen plan finishes no later than any single ordering', () => {
  for (const opts of Object.values(CASES)) {
    const { model, plan } = planFor(opts);
    const end = (p) => Math.max(...p.placements.values());
    for (const strategy of STRATEGIES) {
      const alt = generatePlan(model.planInput, { strategies: [strategy] });
      assert.ok(alt.unplaced.length > plan.unplaced.length || end(plan) <= end(alt), `${strategy.id} finishes earlier`);
    }
  }
});

test('when standing can never be reached, courses are still placed, with a standing warning', () => {
  // No credits entered and nothing reserved: only major units count toward standing,
  // and the Public Health major alone is under 90 units, so HS 417 (senior) cannot qualify.
  const { model, plan } = planFor({ ...CASES['Public Health, coursework track'], settings: { reservedCredits: 0 } });
  assert.deepEqual(plan.unplaced, []);
  assert.deepEqual(orderProblems(model, plan), []);
  assert.equal(plan.validation.ok, true);
  assert.ok(plan.validation.violations.some((v) => v.id === 'HS 417' && v.level === 'warning' && /Senior standing/.test(v.message)));
});

test('after refinement, introductory courses stay early even when a faster ordering wins', () => {
  // With 9 units a term, the longest-chain ordering finishes Nutrition a term sooner but on
  // its own pushes HS 200 and NTS 159 late; the refinement pass swaps them back.
  const { plan } = planFor({ ...CASES['Nutrition, DPD, CHM 230, PSY 230'] });
  const index = new Map(plan.terms.map((t, i) => [t.ord, i]));
  assert.equal(index.get(plan.placements.get('HS 200')), 0);
  assert.ok(index.get(plan.placements.get('NTS 159')) <= 3);
  assert.equal(plan.validation.ok, true);
});
