// Step 2: mark courses as not taken, in progress, or completed.

import { activeGroups, groupCandidates, computeNeeds, unitsFor } from '../requirements.js';
import { esc, idFor } from './dom.js';

const STATUS_OPTIONS = [
  ['', 'Not taken'],
  ['ip', 'In progress'],
  ['done', 'Completed'],
];

function statusControl(code, scope, current) {
  const name = idFor('st', scope, code);
  return `<div class="segmented" role="radiogroup" aria-label="${esc(code)} status">
    ${STATUS_OPTIONS.map(([value, text]) => {
      const id = idFor('st', scope, code, value || 'none');
      return `<input type="radio" name="${name}" id="${id}" value="${value}" data-change="status" data-code="${esc(code)}" ${(current || '') === value ? 'checked' : ''}>
        <label for="${id}">${text}</label>`;
    }).join('')}
  </div>`;
}

function courseRow(app, code, scope) {
  const c = app.data.catalog.get(code);
  const units = c ? c.unitsText : '';
  return `<li class="course-row">
    <span class="course-code">${esc(code)}</span>
    <span class="course-title">${esc(c?.title || '')}<span class="hint"> ${esc(units)} ${units === '1' ? 'unit' : 'units'}</span></span>
    ${statusControl(code, scope, app.state.status[code])}
  </li>`;
}

function matches(app, code) {
  const q = app.ui.search.trim().toLowerCase();
  if (!q) return true;
  const c = app.data.catalog.get(code);
  return `${code} ${c?.title || ''}`.toLowerCase().includes(q);
}

function section(app, { key, title, note, codes, collapsible = false }) {
  const shown = codes.filter((c) => matches(app, c));
  if (!shown.length && app.ui.search) return '';
  const marked = codes.filter((c) => app.state.status[c]).length;
  const list = shown.length ? `<ul class="course-list">${shown.map((c) => courseRow(app, c, key)).join('')}</ul>` : '<p class="hint">No courses.</p>';
  const counts = `<span class="hint">${marked} of ${codes.length} marked</span>`;
  if (collapsible) {
    const open = app.ui.search ? 'open' : '';
    return `<details class="course-group" data-key="${esc(key)}" ${open}>
      <summary><span class="group-title">${esc(title)}</span> ${counts}</summary>
      ${note ? `<p class="hint">${esc(note)}</p>` : ''}${list}
    </details>`;
  }
  return `<section class="course-group">
    <h3>${esc(title)} ${counts}</h3>
    ${note ? `<p class="hint">${esc(note)}</p>` : ''}${list}
  </section>`;
}

export function renderChecklist(app) {
  const { data, state, model } = app;
  const program = model.program;
  const sections = [];
  const shown = new Set();

  if (program) {
    for (const { group: g } of activeGroups(program, state.choices)) {
      if (g.type === 'all' || g.type === 'prereqOnly') {
        sections.push(section(app, { key: g.id, title: g.title, note: g.note, codes: g.courses }));
        g.courses.forEach((c) => shown.add(c));
      } else if (g.type === 'chooseUnits' || g.type === 'chooseUnitsFilter') {
        const codes = groupCandidates(g, program, data.catalog, model.core);
        sections.push(section(app, { key: g.id, title: `Options for: ${g.title}`, note: 'Mark any you have taken. In step 3 you can choose which courses count toward this requirement.', codes, collapsible: true }));
      }
    }
    // Prerequisites the degree's courses pull in (computed as if nothing were done, so rows do not vanish when marked).
    const baseline = computeNeeds({
      catalog: data.catalog,
      targets: model.targets.targets,
      extras: state.extras,
      done: new Set(),
      programId: state.programId,
      inputs: state.inputs,
      standingThresholds: data.meta.classStanding,
    });
    const prereqs = [...baseline.needed.keys()].filter((c) => !shown.has(c));
    if (prereqs.length) {
      sections.push(section(app, { key: 'prereqs', title: 'Prerequisites and courses you added', note: 'Courses outside the degree list that its courses require, plus any you added in step 3.', codes: prereqs.sort() }));
      prereqs.forEach((c) => shown.add(c));
    }
  }
  const rest = [...data.catalog.keys()].filter((c) => !shown.has(c)).sort();
  sections.push(
    section(app, {
      key: 'all-other',
      title: program ? `All other courses in this tool (${rest.length})` : `All courses in this tool (${rest.length})`,
      note: 'This tool only knows the courses used by its four degrees and the courses their requisites name.',
      codes: rest,
      collapsible: !!program,
    }),
  );

  const ipCount = model.ip.size;
  const doneUnits = [...model.done].reduce((s, c) => s + unitsFor(c, data.catalog, { unitChoices: state.unitChoices }), 0);

  return `
  <section class="step" aria-labelledby="step-heading">
    <h2 id="step-heading" tabindex="-1">Step 2: Courses you have taken</h2>
    <p><strong>Completed</strong> means you passed with the grade your program requires (most of these degrees require a C or better). <strong>In progress</strong> means you are taking it now; the plan assumes you will finish it before the plan starts.</p>
    <p class="hint" aria-live="polite">${model.done.size} completed (${doneUnits} units) and ${ipCount} in progress.</p>

    <div class="field search">
      <label for="course-search">Find a course</label>
      <input type="search" id="course-search" value="${esc(app.ui.search)}" placeholder="Code or title, for example BIO 201 or nutrition" autocomplete="off">
    </div>

    ${sections.join('')}

    <div class="field">
      <label for="other-courses">Other completed courses not listed above</label>
      <input type="text" id="other-courses" data-change="other" value="${esc(state.otherCourses.join(', '))}" aria-describedby="other-courses-hint" autocomplete="off">
      <p class="hint" id="other-courses-hint">Course codes separated by commas, for example <code>MAT 114, SOC 101</code>. They matter when a requisite says "any 100-level SOC course" or names a course this tool does not list.${app.ui.otherInvalid ? ` <span class="error-text">Not understood: ${esc(app.ui.otherInvalid)}</span>` : ''}</p>
    </div>

    <div class="step-nav">
      <button type="button" data-action="go" data-step="1">Back</button>
      <button type="button" class="primary" data-action="go" data-step="3">Next: what you still need</button>
    </div>
  </section>`;
}
