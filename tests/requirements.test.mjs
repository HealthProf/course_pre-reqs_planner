import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDataSync } from './helpers.mjs';
import { programTargets, computeNeeds, unitsFor, groupProgress, activeGroups } from '../js/requirements.js';

const data = loadDataSync();
const thresholds = data.meta.classStanding;

function needsFor(programId, choices, { done = [], other = [], inputs = {}, extras = [] } = {}) {
  const program = data.programs[programId];
  const t = programTargets(program, data.catalog, { choices });
  return { t, ...computeNeeds({ catalog: data.catalog, targets: t.targets, extras, done: new Set(done), other: new Set(other), programId, inputs, standingThresholds: thresholds }) };
}

test('unitsFor: overrides, student choices, and variable-unit defaults', () => {
  assert.equal(unitsFor('HS 408', data.catalog), 3, 'HS 408 is 1-9 units; defaults to 3');
  assert.equal(unitsFor('HS 408', data.catalog, { unitChoices: { 'HS 408': 6 } }), 6);
  assert.equal(unitsFor('HS 408', data.catalog, { unitChoices: { 'HS 408': 20 } }), 3, 'out-of-range choices are ignored');
  assert.equal(unitsFor('FW 408', data.catalog, { overrides: { 'FW 408': 9 } }), 9);
  assert.equal(unitsFor('CHM 130', data.catalog), 4);
  assert.equal(unitsFor('XYZ 999', data.catalog), 3, 'unknown courses count as 3 units');
});

test('activeGroups follows the selected options only', () => {
  const p = data.programs.HPBSX;
  const ids = (choices) => activeGroups(p, choices).map((g) => g.group.id);
  assert.ok(!ids({}).includes('track-ot'));
  assert.ok(ids({ track: 'ot' }).includes('track-ot'));
});

test('a missing choice is reported; the OT track asks for the PSY statistics route', () => {
  assert.ok(needsFor('HPBSX', {}).t.issues.some((i) => i.level === 'action'));
  assert.ok(needsFor('HPBSX', { stats: 'sta', track: 'ot' }).t.issues.some((i) => i.level === 'warning'));
});

test('Fitness Wellness pulls in CHM 151 (for BIO 338) and FW 343 (for FW 430)', () => {
  const { needed, unresolved } = needsFor('HSFITWBS', { pathway: 'standard' });
  assert.ok(needed.get('CHM 151').some((r) => r.type === 'prerequisite' && r.for === 'BIO 338'));
  assert.ok(needed.get('FW 343').some((r) => r.type === 'prerequisite' && r.for === 'FW 430'));
  assert.ok(!needed.has('FW 406'), 'the retired FW 406 is not added; FW 306 is already required');
  assert.ok(unresolved.some((u) => u.course === 'CHM 151'), 'CHM 151 math readiness is flagged, not planned');
  for (const code of needed.keys()) assert.ok(!code.startsWith('MAT 1') || code === 'MAT 125', `${code} should not be auto-added`);
});

test('Allied Health pulls in HS 205 and chooses PSY 230 over STA 270 for HS 404, with a note', () => {
  const { needed, routeNotes } = needsFor('HSAHBS', {});
  assert.ok(needed.has('HS 205'));
  assert.ok(needed.has('PSY 230'));
  assert.ok(needed.has('PSY 101'));
  assert.ok(!needed.has('STA 270'));
  assert.ok(!needed.has('BIO 202'), 'HS 300 is met through Allied Health enrollment');
  assert.ok(routeNotes.some((n) => n.course === 'HS 404'));
});

test('a route already satisfied is preferred', () => {
  const { needed } = needsFor('HSAHBS', {}, { done: ['STA 270'] });
  assert.ok(!needed.has('PSY 230'));
  assert.ok(!needed.has('STA 270'));
});

test('an ALEKS score resolves the math route for CHM 130', () => {
  const without = needsFor('HSNUFBS', { chem: 'chm230', stats: 'psy230', option: 'dpd' });
  assert.ok(without.unresolved.some((u) => u.course === 'CHM 130'));
  const withAleks = needsFor('HSNUFBS', { chem: 'chm230', stats: 'psy230', option: 'dpd' }, { inputs: { aleks: 55 } });
  assert.ok(!withAleks.unresolved.some((u) => u.course === 'CHM 130'));
});

test('completed courses drop out; extras are added with their prerequisites', () => {
  const { needed } = needsFor('HSAHBS', {}, { done: ['HS 300', 'HS 205'], extras: ['NTS 325W'] });
  assert.ok(!needed.has('HS 300'));
  assert.ok(!needed.has('HS 205'));
  assert.ok(needed.get('NTS 325W').some((r) => r.type === 'extra'));
  assert.ok(needed.has('NTS 135'));
});

test('no-program mode: only extras and their prerequisites; corequisite pairs are a plannable route', () => {
  const { needed } = computeNeeds({ catalog: data.catalog, targets: new Map(), extras: ['HS 404'], done: new Set(), standingThresholds: thresholds });
  assert.deepEqual([...needed.keys()].sort(), ['BIO 181', 'BIO 201', 'BIO 201L', 'BIO 202', 'BIO 202L', 'HS 205', 'HS 300', 'HS 404', 'PSY 101', 'PSY 230']);
});

test('resolved requisites contain only the chosen routes', () => {
  const { resolved } = needsFor('HSAHBS', {});
  const walk = (n) => {
    if (!n) return;
    assert.ok(!n.any, 'no "one of" nodes remain after route choice');
    (n.all || []).forEach(walk);
  };
  for (const expr of resolved.values()) walk(expr);
});

test('groupProgress counts completed and in-progress units', () => {
  const p = data.programs.HSAHBS;
  const t = programTargets(p, data.catalog, { picks: { 'upper-elective': ['HS 311'] } });
  const status = { 'HS 300': 'done', 'HS 320': 'ip', 'HS 311': 'done' };
  const core = groupProgress(p.requirements[0], { catalog: data.catalog, statusOf: (c) => status[c], targets: t.targets });
  assert.equal(core.done, 3);
  assert.equal(core.ip, 3);
  const elective = groupProgress(p.requirements[1], { catalog: data.catalog, statusOf: (c) => status[c], targets: t.targets, placeholders: t.placeholders });
  assert.equal(elective.required, 9);
  assert.equal(elective.done, 3);
  assert.equal(elective.openSlots.length, 2);
});
