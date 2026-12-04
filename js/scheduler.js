// Semester planner: a list-scheduling heuristic, plus a validator that checks any
// plan (generated or edited by hand) against requisites, offerings and loads.
//
// Items are the remaining courses plus placeholder slots. Each term:
//   capacity = target credits - credits reserved for gen ed / other courses
//              (Summer and Winter have their own caps and no reservation)
//   a course is eligible when its (route-resolved) requisites are met at that term:
//     prerequisites done in an earlier term, pre- or corequisites done earlier or placed
//     in the same term, class standing reached by the start of the term
//   courses that must be taken together ("with" corequisites) are placed as one bundle.
// Eligible bundles are placed in priority order:
//   1. position in the official progression plan; a prerequisite is pulled at least one
//      plan term ahead of the earliest course that needs it, so prerequisites that the
//      plan does not name still come early enough
//   2. longest chain of later courses that depend on it (unlocks bottlenecks first)
//   3. courses offered in fewer seasons first (so a Fall-only course is not crowded out)
//   4. course code

import { evaluate, unmetLeaves, assumedLeaves, activeFlags, withLinks, courseAtoms, matchesCourseSpec, MET, UNMET, ASSUMED } from './requisites.js';
import { termSequence, termLabel, seasonOf, isMainTerm } from './terms.js';

export const MAX_TERMS = 20;

export const DEFAULT_SETTINGS = {
  startTerm: null,
  targetCredits: 15,
  reservedCredits: 6,
  includeSummer: false,
  summerCredits: 6,
  includeWinter: false,
  winterCredits: 3,
  useOfferings: true,
};

export function capacityFor(ord, settings) {
  const s = seasonOf(ord);
  if (s === 'summer') return settings.summerCredits;
  if (s === 'winter') return settings.winterCredits;
  return Math.max(0, settings.targetCredits - settings.reservedCredits);
}

export function reservedFor(ord, settings) {
  return isMainTerm(ord) ? Math.min(settings.reservedCredits, settings.targetCredits) : 0;
}

/**
 * Build the evaluation context for a term.
 * placements: Map(itemId -> ord). For courses, itemId is the course code.
 */
function termContext(ord, env, placements, { relaxStanding = false } = {}) {
  const { done, other, programId, inputs, standingThresholds, startCredits, settings, unitsOf } = env;
  const creditsAtStart = () => {
    let total = startCredits;
    for (const [id, p] of placements) if (p < ord) total += unitsOf(id);
    for (const t of env.planTerms) if (t < ord) total += reservedFor(t, settings);
    return total;
  };
  let cachedCredits = null;
  return {
    course(code, timing) {
      if (done.has(code) || other.has(code)) return MET;
      const p = placements.get(code);
      if (p == null) return UNMET;
      return (timing === 'before' ? p < ord : p <= ord) ? MET : UNMET;
    },
    standing(level) {
      if (relaxStanding) return MET;
      if (cachedCredits == null) cachedCredits = creditsAtStart();
      return cachedCredits >= standingThresholds[level] ? MET : UNMET;
    },
    program: (id) => id === programId,
    foundation: (kind) => (inputs[kind === 'english' ? 'englishFoundation' : 'mathFoundation'] ? MET : ASSUMED),
    placement: (test, min) => (test === 'ALEKS' && Number(inputs.aleks) >= min ? MET : UNMET),
    anyCourseIn(spec) {
      if ([...done, ...other].some((c) => matchesCourseSpec(c, spec))) return MET;
      for (const [id, p] of placements) if (p < ord && matchesCourseSpec(id, spec)) return MET;
      return UNMET;
    },
  };
}

function offeredIn(item, ord, catalog) {
  if (item.kind !== 'course') return true;
  const c = catalog.get(item.code);
  if (!c || c.noSectionsOffered || c.offered.length === 0) return true; // unknown: do not block
  return c.offered.includes(seasonOf(ord));
}

