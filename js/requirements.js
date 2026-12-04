// Degree requirements and the "needed course" closure.
//
// activeGroups():   which requirement groups apply, given the student's choices.
// programTargets(): the courses (and placeholder slots) the student's choices call for.
// computeNeeds():   adds every prerequisite those courses pull in, choosing one route at
//                   each "one of" requisite, and records anything this tool cannot plan.

import { normalize, nodeKind, evaluate, describe, matchesCourseSpec, MET, UNMET, ASSUMED } from './requisites.js';

export const PLACEHOLDER_UNITS = 3;

/** Units a course will count for: a group override, the student's choice, or the catalog value. */
export function unitsFor(code, catalog, { overrides = {}, unitChoices = {} } = {}) {
  if (overrides[code] != null) return overrides[code];
  const c = catalog.get(code);
  if (!c || !c.units) return PLACEHOLDER_UNITS;
  if (unitChoices[code] != null) {
    const u = Number(unitChoices[code]);
    if (u >= c.units.min && u <= c.units.max) return u;
  }
  if (c.units.min === c.units.max) return c.units.min;
  return Math.min(Math.max(PLACEHOLDER_UNITS, c.units.min), c.units.max);
}

/** Candidate course codes for a chooseUnits / chooseUnitsFilter group. */
export function groupCandidates(group, program, catalog, coreCourses = new Set()) {
  if (group.type === 'chooseUnits') {
    const codes = [...(group.from || [])];
    for (const list of group.fromLists || []) codes.push(...program.electiveLists[list].courses);
    return [...new Set(codes)].filter((c) => catalog.has(c));
  }
  if (group.type === 'chooseUnitsFilter') {
    return [...catalog.keys()]
      .filter((c) => matchesCourseSpec(c, group.filter) && !coreCourses.has(c))
      .sort();
  }
  return [];
}

/**
 * Flatten the program's requirement tree into the groups that currently apply.
 * Each entry: { group, depth, parentId }. chooseOne groups are included with their
 * selected option (if any); the selected option's requirements follow them.
 */
export function activeGroups(program, choices = {}) {
  const out = [];
  (function walk(groups, depth, parentId) {
    for (const g of groups) {
      out.push({ group: g, depth, parentId });
      if (g.type === 'chooseOne') {
        const opt = g.options.find((o) => o.id === choices[g.id]);
        if (opt) walk(opt.requirements, depth + 1, g.id);
      }
    }
  })(program.requirements, 0, null);
  return out;
}

/**
 * Readable names for every requirement group. A group inside a chooseOne option is named
 * after the choice and the option ("Organic Chemistry (3-4 units): CHM 230 (3 units)").
 */
export function groupLabels(program) {
  const labels = {};
  (function walk(groups, parent) {
    for (const g of groups) {
      labels[g.id] = g.title;
      if (g.type !== 'chooseOne') continue;
      const choice = g.title.replace(/:\s*select one$/i, '');
      for (const o of g.options) {
        walk(o.requirements, g);
        for (const r of o.requirements) {
          labels[r.id] = o.requirements.length === 1 ? `${choice}: ${o.label}` : `${o.label}: ${r.title}`;
        }
      }
    }
  })(program.requirements, null);
  return labels;
}

/** Courses named in the program's "all" groups across every option (used to exclude core courses from filters). */
export function coreCourseSet(program) {
  const set = new Set();
  (function walk(groups) {
    for (const g of groups) {
      if (g.type === 'all') g.courses.forEach((c) => set.add(c));
      if (g.type === 'chooseOne') g.options.forEach((o) => walk(o.requirements));
    }
  })(program.requirements);
  return set;
}

/**
 * The courses the program requires given the student's choices.
 * Returns { groups, targets: Map(code -> [groupId]), placeholders, overrides, issues }.
 */
