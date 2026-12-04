// Checks that the hand-encoded data agrees with the catalog snapshot and with itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson, loadDataSync } from './helpers.mjs';
import { normalize, nodeKind, referencedCourses, courseAtoms } from '../js/requisites.js';
import { programTargets, unitsFor } from '../js/requirements.js';

const snapshot = readJson('data/source/catalog-snapshot.json');
const logic = readJson('data/requisite-logic.json').courses;
const plans = readJson('data/source/progression-plans.json').plans;
const data = loadDataSync();
const programIds = Object.keys(data.programs);

/**
 * Course codes named in catalog requisite text. A bare number after a full code
 * inherits its subject ("BIO 181, 181L"; "PSY 101 or 101H").
 */
export function codesInText(text) {
  const out = [];
  const re = /\b([A-Z]{2,4})?\s?(\d{3}[A-Z]?)\b/g;
  let subject = null;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) subject = m[1];
    else if (!subject) continue;
    const code = `${m[1] || subject} ${m[2]}`;
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

// Known, documented differences between the catalog text and the encoded tree.
const TEXT_ONLY = {
  'STA 275': ['STA 270'], // "Not open to students who have taken STA 270": an exclusion, not a requisite
};
const TREE_ONLY = {
  'FW 408': ['FW 306'], // FW 406 no longer exists; FW 306 is accepted with an advisor flag
};

test('codesInText expands shorthand', () => {
  assert.deepEqual(codesInText('BIO 181, 181L and PSY 101 or 101H'), ['BIO 181', 'BIO 181L', 'PSY 101', 'PSY 101H']);
  assert.deepEqual(codesInText('ALEKS 50+ or MAT 102X taken Fall 2013'), ['MAT 102X']);
});

test('every snapshot course was found in the catalog and has encoded logic, and vice versa', () => {
  for (const [code, c] of Object.entries(snapshot.courses)) {
    assert.equal(c.found, true, `${code} was not found in the catalog`);
    assert.ok(c.title, `${code} has no title`);
    assert.ok(logic[code], `${code} has no entry in requisite-logic.json`);
  }
  for (const code of Object.keys(logic)) assert.ok(snapshot.courses[code], `${code} is in requisite-logic.json but not in the snapshot`);
});

test('units parse for every course', () => {
  for (const c of data.catalog.values()) {
    assert.ok(c.units, `${c.code}: could not parse units "${c.unitsText}"`);
    assert.ok(c.units.min >= 0 && c.units.max >= c.units.min && c.units.max <= 12, `${c.code}: odd units ${c.unitsText}`);
  }
});

test('every requisite node is a known kind and every course atom has a valid timing', () => {
  for (const [code, lg] of Object.entries(logic)) {
    (function walk(n) {
      if (n == null) return;
      n = normalize(n);
      const kind = nodeKind(n); // throws on unknown nodes
      if (kind === 'course') assert.ok(['before', 'beforeOrWith', 'with'].includes(n.timing), `${code}: bad timing ${n.timing}`);
      if (kind === 'program') assert.ok(programIds.includes(n.program), `${code}: unknown program ${n.program}`);
      if (kind === 'standing') assert.ok(['sophomore', 'junior', 'senior'].includes(n.standing));
      if (kind === 'all') n.all.forEach(walk);
      if (kind === 'any') n.any.forEach(walk);
    })(lg.req);
  }
});

test('course codes in the catalog requisite text match the encoded tree', () => {
  for (const [code, lg] of Object.entries(logic)) {
    const text = lg.textOverride || snapshot.courses[code].requisiteText || '';
    const fromText = new Set(codesInText(text));
    const fromTree = new Set(referencedCourses(lg.req));
    const textOnly = [...fromText].filter((c) => !fromTree.has(c));
    const treeOnly = [...fromTree].filter((c) => !fromText.has(c));
    assert.deepEqual(textOnly, TEXT_ONLY[code] || [], `${code}: named in the catalog text but not encoded`);
    assert.deepEqual(treeOnly, TREE_ONLY[code] || [], `${code}: encoded but not named in the catalog text`);
  }
});

test('a course has requisites (in its requisite field or description) exactly when it has an encoded tree', () => {
  // MAT 100's only requisite is a placement ceiling (score below 30), which restricts who may
  // enroll rather than requiring anything; it is kept as a note.
  const placementCeiling = new Set(['MAT 100']);
  for (const [code, lg] of Object.entries(logic)) {
    const snap = snapshot.courses[code];
    // "Recommended: ..." sentences in a description are advice, not requisites.
    const fromDescription = (snap.descriptionRequisiteNotes || []).filter((n) => !/^Recommended/i.test(n));
    const hasText = !!(lg.textOverride || snap.requisiteText) || fromDescription.length > 0;
    if (placementCeiling.has(code)) {
      assert.equal(lg.req, null);
      continue;
    }
    assert.equal(hasText, lg.req != null, `${code}: text and tree disagree about whether requisites exist`);
  }
});

