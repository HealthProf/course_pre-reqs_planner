import test from 'node:test';
import assert from 'node:assert/strict';
import { termOrd, termFromOrd, termLabel, seasonOf, isMainTerm, parseTermLabel, defaultStartTerm, termSequence } from '../js/terms.js';

test('term ords follow calendar order', () => {
  const order = [termOrd(2026, 'spring'), termOrd(2026, 'summer'), termOrd(2026, 'fall'), termOrd(2026, 'winter'), termOrd(2027, 'spring')];
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.equal(new Set(order).size, order.length);
});

test('labels round-trip', () => {
  for (const label of ['Fall 2026', 'Winter 2026', 'Spring 2027', 'Summer 2027']) assert.equal(termLabel(parseTermLabel(label)), label);
  assert.deepEqual(termFromOrd(termOrd(2027, 'fall')), { year: 2027, season: 'fall' });
  assert.equal(parseTermLabel('Autumn 2026'), null);
  assert.equal(seasonOf(termOrd(2027, 'summer')), 'summer');
  assert.equal(isMainTerm(termOrd(2027, 'summer')), false);
  assert.equal(isMainTerm(termOrd(2027, 'spring')), true);
});

test('default start term is the next Fall or Spring that has not started', () => {
  const at = (y, m, d) => termLabel(defaultStartTerm(new Date(y, m - 1, d)));
  assert.equal(at(2026, 12, 4), 'Spring 2027');
  assert.equal(at(2027, 1, 5), 'Spring 2027');
  assert.equal(at(2027, 1, 20), 'Fall 2027');
  assert.equal(at(2027, 8, 10), 'Fall 2027');
  assert.equal(at(2027, 9, 1), 'Spring 2028');
});

test('termSequence skips Summer and Winter unless enabled', () => {
  const start = termOrd(2027, 'spring');
  assert.deepEqual(termSequence(start, 3).map(termLabel), ['Spring 2027', 'Fall 2027', 'Spring 2028']);
  assert.deepEqual(termSequence(start, 4, { includeSummer: true }).map(termLabel), ['Spring 2027', 'Summer 2027', 'Fall 2027', 'Spring 2028']);
  assert.deepEqual(termSequence(start, 4, { includeWinter: true }).map(termLabel), ['Spring 2027', 'Fall 2027', 'Winter 2027', 'Spring 2028']);
});
