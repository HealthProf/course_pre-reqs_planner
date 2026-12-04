// Builds the in-memory catalog from the data files. buildCatalog() and
// buildProgramHints() are pure so tests can use them; loadData() fetches the
// files in the browser.

import { normalize } from './requisites.js';
import { parseTermLabel, seasonOf } from './terms.js';

export function parseUnits(text) {
  if (text == null) return null;
  const m = /^(\d+)(?:-(\d+))?$/.exec(String(text).trim());
  if (!m) return null;
  const min = Number(m[1]);
  const max = m[2] ? Number(m[2]) : min;
  return { min, max };
}

/** Merge the catalog snapshot with the hand-encoded requisite logic. */
export function buildCatalog(snapshot, logic) {
  const catalog = new Map();
  for (const [code, snap] of Object.entries(snapshot.courses)) {
    const lg = logic.courses[code];
    if (!lg) throw new Error(`No requisite logic for ${code}`);
    const seasons = new Set((snap.sections || []).map((s) => seasonOf(parseTermLabel(s))));
    catalog.set(code, {
      code,
      title: snap.title,
      units: parseUnits(snap.units),
      unitsText: snap.units,
      offered: [...seasons],
      sectionsListed: snap.sections || [],
      noSectionsOffered: !!snap.noSectionsOffered || (snap.sections || []).length === 0,
      req: normalize(lg.req),
      requisiteText: lg.textOverride || snap.requisiteText || null,
      notes: [...(lg.notes || [])],
      attributes: snap.attributes || null,
      catalogUrl: snap.url,
      scope: snap.scope,
      autoAdd: lg.autoAdd !== false,
    });
  }
  return catalog;
}

/** Plan index: Year 1 Fall = 0, Year 1 Spring = 1, ... Year 4 Spring = 7. */
export function planIndex(year, season) {
  return (year - 1) * 2 + (season === 'Spring' ? 1 : season === 'Fall' ? 0 : 0.5);
}

const NON_MAJOR = /^(General Studies|Foundation|General Elective)/i;

/**
 * From a parsed progression plan: the earliest plan index for each named course,
 * the plan indices of generic slots mapped to requirement groups, and the typical
 * number of non-major units per term.
 */
export function buildProgramHints(program, planData) {
  const courseIndex = {};
  const groupIndex = {};
  const termNonMajor = [];
  const aliases = program.planAliases || {};
  for (const term of planData.terms) {
    const idx = planIndex(term.year, term.season);
    let nonMajor = 0;
    for (const row of term.rows) {
      const units = parseFloat(row.units) || 0;
      if (row.code) {
        const code = aliases[row.code] || row.code;
        if (courseIndex[code] == null || idx < courseIndex[code]) courseIndex[code] = idx;
      } else if (program.planSlots && program.planSlots[row.label]) {
        // One entry per slot, so the n-th open elective slot can follow the n-th plan slot.
        for (const g of program.planSlots[row.label]) (groupIndex[g] ||= []).push(idx);
      } else if (NON_MAJOR.test(row.label)) {
        nonMajor += units;
      }
    }
    termNonMajor.push(nonMajor);
  }
  for (const g of Object.keys(groupIndex)) groupIndex[g].sort((a, b) => a - b);
  const avg = termNonMajor.length ? termNonMajor.reduce((a, b) => a + b, 0) / termNonMajor.length : 0;
  return { courseIndex, groupIndex, avgNonMajorUnits: Math.round(avg * 10) / 10 };
}

/** Browser loader. */
export async function loadData(base = 'data/') {
  const get = async (p) => {
    const res = await fetch(base + p, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Could not load ${p} (${res.status})`);
    return res.json();
  };
  const [meta, snapshot, logic, plans] = await Promise.all([
    get('meta.json'),
    get('source/catalog-snapshot.json'),
    get('requisite-logic.json'),
    get('source/progression-plans.json'),
  ]);
  const programs = {};
  await Promise.all(
    meta.programs.map(async ({ id, file }) => {
      programs[id] = await get(file);
    }),
  );
  return assemble({ meta, snapshot, logic, plans, programs });
}

export function assemble({ meta, snapshot, logic, plans, programs }) {
  const catalog = buildCatalog(snapshot, logic);
  const hints = {};
  for (const [id, program] of Object.entries(programs)) {
    hints[id] = plans.plans[id] ? buildProgramHints(program, plans.plans[id]) : { courseIndex: {}, groupIndex: {}, avgNonMajorUnits: 0 };
  }
  return { meta, catalog, programs, hints, snapshotDate: snapshot.fetchedAt };
}