export function programTargets(program, catalog, { choices = {}, picks = {}, unitChoices = {} } = {}) {
  const targets = new Map();
  const placeholders = [];
  const overrides = {};
  const issues = [];
  const core = coreCourseSet(program);
  const groups = activeGroups(program, choices);
  const pickedAnywhere = new Set();

  const addTarget = (code, groupId) => {
    if (!targets.has(code)) targets.set(code, []);
    targets.get(code).push(groupId);
  };

  for (const { group: g } of groups) {
    if (g.type === 'all') {
      Object.assign(overrides, g.unitsOverride || {});
      g.courses.forEach((c) => addTarget(c, g.id));
    } else if (g.type === 'chooseOne') {
      const selected = g.options.find((o) => o.id === choices[g.id]);
      if (!selected) {
        issues.push({ level: 'action', groupId: g.id, message: `Choose an option for "${g.title}" in step 1 to see its courses.` });
      } else if (selected.requires) {
        for (const [gid, oid] of Object.entries(selected.requires)) {
          if (choices[gid] !== oid) {
            const other = program.requirements.find((x) => x.id === gid);
            const need = other?.options?.find((o) => o.id === oid);
            issues.push({ level: 'warning', groupId: g.id, message: `${selected.label} requires "${need ? need.label : oid}" for ${other ? other.title : gid}.` });
          }
        }
      }
    } else if (g.type === 'chooseUnits' || g.type === 'chooseUnitsFilter') {
      const candidates = new Set(groupCandidates(g, program, catalog, core));
      const chosen = (picks[g.id] || []).filter((c) => (candidates.has(c) || (g.allowAdvisorCourses && catalog.has(c))) && !pickedAnywhere.has(c));
      let units = 0;
      for (const c of chosen) {
        pickedAnywhere.add(c);
        let u = unitsFor(c, catalog, { overrides, unitChoices });
        if (g.maxUnits && g.maxUnits[c] != null) u = Math.min(u, g.maxUnits[c]);
        units += u;
        addTarget(c, g.id);
      }
      let remaining = g.units - units;
      let n = 1;
      while (remaining > 0) {
        const u = Math.min(PLACEHOLDER_UNITS, remaining);
        placeholders.push({ id: `${g.id}#${n}`, groupId: g.id, label: g.placeholderLabel || g.title, units: u });
        remaining -= u;
        n += 1;
      }
    }
  }
  return { groups, targets, placeholders, overrides, issues };
}

/** A context that evaluates requisites against what the student has done so far. */
export function nowContext({ done, other = new Set(), programId = null, inputs = {}, standingThresholds, credits = 0, programNames = {} }) {
  const isDone = (c) => done.has(c) || other.has(c);
  return {
    course: (code) => (isDone(code) ? MET : UNMET),
    standing: (level) => (credits >= standingThresholds[level] ? MET : UNMET),
    program: (id) => id === programId,
    programName: (id) => programNames[id] || id,
    foundation: (kind) => (inputs[kind === 'english' ? 'englishFoundation' : 'mathFoundation'] ? MET : ASSUMED),
    placement: (test, min) => (test === 'ALEKS' && Number(inputs.aleks) >= min ? MET : UNMET),
    anyCourseIn: (spec) => ([...done, ...other].some((c) => matchesCourseSpec(c, spec)) ? MET : UNMET),
  };
}

/**
 * Starting from the target courses, add every course their requisites need, choosing a
 * route at each "one of" node. Preference order at a "one of":
 *   1. a route already satisfied,
 *   2. otherwise the route that adds the fewest new courses (a course already needed adds none;
 *      class standing, consent and similar conditions add none),
 *   3. ties go to the route listed first in the catalog.
 * Routes that need something this tool cannot plan (an untracked course, a placement score,
 * a student group) are used only when no plannable route exists; the course is then flagged.
 *
 * Returns {
 *   needed: Map(code -> reasons[]),        reasons: { type: 'requirement' | 'prerequisite' | 'extra', ... }
 *   resolved: Map(code -> expression),      requisites reduced to the chosen routes, for scheduling
 *   routeNotes: [{ course, chosen, alternatives }],
 *   unresolved: [{ course, text }]
 * }
 */