test('no prerequisite cycles', () => {
  // "before" edges must be acyclic. Same-term edges (corequisites) may point both ways.
  const edges = new Map();
  for (const [code, lg] of Object.entries(logic)) {
    edges.set(code, courseAtoms(lg.req).filter((a) => a.timing === 'before').map((a) => a.course));
  }
  const state = new Map();
  const visit = (c, path) => {
    if (state.get(c) === 'done') return;
    assert.notEqual(state.get(c), 'active', `prerequisite cycle: ${[...path, c].join(' -> ')}`);
    state.set(c, 'active');
    for (const d of edges.get(c) || []) visit(d, [...path, c]);
    state.set(c, 'done');
  };
  for (const c of edges.keys()) visit(c, []);
});

test('every course a program names exists in the catalog', () => {
  for (const [id, p] of Object.entries(data.programs)) {
    const named = [];
    (function walk(groups) {
      for (const g of groups) {
        named.push(...(g.courses || []), ...(g.from || []), ...Object.keys(g.unitsOverride || {}), ...Object.keys(g.maxUnits || {}));
        for (const list of g.fromLists || []) {
          assert.ok(p.electiveLists?.[list], `${id}: unknown elective list ${list}`);
        }
        if (g.type === 'chooseOne') g.options.forEach((o) => walk(o.requirements));
      }
    })(p.requirements);
    for (const list of Object.values(p.electiveLists || {})) named.push(...list.courses);
    named.push(...Object.values(p.planAliases || {}));
    for (const c of named) assert.ok(data.catalog.has(c), `${id}: ${c} is not in the catalog snapshot`);
  }
});

test('every course named in a progression plan exists (after aliases) and every plan slot maps to a group', () => {
  for (const [id, plan] of Object.entries(plans)) {
    const p = data.programs[id];
    assert.ok(p, `plan for unknown program ${id}`);
    for (const t of plan.terms) {
      for (const row of t.rows) {
        if (row.code) assert.ok(data.catalog.has((p.planAliases || {})[row.code] || row.code), `${id}: plan names ${row.code}`);
      }
    }
    for (const groups of Object.values(p.planSlots || {})) {
      for (const g of groups) assert.ok(JSON.stringify(p.requirements).includes(`"id":"${g}"`), `${id}: plan slot maps to unknown group ${g}`);
    }
  }
});

/** Every combination of chooseOne selections (including nested ones). */
function allChoices(program) {
  const groups = [];
  (function walk(gs) {
    for (const g of gs) {
      if (g.type === 'chooseOne') {
        groups.push(g);
        g.options.forEach((o) => walk(o.requirements));
      }
    }
  })(program.requirements);
  let out = [{}];
  for (const g of groups) out = out.flatMap((c) => g.options.map((o) => ({ ...c, [g.id]: o.id })));
  return out;
}

test('major unit totals fall within the catalog figures for every option', () => {
  // From each degree page (catalog year 2026-2027). The Public Health range assumes no
  // double counting; courses shared by the statistics choice and the OT track count once here.
  const expected = {
    HPBSX: [71, 80],
    HSNUFBS: [83, 84],
    HSFITWBS: [71, 94],
    HSAHBS: [30, 30],
  };
  for (const [id, p] of Object.entries(data.programs)) {
    const seen = new Set();
    for (const choices of allChoices(p)) {
      const t = programTargets(p, data.catalog, { choices });
      const units = [...t.targets.keys()].reduce((s, c) => s + unitsFor(c, data.catalog, { overrides: t.overrides }), 0) + t.placeholders.reduce((s, x) => s + x.units, 0);
      const [lo, hi] = expected[id];
      assert.ok(units >= lo && units <= hi, `${id} ${JSON.stringify(choices)}: ${units} units, expected ${lo}-${hi}`);
      seen.add(units);
    }
    if (id === 'HSFITWBS') assert.deepEqual([...seen].sort(), [71, 94], 'standard = 71, accelerated = 94');
    if (id === 'HSNUFBS') assert.deepEqual([...seen].sort(), [83, 84], 'CHM 230 = 83, CHM 235 = 84');
  }
});

test('class standing thresholds', () => {
  const s = data.meta.classStanding;
  assert.deepEqual([s.sophomore, s.junior, s.senior], [30, 60, 90]);
});

test('offering seasons come from the snapshot section list', () => {
  assert.deepEqual(data.catalog.get('NTS 335').offered, ['spring']);
  assert.deepEqual(data.catalog.get('CHM 130').offered, ['fall']);
});
