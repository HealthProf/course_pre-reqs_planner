// Requisite expression trees: normalization, evaluation and description.
//
// Node kinds (see data/README.md):
//   "BIO 181"                                   shorthand for { course: "BIO 181", timing: "before" }
//   { course, timing?, flag? }                  timing: "before" | "beforeOrWith" | "with"
//   { all: [...] }  { any: [...] }
//   { standing: "sophomore" | "junior" | "senior" }
//   { program: "HPBSX" }                        enrollment in one of this tool's degrees
//   { foundation: "english" | "math" }          NAU Foundation English / Math requirement
//   { placement: "ALEKS", min: 50 }
//   { anyCourseIn: { subjects, levels?, minNumber?, label } }
//   { manual: "Instructor consent" }            cannot be checked; assumed, confirm with advisor
//   { group: "International Exchange Student Group" }  a status this tool does not track
//   { assumed: "text" }                         produced by the planner for unresolvable needs
//   { met: true }                               produced by the planner for needs already met
//
// Evaluation yields one of three statuses:
//   "met"      satisfied
//   "unmet"    not satisfied
//   "assumed"  cannot be verified by this tool; treated as satisfiable, with a note

export const MET = 'met';
export const UNMET = 'unmet';
export const ASSUMED = 'assumed';

export const STANDING_LABEL = { sophomore: 'Sophomore standing or higher', junior: 'Junior standing or higher', senior: 'Senior standing or higher' };
const TIMING_LABEL = { before: 'completed before', beforeOrWith: 'completed before or taken with', with: 'taken with (or completed before)' };

export function normalize(node) {
  if (node == null) return null;
  if (typeof node === 'string') return { course: node, timing: 'before' };
  if (node.course) return { timing: 'before', ...node };
  if (node.all) return { all: node.all.map(normalize) };
  if (node.any) return { any: node.any.map(normalize) };
  return node;
}

export function nodeKind(node) {
  if (node.course) return 'course';
  for (const k of ['all', 'any', 'standing', 'program', 'foundation', 'placement', 'anyCourseIn', 'manual', 'group', 'assumed', 'met']) {
    if (k in node) return k;
  }
  throw new Error(`Unknown requisite node: ${JSON.stringify(node)}`);
}

/** Every course code an expression names, in order of appearance (duplicates removed). */
export function referencedCourses(expr) {
  const out = [];
  (function walk(n) {
    if (n == null) return;
    n = normalize(n);
    if (n.course) {
      if (!out.includes(n.course)) out.push(n.course);
    } else if (n.all) n.all.forEach(walk);
    else if (n.any) n.any.forEach(walk);
  })(expr);
  return out;
}

/** Every course atom with its timing: [{ course, timing }]. */
export function courseAtoms(expr) {
  const out = [];
  (function walk(n) {
    if (n == null) return;
    n = normalize(n);
    if (n.course) out.push({ course: n.course, timing: n.timing });
    else if (n.all) n.all.forEach(walk);
    else if (n.any) n.any.forEach(walk);
  })(expr);
  return out;
}

/** Course codes that must be taken in the same term ("with" timing) when both are still needed. */
export function withLinks(expr) {
  const out = [];
  (function walk(n) {
    if (n == null) return;
    n = normalize(n);
    if (n.course && n.timing === 'with') out.push(n.course);
    else if (n.all) n.all.forEach(walk);
    else if (n.any) n.any.forEach(walk);
  })(expr);
  return out;
}

/** Does a course code match an anyCourseIn spec? */
export function matchesCourseSpec(code, spec) {
  const m = /^([A-Z]{2,4}) (\d{3})/.exec(code);
  if (!m) return false;
  const [, subject, num] = m;
  const n = Number(num);
  if (!spec.subjects.includes(subject)) return false;
  if (spec.levels && !spec.levels.includes(Math.floor(n / 100) * 100)) return false;
  if (spec.minNumber != null && n < spec.minNumber) return false;
  return true;
}

/**
 * Evaluate an expression against a context. Returns a result tree:
 *   { node, kind, status, children?, label }
 * ctx must provide:
 *   course(code, timing) -> MET | UNMET        (the context decides what "done" means)
 *   standing(level) -> MET | UNMET
 *   program(id) -> boolean
 *   foundation(kind) -> MET | ASSUMED
 *   placement(test, min) -> MET | UNMET
 *   anyCourseIn(spec) -> MET | UNMET
 */