export function computeNeeds({ catalog, targets, extras = [], done, other = new Set(), programId = null, inputs = {}, standingThresholds, credits = 0 }) {
  const isDone = (c) => done.has(c) || other.has(c);
  const tracked = (c) => catalog.has(c);
  const addable = (c) => tracked(c) && catalog.get(c).autoAdd;
  const now = nowContext({ done, other, programId, inputs, standingThresholds, credits });

  const needed = new Map();
  const queue = [];
  const addNeeded = (code, reason) => {
    if (isDone(code)) return;
    if (!needed.has(code)) {
      needed.set(code, []);
      queue.push(code);
    }
    const list = needed.get(code);
    if (!list.some((r) => r.type === reason.type && r.for === reason.for && r.groupId === reason.groupId)) list.push(reason);
  };

  for (const [code, groupIds] of targets) for (const gid of groupIds) addNeeded(code, { type: 'requirement', groupId: gid });
  for (const code of extras) if (tracked(code)) addNeeded(code, { type: 'extra' });

  const matchesNeededOrDone = (spec) => [...needed.keys(), ...done, ...other].some((c) => matchesCourseSpec(c, spec));

  // The set of courses a route would add (null when the route cannot be planned).
  // A course already on the current path counts once: corequisite pairs such as
  // BIO 202 and BIO 202L name each other, and that is not an impossible route.
  const EMPTY = new Set();
  function newCourses(node, path) {
    node = normalize(node);
    if (node == null) return EMPTY;
    switch (nodeKind(node)) {
      case 'course': {
        const c = node.course;
        if (isDone(c) || needed.has(c) || path.has(c)) return EMPTY;
        if (!addable(c)) return null;
        const below = newCourses(catalog.get(c).req, new Set([...path, c]));
        return below == null ? null : new Set([c, ...below]);
      }
      case 'all': {
        const out = new Set();
        for (const ch of node.all) {
          const s = newCourses(ch, path);
          if (s == null) return null;
          s.forEach((c) => out.add(c));
        }
        return out;
      }
      case 'any': {
        let best = null;
        for (const ch of node.any) {
          const s = newCourses(ch, path);
          if (s != null && (best == null || s.size < best.size)) best = s;
        }
        return best;
      }
      case 'standing':
      case 'manual':
      case 'foundation':
      case 'assumed':
      case 'met':
        return EMPTY;
      case 'program':
        return node.program === programId ? EMPTY : null;
      case 'placement':
        return now.placement(node.placement, node.min) === MET ? EMPTY : null;
      case 'anyCourseIn':
        return matchesNeededOrDone(node.anyCourseIn) ? EMPTY : null;
      default:
        return null; // group: a status this tool does not track
    }
  }
  const cost = (node, path) => newCourses(node, path)?.size ?? Infinity;

  const routeNotes = [];
  const unresolved = [];

  function resolve(node, forCode) {
    node = normalize(node);
    if (node == null) return null;
    switch (nodeKind(node)) {
      case 'course': {
        const c = node.course;
        if (isDone(c) || needed.has(c)) return node;
        if (addable(c)) {
          addNeeded(c, { type: 'prerequisite', for: forCode });
          return node;
        }
        const text = tracked(c) ? `${c} (not added automatically; mark it complete in step 2 if you have taken it)` : `${c} (not tracked by this tool)`;
        unresolved.push({ course: forCode, text });
        return { assumed: text };
      }
      case 'all':
        return { all: node.all.map((ch) => resolve(ch, forCode)) };
      case 'any': {
        const metNow = node.any.find((ch) => evaluate(ch, now).status === MET);
        if (metNow) return resolve(metNow, forCode);
        const costs = node.any.map((ch) => cost(ch, new Set([forCode])));
        const best = Math.min(...costs);
        if (best === Infinity) {
          const text = `One of: ${describe(node)}`;
          unresolved.push({ course: forCode, text });
          return { assumed: text };
        }
        const idx = costs.indexOf(best);
        const chosen = node.any[idx];
        const others = node.any.filter((_, i) => i !== idx);
        // Tell the student when this choice adds courses to their list.
        if (best >= 1) routeNotes.push({ course: forCode, chosen: describe(chosen), alternatives: others.map((o) => describe(o)) });
        return resolve(chosen, forCode);
      }
      case 'program':
        if (node.program === programId) return node;
        unresolved.push({ course: forCode, text: `Enrollment in ${node.program}` });
        return { assumed: `Enrollment in ${node.program}` };
      case 'placement':
        if (now.placement(node.placement, node.min) === MET) return node;
        unresolved.push({ course: forCode, text: describe(node) });
        return { assumed: describe(node) };
      case 'anyCourseIn':
        if (matchesNeededOrDone(node.anyCourseIn)) return node;
        unresolved.push({ course: forCode, text: `${node.anyCourseIn.label} (not planned by this tool)` });
        return { assumed: `${node.anyCourseIn.label} (not planned by this tool)` };
      case 'group':
        unresolved.push({ course: forCode, text: node.group });
        return { assumed: node.group };
      default:
        return node; // standing, foundation, manual, assumed, met
    }
  }

  const resolved = new Map();
  while (queue.length) {
    const code = queue.shift();
    if (resolved.has(code)) continue;
    resolved.set(code, resolve(catalog.get(code)?.req ?? null, code));
  }
  return { needed, resolved, routeNotes, unresolved };
}

/** Progress for one requirement group. statusOf(code) -> 'done' | 'ip' | undefined. */
export function groupProgress(group, { catalog, statusOf, overrides = {}, unitChoices = {}, targets, placeholders = [] }) {
  let courses = [];
  let required = 0;
  if (group.type === 'all' || group.type === 'prereqOnly') {
    courses = group.courses;
    required = courses.reduce((s, c) => s + unitsFor(c, catalog, { overrides: { ...overrides, ...(group.unitsOverride || {}) }, unitChoices }), 0);
  } else if (group.type === 'chooseUnits' || group.type === 'chooseUnitsFilter') {
    courses = [...targets.entries()].filter(([, gids]) => gids.includes(group.id)).map(([c]) => c);
    required = group.units;
  } else {
    return null;
  }
  let done = 0;
  let ip = 0;
  for (const c of courses) {
    const u = unitsFor(c, catalog, { overrides: { ...overrides, ...(group.unitsOverride || {}) }, unitChoices });
    const s = statusOf(c);
    if (s === 'done') done += u;
    else if (s === 'ip') ip += u;
  }
  if (group.type === 'chooseUnits' || group.type === 'chooseUnitsFilter') {
    done = Math.min(done, required);
    ip = Math.min(ip, required - done);
  }
  const openSlots = placeholders.filter((p) => p.groupId === group.id);
  return { courses, required, done, ip, openSlots };
}

export { MET, UNMET, ASSUMED };