/** Group items into bundles that must share a term. */
function buildBundles(items, resolved) {
  const parent = new Map(items.map((i) => [i.id, i.id]));
  const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
  const union = (a, b) => parent.set(find(a), find(b));
  for (const it of items) {
    if (it.kind !== 'course') continue;
    for (const w of withLinks(resolved.get(it.code))) if (parent.has(w)) union(it.id, w);
  }
  const groups = new Map();
  for (const it of items) {
    const r = find(it.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(it);
  }
  return [...groups.values()];
}

/**
 * Priority data for each item:
 *   chain:  length of the longest chain of remaining courses that depend on it
 *   target: its progression-plan position, pulled earlier so a prerequisite sits at least
 *           one plan term before the earliest course that needs it (a pre- or corequisite
 *           may share that term). Items not in the plan inherit a target this way.
 */
function priorities(items, resolved) {
  const ids = new Set(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const dependents = new Map(items.map((i) => [i.id, []]));
  for (const it of items) {
    if (it.kind !== 'course') continue;
    for (const { course, timing } of courseAtoms(resolved.get(it.code))) {
      if (ids.has(course) && course !== it.id) dependents.get(course).push({ id: it.id, gap: timing === 'before' ? 1 : 0, chainStep: timing === 'with' ? 0 : 1 });
    }
  }
  const chainMemo = new Map();
  const targetMemo = new Map();
  const visiting = new Set();
  const chain = (id) => {
    if (chainMemo.has(id)) return chainMemo.get(id);
    if (visiting.has(id)) return 1;
    visiting.add(id);
    const v = 1 + Math.max(0, ...dependents.get(id).map((d) => chain(d.id) - 1 + d.chainStep));
    visiting.delete(id);
    chainMemo.set(id, v);
    return v;
  };
  const target = (id) => {
    if (targetMemo.has(id)) return targetMemo.get(id);
    if (visiting.has(id)) return byId.get(id).hint ?? NO_HINT;
    visiting.add(id);
    const own = byId.get(id).hint ?? NO_HINT;
    const v = Math.min(own, ...dependents.get(id).map((d) => target(d.id) - d.gap));
    visiting.delete(id);
    targetMemo.set(id, v);
    return v;
  };
  return new Map(items.map((i) => [i.id, { chain: chain(i.id), target: target(i.id) }]));
}

const NO_HINT = 99;

/**
 * Orders in which eligible bundles are tried. Each returns a sort key from
 * { target, chain, seasons, code } of a bundle. The first is the default; the others
 * exist because a greedy fill can push a single-season course a whole year later.
 */
export const STRATEGIES = [
  { id: 'progression', label: 'progression-plan order first', key: (k) => [k.target, -k.chain, k.seasons, k.code] },
  { id: 'scarce', label: 'courses offered in fewer seasons first', key: (k) => [k.seasons, k.target, -k.chain, k.code] },
  { id: 'chain', label: 'longest prerequisite chain first', key: (k) => [-k.chain, k.target, k.seasons, k.code] },
];

/**
 * Generate a plan. Tries each strategy and keeps the plan with the fewest unplaced items,
 * then the earliest finishing term, then the fewest warnings; ties go to the default order.
 * input: {
 *   catalog, items: [{ id, kind: 'course'|'placeholder', code?, label, units, hint }],
 *   resolved: Map(code -> expr), done: Set, other: Set, programId, inputs,
 *   standingThresholds, startCredits, settings, pins: { itemId: ord }
 * }
 */
export function generatePlan(input, { strategies = STRATEGIES } = {}) {
  let best = null;
  for (const strategy of strategies) {
    const plan = generateWith(input, strategy);
    if (!best || compareCandidates(plan, best) < 0) best = plan;
  }
  return best;
}

function planScore(plan) {
  const used = [...plan.placements.values()];
  return [plan.unplaced.length, used.length ? Math.max(...used) : 0, plan.validation.violations.length];
}

function compareCandidates(a, b) {
  const sa = planScore(a);
  const sb = planScore(b);
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
  return 0;
}

function generateWith(input, strategy) {
  const settings = { ...DEFAULT_SETTINGS, ...input.settings };
  const { catalog, items, resolved } = input;
  const pins = input.pins || {};
  const byId = new Map(items.map((i) => [i.id, i]));
  const planTerms = termSequence(settings.startTerm, MAX_TERMS, settings);
  const env = { ...input, settings, planTerms: [], unitsOf: (id) => byId.get(id)?.units ?? 0 };

  const bundles = buildBundles(items, resolved);
  const prio = priorities(items, resolved);
  const seasonsOffered = (i) => {
    const c = i.kind === 'course' ? catalog.get(i.code) : null;
    return c && c.offered.length && !c.noSectionsOffered ? c.offered.length : 4;
  };
  const keys = new Map(
    bundles.map((b) => [
      b,
      strategy.key({
        target: Math.min(...b.map((i) => prio.get(i.id).target)),
        chain: Math.max(...b.map((i) => prio.get(i.id).chain)),
        seasons: Math.min(...b.map(seasonsOffered)),
        code: b.map((i) => i.code || i.label).sort()[0],
      }),
    ]),
  );
  const cmp = (a, b) => {
    const ka = keys.get(a);
    const kb = keys.get(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  };
  bundles.sort(cmp);

  const placements = new Map();
  const warnings = [];

  // Pinned items (and their bundle mates) go first.
  for (const b of bundles) {
    const pinned = b.find((i) => pins[i.id] != null);
    if (pinned) for (const i of b) placements.set(i.id, pins[pinned.id]);
  }
  for (const [id, ord] of Object.entries(pins)) {
    if (byId.has(id) && !planTerms.includes(ord)) {
      warnings.push({ level: 'warning', id, message: `${byId.get(id).label} is pinned to ${termLabel(ord)}, which is not one of the planned terms (check the start term and the Summer/Winter settings).` });
    }
  }

  // Fill terms in order. When relaxStanding is set (second pass), class standing is not
  // checked: it only matters when the estimated credits never reach a threshold, for
  // example with no reserved units and no credits entered. validatePlan then warns.
  const fill = (relaxStanding) => {
    const usedTerms = [];
    for (const ord of planTerms) {
      if (bundles.every((b) => b.every((i) => placements.has(i.id)))) break;
      env.planTerms = relaxStanding ? planTerms : usedTerms;
      const cap = capacityFor(ord, settings);
      let load = 0;
      for (const [id, p] of placements) if (p === ord) load += env.unitsOf(id);

      let progress = true;
      while (progress) {
        progress = false;
        for (const b of bundles) {
          if (b.some((i) => placements.has(i.id))) continue;
          const units = b.reduce((s, i) => s + i.units, 0);
          const oversizeAlone = load === 0 && units > cap && cap > 0;
          if (load + units > cap && !oversizeAlone) continue;
          if (settings.useOfferings && !b.every((i) => offeredIn(i, ord, catalog))) continue;
          if (!isMainTerm(ord) && b.some((i) => i.kind !== 'course')) continue; // keep elective slots in Fall/Spring
          for (const i of b) placements.set(i.id, ord);
          const ctx = termContext(ord, env, placements, { relaxStanding });
          const ok = b.every((i) => i.kind !== 'course' || evaluate(resolved.get(i.code), ctx).status !== UNMET);
          if (!ok) {
            for (const i of b) placements.delete(i.id);
            continue;
          }
          if (oversizeAlone) {
            warnings.push({ level: 'warning', id: b[0].id, message: `${b.map((i) => i.label).join(' + ')} (${units} units) is more than your ${cap}-unit major load, so it has a term to itself (${termLabel(ord)}).` });
          }
          load += units;
          progress = true;
          break; // re-scan from the highest-priority bundle
        }
      }
      usedTerms.push(ord);
    }
  };
  fill(false);
  if (bundles.some((b) => b.some((i) => !placements.has(i.id)))) fill(true);

  env.planTerms = planTerms;
  refineOrder({ bundles, prio, placements, pins, env, items, resolved, catalog, settings });

  const terms = buildTermList(planTerms, placements).map((ord) => termSummary(ord, items, placements, settings));

  const unplaced = items
    .filter((i) => !placements.has(i.id))
    .map((i) => ({ ...i, reasons: explainUnplaced(i, { ...env, planTerms }, placements, settings) }));

  const plan = { terms, placements, unplaced, warnings, settings, strategy: strategy.id };
  plan.validation = validatePlan(plan, input);
  return plan;
}

/**
 * After a plan is built, swap pairs of bundles so that a bundle with an earlier
 * progression-plan target does not sit in a later term than one with a later target,
 * whenever the swap keeps every affected course's requisites, the seasons and the loads
 * valid. This repairs orderings where a faster strategy pushed introductory courses late.
 * Pinned items never move, and the finishing term never gets later. Each swap strictly
 * increases sum(target x term) over bundles, so the loop ends.
 */
function refineOrder({ bundles, prio, placements, pins, env, items, resolved, catalog, settings }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const movable = bundles.filter((b) => b.every((i) => placements.has(i.id)) && !b.some((i) => pins[i.id] != null));
  const target = new Map(movable.map((b) => [b, Math.min(...b.map((i) => prio.get(i.id).target))]));
  const units = new Map(movable.map((b) => [b, b.reduce((s, i) => s + i.units, 0)]));
  const dependents = new Map();
  for (const it of items) {
    if (it.kind !== 'course') continue;
    for (const { course } of courseAtoms(resolved.get(it.code))) {
      if (byId.has(course)) (dependents.get(course) || dependents.set(course, []).get(course)).push(it);
    }
  }
  const loadOf = (ord) => {
    let total = 0;
    for (const [id, p] of placements) if (p === ord) total += env.unitsOf(id);
    return total;
  };
  const statusAt = (item) => (item.kind !== 'course' ? MET : evaluate(resolved.get(item.code), termContext(placements.get(item.id), env, placements)).status);
  const fits = (b, ord) =>
    (!settings.useOfferings || b.every((i) => offeredIn(i, ord, catalog))) && (isMainTerm(ord) || b.every((i) => i.kind === 'course'));

  for (let guard = 0; guard < 500; guard++) {
    let swapped = false;
    for (const a of movable) {
      const u = placements.get(a[0].id);
      for (const b of movable) {
        const t = placements.get(b[0].id);
        if (a === b || !(target.get(a) < target.get(b)) || !(t < u)) continue;
        const ua = units.get(a);
        const ub = units.get(b);
        const loadT = loadOf(t);
        const loadU = loadOf(u);
        if (loadT - ub + ua > Math.max(capacityFor(t, settings), loadT)) continue;
        if (loadU - ua + ub > Math.max(capacityFor(u, settings), loadU)) continue;
        if (!fits(a, t) || !fits(b, u)) continue;
        const affected = new Set(items.filter((i) => i.kind === 'course' && placements.get(i.id) >= t && placements.get(i.id) <= u));
        for (const i of [...a, ...b]) for (const d of dependents.get(i.id) || []) if (placements.has(d.id)) affected.add(d);
        const before = new Map([...affected].map((i) => [i.id, statusAt(i)]));
        a.forEach((i) => placements.set(i.id, t));
        b.forEach((i) => placements.set(i.id, u));
        if ([...affected].every((i) => before.get(i.id) === UNMET || statusAt(i) !== UNMET)) {
          swapped = true;
          break;
        }
        a.forEach((i) => placements.set(i.id, u));
        b.forEach((i) => placements.set(i.id, t));
      }
      if (swapped) break;
    }
    if (!swapped) return;
  }
}

/** Terms to show: planned Fall/Spring terms up to the last one used, plus any term holding a course. */
function buildTermList(candidateOrds, placements) {
  const used = new Set(placements.values());
  const all = [...new Set([...candidateOrds, ...used])].sort((a, b) => a - b);
  const lastUsed = used.size ? Math.max(...used) : all[0];
  return all.filter((ord) => ord <= lastUsed && ord >= Math.min(all[0], ...used)).filter((ord) => isMainTerm(ord) || used.has(ord));
}

function termSummary(ord, items, placements, settings) {
  const placed = items.filter((i) => placements.get(i.id) === ord);
  return {
    ord,
    label: termLabel(ord),
    season: seasonOf(ord),
    capacity: capacityFor(ord, settings),
    reserved: reservedFor(ord, settings),
    items: placed,
    majorUnits: placed.reduce((s, i) => s + i.units, 0),
  };
}

function explainUnplaced(item, env, placements, settings) {
  if (item.kind !== 'course') return ['No room left within the planned terms.'];
  const last = env.planTerms[env.planTerms.length - 1] + 1;
  const ctx = termContext(last, env, placements);
  const res = evaluate(env.resolved.get(item.code), ctx);
  const reasons = unmetLeaves(res).map((l) => `Needs: ${l.label}`);
  const offered = env.catalog.get(item.code)?.offered || [];
  if (settings.useOfferings && offered.length) reasons.push(`Listed in 2026-27 only for: ${offered.map(cap1).join(', ')}`);
  if (!reasons.length) reasons.push(`Could not fit within ${MAX_TERMS} terms at your current load.`);
  return reasons;
}

/** Rebuild a plan's term list after placements were edited (manual moves). */
export function rebuildPlan(plan, input, placements) {
  const settings = { ...DEFAULT_SETTINGS, ...input.settings };
  const candidates = termSequence(settings.startTerm, MAX_TERMS, settings);
  const terms = buildTermList(candidates, placements).map((ord) => termSummary(ord, input.items, placements, settings));
  const next = { ...plan, terms, placements, unplaced: input.items.filter((i) => !placements.has(i.id)).map((i) => ({ ...i, reasons: ['Not placed in any term.'] })) };
  next.validation = validatePlan(next, input);
  return next;
}

/**
 * Check every placed item. Returns { violations: [...], notes: [...] }.
 * violations: { level: 'error' | 'warning', id, termOrd, message }
 *   error   = a requisite order or corequisite rule is broken
 *   warning = class standing estimate, season offering, or load
 * notes: advisor items (consent, milestones, unverified foundation requirements, flags)
 */
export function validatePlan(plan, input) {
  const settings = { ...DEFAULT_SETTINGS, ...input.settings };
  const { catalog, items, resolved } = input;
  const byId = new Map(items.map((i) => [i.id, i]));
  const placements = plan.placements;
  const planTerms = plan.terms.map((t) => t.ord);
  const env = { ...input, settings, planTerms, unitsOf: (id) => byId.get(id)?.units ?? 0 };
  const violations = [];
  const notes = [];

  for (const [id, ord] of placements) {
    const item = byId.get(id);
    if (!item || item.kind !== 'course') continue;
    const ctx = termContext(ord, env, placements);
    const res = evaluate(resolved.get(item.code), ctx);
    if (res.status === UNMET) {
      for (const leaf of unmetLeaves(res)) {
        const isStanding = leaf.kind === 'standing';
        violations.push({
          level: isStanding ? 'warning' : 'error',
          id,
          termOrd: ord,
          message: isStanding
            ? `${item.code} in ${termLabel(ord)}: requires ${leaf.label}; your estimated credits at the start of that term are below the threshold.`
            : `${item.code} in ${termLabel(ord)}: requires ${leaf.label}.`,
        });
      }
    }
    for (const leaf of assumedLeaves(res)) notes.push({ id, code: item.code, message: `${item.code}: ${leaf.label}` });
    for (const flag of activeFlags(res)) notes.push({ id, code: item.code, message: `${item.code}: ${flag}` });

    const c = catalog.get(item.code);
    if (settings.useOfferings && c && c.offered.length && !c.offered.includes(seasonOf(ord))) {
      violations.push({ level: 'warning', id, termOrd: ord, message: `${item.code} in ${termLabel(ord)}: in 2026-27 it was listed only for ${c.offered.map(cap1).join(', ')}.` });
    }
    if (c && c.noSectionsOffered) {
      notes.push({ id, code: item.code, message: `${item.code}: no sections were listed for 2026-27; check that it will be offered.` });
    }
  }

  for (const t of plan.terms) {
    const load = [...placements].filter(([, p]) => p === t.ord).reduce((s, [id]) => s + env.unitsOf(id), 0);
    const cap = capacityFor(t.ord, settings);
    if (load > cap) {
      const total = load + reservedFor(t.ord, settings);
      violations.push({ level: 'warning', termOrd: t.ord, message: `${termLabel(t.ord)}: ${load} major units planned, above your ${cap}-unit major load (about ${total} units with reserved credits).` });
    }
  }

  // De-duplicate notes.
  const seen = new Set();
  const uniqNotes = notes.filter((n) => (seen.has(n.message) ? false : (seen.add(n.message), true)));
  return { violations, notes: uniqNotes, ok: !violations.some((v) => v.level === 'error') };
}

const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
