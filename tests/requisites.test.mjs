// Truth tables for the requisite evaluator, using the encoded logic of real courses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, normalize, describe, withLinks, courseAtoms, referencedCourses, matchesCourseSpec, combineAll, combineAny, unmetLeaves, assumedLeaves, activeFlags, MET, UNMET, ASSUMED } from '../js/requisites.js';
import { nowContext } from '../js/requirements.js';
import { loadDataSync } from './helpers.mjs';

const data = loadDataSync();
const thresholds = data.meta.classStanding;

/** Evaluate a course's requisites for a student who has completed `done`. */
function check(code, { done = [], other = [], programId = null, inputs = {}, credits = 0 } = {}) {
  const ctx = nowContext({ done: new Set(done), other: new Set(other), programId, inputs, standingThresholds: thresholds, credits });
  return evaluate(data.catalog.get(code).req, ctx).status;
}

test('three-valued combinators', () => {
  assert.equal(combineAll([MET, MET]), MET);
  assert.equal(combineAll([MET, ASSUMED]), ASSUMED);
  assert.equal(combineAll([ASSUMED, UNMET]), UNMET);
  assert.equal(combineAny([UNMET, ASSUMED]), ASSUMED);
  assert.equal(combineAny([UNMET, MET, ASSUMED]), MET);
  assert.equal(combineAny([UNMET, UNMET]), UNMET);
  assert.equal(combineAll([]), MET);
  assert.equal(combineAny([]), MET);
});

test('normalize turns shorthand strings into "before" course atoms', () => {
  assert.deepEqual(normalize('BIO 181'), { course: 'BIO 181', timing: 'before' });
  assert.deepEqual(normalize({ course: 'BIO 201L', timing: 'with' }), { course: 'BIO 201L', timing: 'with' });
  assert.deepEqual(normalize({ all: ['A 100', { any: ['B 200'] }] }), { all: [{ course: 'A 100', timing: 'before' }, { any: [{ course: 'B 200', timing: 'before' }] }] });
  assert.equal(normalize(null), null);
});

test('a course with no requisites is always met', () => {
  assert.equal(check('NTS 159'), MET);
});

test('HS 404: HS 205, HS 300, and (STA 270 or PSY 230)', () => {
  assert.equal(check('HS 404'), UNMET);
  assert.equal(check('HS 404', { done: ['HS 205', 'HS 300', 'STA 270'] }), MET);
  assert.equal(check('HS 404', { done: ['HS 205', 'HS 300', 'PSY 230'] }), MET);
  assert.equal(check('HS 404', { done: ['HS 205', 'HS 300'] }), UNMET);
  assert.equal(check('HS 404', { done: ['HS 205', 'STA 270', 'PSY 230'] }), UNMET);
});

test('NTS 325W: courses plus the Foundation English requirement (self-reported, else assumed)', () => {
  const base = ['NTS 135', 'PSY 230', 'HS 200'];
  assert.equal(check('NTS 325W', { done: base, inputs: { englishFoundation: true } }), MET);
  assert.equal(check('NTS 325W', { done: base }), ASSUMED);
  assert.equal(check('NTS 325W', { done: ['NTS 135', 'STA 270', 'HS 200'], inputs: { englishFoundation: true } }), MET);
  assert.equal(check('NTS 325W', { done: ['NTS 135', 'HS 200'], inputs: { englishFoundation: true } }), UNMET);
});

test('CHM 130: math course, ALEKS 50+, or STA 270 before or with', () => {
  assert.equal(check('CHM 130'), UNMET);
  assert.equal(check('CHM 130', { other: ['MAT 114'] }), MET);
  assert.equal(check('CHM 130', { inputs: { aleks: 50 } }), MET);
  assert.equal(check('CHM 130', { inputs: { aleks: 49 } }), UNMET);
  assert.equal(check('CHM 130', { done: ['STA 270'] }), MET);
});

test('FW 321: Allied Health enrollment, or PSY 101 and (HS 200 or HS 205)', () => {
  assert.equal(check('FW 321', { programId: 'HSAHBS' }), MET);
  assert.equal(check('FW 321', { programId: 'HSFITWBS' }), UNMET);
  assert.equal(check('FW 321', { programId: 'HSFITWBS', done: ['PSY 101', 'HS 205'] }), MET);
  assert.equal(check('FW 321', { programId: 'HSFITWBS', done: ['PSY 101', 'HS 200'] }), MET);
  assert.equal(check('FW 321', { programId: 'HSFITWBS', done: ['PSY 101'] }), UNMET);
  assert.equal(check('FW 321', { programId: 'HSFITWBS', done: ['HS 200', 'HS 205'] }), UNMET);
});

