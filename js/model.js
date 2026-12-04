// Ties the pure modules together: from loaded data + app state to everything the
// views need (requirement groups, needed courses, plan input). No DOM access here.

import { programTargets, computeNeeds, unitsFor, nowContext, coreCourseSet } from './requirements.js';
import { defaultStartTerm } from './terms.js';
import { generatePlan, DEFAULT_SETTINGS } from './scheduler.js';

export function statusSets(state) {
  const done = new Set();
  const ip = new Set();
  for (const [code, s] of Object.entries(state.status)) (s === 'done' ? done : ip).add(code);
  return { done, ip };
}

/** Credits earned so far: the student's own figure, or a lower-bound estimate from courses marked complete. */
export function creditsEarned(data, state, done) {
  if (state.inputs.creditsEarned != null) return { value: state.inputs.creditsEarned, estimated: false };
  let total = 0;
  for (const c of done) total += unitsFor(c, data.catalog, { unitChoices: state.unitChoices });
  return { value: total, estimated: true };
}

export function computeModel(data, state, { today = new Date() } = {}) {
  const { catalog } = data;
  const program = state.programId ? data.programs[state.programId] : null;
  const hints = program ? data.hints[state.programId] : { courseIndex: {}, groupIndex: {}, avgNonMajorUnits: 0 };
  const { done, ip } = statusSets(state);
  const other = new Set(state.otherCourses);
  const credits = creditsEarned(data, state, done);
  const standingThresholds = data.meta.classStanding;

  const tgt = program
    ? programTargets(program, catalog, { choices: state.choices, picks: state.picks, unitChoices: state.unitChoices })
    : { groups: [], targets: new Map(), placeholders: [], overrides: {}, issues: [] };

  // In-progress courses count as completed by the time the plan starts.
  const doneOrIp = new Set([...done, ...ip]);
  const ipCredits = [...ip].reduce((s, c) => s + unitsFor(c, catalog, { overrides: tgt.overrides, unitChoices: state.unitChoices }), 0);

  const needs = computeNeeds({
    catalog,
    targets: tgt.targets,
    extras: state.extras,
    done: doneOrIp,
    other,
    programId: state.programId,
    inputs: state.inputs,
    standingThresholds,
    credits: credits.value,
  });

  const unitsOpts = { overrides: tgt.overrides, unitChoices: state.unitChoices };
  const slotsFor = (groupId) => hints.groupIndex[groupId] ?? hints.groupIndex[parentChoiceId(program, groupId)] ?? null;
  const groupHintFor = (code) => {
    const gids = tgt.targets.get(code) || [];
    const idx = gids.map((g) => slotsFor(g)?.[0]).filter((x) => x != null);
    return idx.length ? Math.min(...idx) : null;
  };
  // The n-th open slot of a group follows the n-th matching slot in the progression plan,
  // after the slots taken by courses the student already picked for that group.
  const slotHintFor = (p) => {
    const slots = slotsFor(p.groupId);
    if (!slots || !slots.length) return null;
    const picked = [...tgt.targets.values()].filter((gids) => gids.includes(p.groupId)).length;
    const n = Number(p.id.split('#')[1]) - 1 + picked;
    return slots[Math.min(n, slots.length - 1)];
  };
  const items = [
    ...[...needs.needed.keys()].map((code) => ({
      id: code,
      kind: 'course',
      code,
      label: code,
      title: catalog.get(code)?.title,
      units: unitsFor(code, catalog, unitsOpts),
      hint: hints.courseIndex[code] ?? groupHintFor(code),
    })),
    ...tgt.placeholders.map((p) => ({
      id: p.id,
      kind: 'placeholder',
      code: null,
      label: p.label,
      groupId: p.groupId,
      units: p.units,
      hint: slotHintFor(p),
    })),
  ];

  const settings = { ...DEFAULT_SETTINGS, ...state.settings };
  if (settings.startTerm == null) settings.startTerm = defaultStartTerm(today);

  const planInput = {
    catalog,
    items,
    resolved: needs.resolved,
    done: doneOrIp,
    other,
    programId: state.programId,
    inputs: state.inputs,
    standingThresholds,
    startCredits: credits.value + ipCredits,
    settings,
    pins: state.pins,
  };

  const now = nowContext({
    done: doneOrIp,
    other,
    programId: state.programId,
    inputs: state.inputs,
    standingThresholds,
    credits: credits.value + ipCredits,
    programNames: Object.fromEntries(Object.entries(data.programs).map(([id, p]) => [id, p.shortName])),
  });

  return { program, hints, done, ip, other, credits, ipCredits, targets: tgt, needs, items, planInput, now, core: program ? coreCourseSet(program) : new Set() };
}

/** Map a nested group id to the id of the chooseOne group that contains it (for plan slot hints). */
function parentChoiceId(program, groupId) {
  if (!program) return null;
  let found = null;
  (function walk(groups, parent) {
    for (const g of groups) {
      if (g.id === groupId) found = parent;
      if (g.type === 'chooseOne') g.options.forEach((o) => walk(o.requirements, g.id));
    }
  })(program.requirements, null);
  return found;
}

export function makePlan(model) {
  return generatePlan(model.planInput);
}
