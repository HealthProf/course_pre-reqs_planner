import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, sanitizeState, encodeShare, decodeShare, exportFile, importFile, loadState, saveState, clearState } from '../js/state.js';

const programIds = ['HPBSX', 'HSNUFBS', 'HSFITWBS', 'HSAHBS'];

function sample() {
  const s = defaultState();
  s.programId = 'HSNUFBS';
  s.choices = { chem: 'chm230', stats: 'psy230', option: 'dpd' };
  s.picks = { option: ['NTS 408'] };
  s.extras = ['PSY 240'];
  s.status = { 'BIO 181': 'done', 'HS 200': 'ip' };
  s.otherCourses = ['MAT 114', 'SOC 101'];
  s.inputs = { creditsEarned: 32, englishFoundation: true, mathFoundation: false, aleks: 55 };
  s.settings = { ...s.settings, startTerm: 2027 * 4 + 2, targetCredits: 16, reservedCredits: 5, includeSummer: true };
  s.unitChoices = { 'NTS 408': 6 };
  s.pins = { 'NTS 159': 2028 * 4 };
  return s;
}

test('sanitizeState keeps a well-formed state unchanged', () => {
  const s = sample();
  assert.deepEqual(sanitizeState(JSON.parse(JSON.stringify(s)), { programIds }), s);
});

test('sanitizeState drops unknown keys and malformed values', () => {
  const s = sanitizeState(
    {
      programId: 'NOPE',
      evil: '<script>',
      status: { 'BIO 181': 'done', 'bad code': 'done', 'HS 200': 'maybe' },
      extras: ['PSY 240', 42, 'not a course', 'PSY 240'],
      inputs: { creditsEarned: 9999, aleks: -5, englishFoundation: 'yes' },
      settings: { targetCredits: 100, reservedCredits: -1, includeSummer: 'true', startTerm: 'soon' },
      pins: { 'HS 410': 12 },
    },
    { programIds },
  );
  const d = defaultState();
  assert.equal(s.programId, null);
  assert.equal('evil' in s, false);
  assert.deepEqual(s.status, { 'BIO 181': 'done' });
  assert.deepEqual(s.extras, ['PSY 240']);
  assert.equal(s.inputs.creditsEarned, null);
  assert.equal(s.inputs.aleks, null);
  assert.equal(s.inputs.englishFoundation, false);
  assert.equal(s.settings.targetCredits, d.settings.targetCredits);
  assert.equal(s.settings.reservedCredits, d.settings.reservedCredits);
  assert.equal(s.settings.includeSummer, false);
  assert.equal(s.settings.startTerm, null);
  assert.deepEqual(s.pins, {});
});

test('sanitizeState handles non-objects', () => {
  assert.deepEqual(sanitizeState(null), defaultState());
  assert.deepEqual(sanitizeState([1, 2]), defaultState());
  assert.deepEqual(sanitizeState('x'), defaultState());
});

test('share links round-trip (compressed)', async () => {
  const s = sample();
  const token = await encodeShare(s);
  assert.equal(token[0], 'z');
  assert.match(token, /^[A-Za-z0-9_-]+$/, 'URL-safe characters only');
  assert.deepEqual(await decodeShare(token, { programIds }), s);
});

test('share links round-trip (uncompressed fallback)', async () => {
  const s = sample();
  const json = Buffer.from(JSON.stringify(s)).toString('base64url');
  assert.deepEqual(await decodeShare('j' + json, { programIds }), s);
});

test('invalid share links are rejected', async () => {
  await assert.rejects(decodeShare('', { programIds }));
  await assert.rejects(decodeShare('q' + 'abc', { programIds }));
  await assert.rejects(decodeShare('j' + Buffer.from('not json').toString('base64url'), { programIds }));
  await assert.rejects(decodeShare('z' + 'x'.repeat(20001), { programIds }));
});

test('export and import files round-trip and carry the notice', () => {
  const s = sample();
  const file = exportFile(s, { dataVersion: '2026-12-04' });
  assert.match(file.notice, /Unofficial/);
  assert.match(file.notice, /advisor/);
  assert.deepEqual(importFile(JSON.stringify(file), { programIds }), s);
  assert.deepEqual(importFile(JSON.stringify(s), { programIds }), s, 'a bare state is accepted too');
  assert.throws(() => importFile('{not json', { programIds }));
});

test('localStorage helpers tolerate missing or failing storage', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const s = sample();
  saveState(s, storage);
  assert.deepEqual(loadState(storage, { programIds }), s);
  clearState(storage);
  assert.deepEqual(loadState(storage, { programIds }), defaultState());
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
  assert.deepEqual(loadState(broken), defaultState());
  assert.doesNotThrow(() => saveState(s, broken));
  assert.deepEqual(loadState(undefined), defaultState());
});