test('HS 300: (BIO 202 and BIO 202L) before or with, or Allied Health enrollment', () => {
  assert.equal(check('HS 300'), UNMET);
  assert.equal(check('HS 300', { programId: 'HSAHBS' }), MET);
  assert.equal(check('HS 300', { done: ['BIO 202', 'BIO 202L'] }), MET);
  assert.equal(check('HS 300', { done: ['BIO 202'] }), UNMET);
});

test('PRM 358: PRM 220 and PRM 350, or a minor this tool does not track, or the Public Health BS', () => {
  assert.equal(check('PRM 358'), UNMET);
  assert.equal(check('PRM 358', { programId: 'HPBSX' }), MET);
  assert.equal(check('PRM 358', { other: ['PRM 220', 'PRM 350'] }), MET);
  assert.equal(check('PRM 358', { other: ['PRM 220'] }), UNMET);
});

test('SOC 315: any 100/200-level SOC or AIS course', () => {
  assert.equal(check('SOC 315'), UNMET);
  assert.equal(check('SOC 315', { other: ['SOC 101'] }), MET);
  assert.equal(check('SOC 315', { other: ['AIS 150'] }), MET);
  assert.equal(check('SOC 315', { other: ['SOC 318'] }), UNMET, 'a 300-level SOC course does not count');
  assert.equal(check('SOC 315', { other: ['PSY 101'] }), UNMET);
});

test('HS 408: milestone and consent cannot be checked, so the result is "assumed"', () => {
  assert.equal(check('HS 408', { programId: 'HPBSX' }), ASSUMED);
  assert.equal(check('HS 408', { programId: 'HSAHBS' }), ASSUMED);
  const ctx = nowContext({ done: new Set(), programId: 'HSAHBS', standingThresholds: thresholds });
  const labels = assumedLeaves(evaluate(data.catalog.get('HS 408').req, ctx)).map((r) => r.label);
  assert.deepEqual(labels, ['Instructor consent'], 'the milestone is moot once the Allied Health route is met');
});

test('NTS 456C: senior standing uses the 90-unit threshold', () => {
  const done = ['NTS 325W', 'NTS 335', 'NTS 355', 'NTS 415'];
  assert.equal(check('NTS 456C', { done, credits: 89 }), UNMET);
  assert.equal(check('NTS 456C', { done, credits: 90 }), MET);
});

test('FW 408 raises the FW 306 alias flag only when FW 306 is what satisfies it', () => {
  const req = data.catalog.get('FW 408').req;
  const all = referencedCourses(req).filter((c) => c !== 'FW 406');
  const ctx = (done) => nowContext({ done: new Set(done), standingThresholds: thresholds });
  const viaAlias = evaluate(req, ctx(all));
  assert.equal(viaAlias.status, MET);
  assert.equal(activeFlags(viaAlias).length, 1);
  const via406 = evaluate(req, ctx([...all.filter((c) => c !== 'FW 306'), 'FW 406']));
  assert.equal(via406.status, MET);
  assert.equal(activeFlags(via406).length, 0);
});

test('unmetLeaves reports an unmet "one of" as a single item', () => {
  const ctx = nowContext({ done: new Set(['HS 205', 'HS 300']), standingThresholds: thresholds });
  const leaves = unmetLeaves(evaluate(data.catalog.get('HS 404').req, ctx));
  assert.equal(leaves.length, 1);
  assert.equal(leaves[0].kind, 'any');
  assert.match(leaves[0].label, /STA 270 OR PSY 230/);
});

test('corequisite helpers', () => {
  assert.deepEqual(withLinks(data.catalog.get('BIO 201').req), ['BIO 201L']);
  assert.deepEqual(withLinks(data.catalog.get('HS 306').req), ['HS 305']);
  assert.deepEqual(withLinks(data.catalog.get('HS 404').req), []);
  assert.deepEqual(courseAtoms(data.catalog.get('BIO 201L').req), [{ course: 'BIO 201', timing: 'beforeOrWith' }]);
});

test('matchesCourseSpec', () => {
  assert.equal(matchesCourseSpec('HS 390W', { subjects: ['HS', 'FW'], minNumber: 300 }), true);
  assert.equal(matchesCourseSpec('HS 250', { subjects: ['HS', 'FW'], minNumber: 300 }), false);
  assert.equal(matchesCourseSpec('NTS 135', { subjects: ['HS'] }), false);
  assert.equal(matchesCourseSpec('SOC 201', { subjects: ['SOC'], levels: [100, 200] }), true);
  assert.equal(matchesCourseSpec('not a code', { subjects: ['SOC'] }), false);
});

test('describe gives readable text with parentheses where needed', () => {
  assert.equal(describe(data.catalog.get('HS 404').req), 'HS 205 AND HS 300 AND (STA 270 OR PSY 230)');
  assert.equal(describe(data.catalog.get('BIO 201L').req), 'BIO 201 (pre- or corequisite)');
});