export function evaluate(expr, ctx) {
  const node = normalize(expr);
  if (node == null) return { node: null, kind: 'none', status: MET, label: 'No requisites listed' };
  const kind = nodeKind(node);
  switch (kind) {
    case 'all': {
      const children = node.all.map((c) => evaluate(c, ctx));
      return { node, kind, status: combineAll(children.map((c) => c.status)), children, label: 'All of' };
    }
    case 'any': {
      const children = node.any.map((c) => evaluate(c, ctx));
      return { node, kind, status: combineAny(children.map((c) => c.status)), children, label: 'One of' };
    }
    case 'course':
      return { node, kind, status: ctx.course(node.course, node.timing), label: `${node.course} (${TIMING_LABEL[node.timing]})` };
    case 'standing':
      return { node, kind, status: ctx.standing(node.standing), label: STANDING_LABEL[node.standing] };
    case 'program':
      return { node, kind, status: ctx.program(node.program) ? MET : UNMET, label: `Enrolled in ${ctx.programName ? ctx.programName(node.program) : node.program}` };
    case 'foundation':
      return { node, kind, status: ctx.foundation(node.foundation), label: node.foundation === 'english' ? 'Foundation English requirement' : 'Math Foundation requirement' };
    case 'placement':
      return { node, kind, status: ctx.placement(node.placement, node.min), label: `${node.placement} math placement score ${node.min}+` };
    case 'anyCourseIn':
      return { node, kind, status: ctx.anyCourseIn(node.anyCourseIn), label: node.anyCourseIn.label };
    case 'manual':
      return { node, kind, status: ASSUMED, label: node.manual };
    case 'group':
      return { node, kind, status: UNMET, label: node.group };
    case 'assumed':
      return { node, kind, status: ASSUMED, label: node.assumed };
    case 'met':
      return { node, kind, status: MET, label: node.label || 'Already satisfied' };
    default:
      throw new Error(kind);
  }
}

export function combineAll(statuses) {
  if (statuses.includes(UNMET)) return UNMET;
  if (statuses.includes(ASSUMED)) return ASSUMED;
  return MET;
}

export function combineAny(statuses) {
  if (statuses.length === 0) return MET;
  if (statuses.includes(MET)) return MET;
  if (statuses.includes(ASSUMED)) return ASSUMED;
  return UNMET;
}

/** Leaf results that are not met (for explaining why a course cannot be taken yet). */
export function unmetLeaves(result) {
  const out = [];
  (function walk(r) {
    if (r.status === MET) return;
    if (r.kind === 'any') {
      // An unmet "any": report the whole alternative set as one item.
      if (r.status === UNMET) out.push({ kind: 'any', label: 'One of: ' + describe(r.node), result: r });
      else r.children.filter((c) => c.status === ASSUMED).forEach(walk);
      return;
    }
    if (r.children) r.children.forEach(walk);
    else out.push({ kind: r.kind, label: r.label, status: r.status, result: r });
  })(result);
  return out;
}

/** Leaves whose status is "assumed" (advisor notes). */
export function assumedLeaves(result) {
  const out = [];
  (function walk(r) {
    if (r.kind === 'any' && r.status === MET) return; // a met alternative makes assumptions moot
    if (r.children) r.children.forEach(walk);
    else if (r.status === ASSUMED) out.push(r);
  })(result);
  return out;
}

/** Flags attached to course atoms that took part in satisfying the expression. */
export function activeFlags(result) {
  const out = [];
  (function walk(r) {
    if (r.kind === 'any') {
      const met = r.children.find((c) => c.status === MET);
      if (met) return walk(met);
    }
    if (r.children) r.children.forEach(walk);
    else if (r.node && r.node.flag && r.status !== UNMET) out.push(r.node.flag);
  })(result);
  return out;
}

/** Plain-language rendering of an expression (used for unmet "any" groups and tooltips). */
export function describe(expr) {
  const node = normalize(expr);
  if (node == null) return 'None';
  const kind = nodeKind(node);
  switch (kind) {
    case 'all':
      return node.all.map((c) => wrap(c, 'any')).join(' AND ');
    case 'any':
      return node.any.map((c) => wrap(c, 'all')).join(' OR ');
    case 'course':
      return node.timing === 'before' ? node.course : `${node.course} (${node.timing === 'with' ? 'corequisite' : 'pre- or corequisite'})`;
    case 'standing':
      return STANDING_LABEL[node.standing];
    case 'program':
      return `Enrolled in ${node.program}`;
    case 'foundation':
      return node.foundation === 'english' ? 'Foundation English requirement' : 'Math Foundation requirement';
    case 'placement':
      return `${node.placement} ${node.min}+`;
    case 'anyCourseIn':
      return node.anyCourseIn.label;
    case 'manual':
      return node.manual;
    case 'group':
      return node.group;
    case 'assumed':
      return node.assumed;
    case 'met':
      return node.label || 'Already satisfied';
    default:
      return kind;
  }
}

function wrap(child, parenFor) {
  const n = normalize(child);
  const text = describe(n);
  return n && n[parenFor] ? `(${text})` : text;
}
