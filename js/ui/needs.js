// Step 3: requirement progress, the remaining courses with their requisites, and
// anything the tool could not plan.

import { activeGroups, groupCandidates, groupProgress, groupLabels } from '../requirements.js';
import { evaluate, unmetLeaves, activeFlags, MET, UNMET } from '../requisites.js';
import { esc, idFor, seasonsText, prettify, externalLink, unitsText } from './dom.js';

export function renderNeeds(app) {
  const { model, state, data } = app;
  const program = model.program;
  const courseItems = model.items.filter((i) => i.kind === 'course');
  const slotItems = model.items.filter((i) => i.kind === 'placeholder');
  const units = model.items.reduce((s, i) => s + i.units, 0);

  const actionIssues = model.targets.issues.filter((i) => i.level === 'action');
  const nothing = !program && !state.extras.length;

  return `
  <section class="step" aria-labelledby="step-heading">
    <h2 id="step-heading" tabindex="-1">Step 3: What you still need</h2>
    ${
      nothing
        ? '<p class="callout">You have not chosen a degree. Add the courses you want to take below, and the tool will list them with their prerequisites.</p>'
        : `<p class="summary-line"><strong>${courseItems.length}</strong> courses${slotItems.length ? ` and <strong>${slotItems.length}</strong> elective slots` : ''} left, about <strong>${units}</strong> units, ${program ? 'including prerequisites the degree list does not name' : 'including their prerequisites'}.</p>`
    }
    ${actionIssues.map((i) => `<p class="callout callout-warning">${esc(i.message)} <button type="button" class="link" data-action="go" data-step="1">Go to step 1</button></p>`).join('')}

    ${program ? renderGroups(app) : ''}
    ${renderUnresolved(app)}
    ${renderRouteNotes(app)}

    <h3>Remaining courses</h3>
    ${courseItems.length ? `<p class="hint">Open a course to see its requisites as they stand today, the exact catalog wording, and notes.</p><div class="course-cards">${courseItems.map((i) => courseCard(app, i)).join('')}</div>` : '<p>No remaining courses.</p>'}

    ${renderExtras(app)}

    <div class="step-nav">
      <button type="button" data-action="go" data-step="2">Back</button>
      <button type="button" class="primary" data-action="go" data-step="4">Next: semester plan</button>
    </div>
  </section>`;
}

function renderGroups(app) {
  const { model, state, data } = app;
  const program = model.program;
  const statusOf = (c) => state.status[c];
  const labels = groupLabels(program);
  const rows = activeGroups(program, state.choices)
    .filter(({ group }) => group.type !== 'chooseOne')
    .map(({ group: g }) => {
      const p = groupProgress(g, { catalog: data.catalog, statusOf, overrides: model.targets.overrides, unitChoices: state.unitChoices, targets: model.targets.targets, placeholders: model.targets.placeholders });
      if (!p) return '';
      const pct = p.required ? Math.round((100 * p.done) / p.required) : 100;
      const pctIp = p.required ? Math.round((100 * p.ip) / p.required) : 0;
      const label = `${p.done} of ${p.required} units completed${p.ip ? `, ${p.ip} in progress` : ''}`;
      const elective = g.type === 'chooseUnits' || g.type === 'chooseUnitsFilter';
      return `<li class="group-progress">
        <div class="group-head"><span class="group-title">${esc(labels[g.id])}</span><span class="hint">${label}</span></div>
        <div class="bar" role="img" aria-label="${esc(label)}"><span class="bar-done" style="width:${pct}%"></span><span class="bar-ip" style="width:${Math.min(pctIp, 100 - pct)}%"></span></div>
        ${g.type === 'prereqOnly' ? `<p class="hint">${esc(g.note || 'Prerequisites only; not counted in the major.')}</p>` : ''}
        ${elective ? renderPicks(app, g, p) : ''}
      </li>`;
    })
    .join('');
  return `<h3>Requirement progress</h3><ul class="groups">${rows}</ul>`;
}

function renderPicks(app, g, progress) {
  const { model, state, data } = app;
  const program = model.program;
  const picks = state.picks[g.id] || [];
  const counted = progress.courses;
  const candidates = groupCandidates(g, program, data.catalog, model.core);
  const usedElsewhere = new Set(Object.entries(state.picks).filter(([gid]) => gid !== g.id).flatMap(([, v]) => v));
  const available = candidates.filter((c) => !picks.includes(c) && !usedElsewhere.has(c) && !model.core.has(c));
  const suggestions = available.filter((c) => state.status[c]);
  const others = g.allowAdvisorCourses ? [...data.catalog.keys()].filter((c) => !candidates.includes(c) && !picks.includes(c) && !usedElsewhere.has(c) && !model.core.has(c)).sort() : [];
  const selId = idFor('pick', g.id);
  const opt = (c) => `<option value="${esc(c)}">${esc(c)}: ${esc(data.catalog.get(c)?.title || '')}${state.status[c] === 'done' ? ' (completed)' : state.status[c] === 'ip' ? ' (in progress)' : ''}</option>`;

  return `<div class="picks">
    ${
      counted.length
        ? `<p>Counting toward this requirement:</p><ul class="chips">${counted
            .map((c) => `<li>${esc(c)} <button type="button" class="link" data-action="unpick" data-group="${esc(g.id)}" data-code="${esc(c)}" aria-label="Remove ${esc(c)} from ${esc(g.title)}">Remove</button></li>`)
            .join('')}</ul>`
        : ''
    }
    ${progress.openSlots.length ? `<p class="hint">${progress.openSlots.length} open ${progress.openSlots.length === 1 ? 'slot' : 'slots'} (${progress.openSlots.reduce((s, x) => s + x.units, 0)} units). The plan reserves room for ${progress.openSlots.length === 1 ? 'it' : 'them'} until you choose.</p>` : ''}
    ${suggestions.map((c) => `<p class="callout">You marked ${esc(c)} as ${state.status[c] === 'done' ? 'completed' : 'in progress'}. <button type="button" data-action="pick" data-group="${esc(g.id)}" data-code="${esc(c)}">Count ${esc(c)} toward this requirement</button></p>`).join('')}
    ${
      progress.openSlots.length && (available.length || others.length)
        ? `<div class="inline-form">
            <label for="${selId}">Choose a course</label>
            <select id="${selId}">
              <option value="">Select a course</option>
              ${available.length ? `<optgroup label="Listed options">${available.map(opt).join('')}</optgroup>` : ''}
              ${others.length ? `<optgroup label="Other courses (only with your advisor's approval)">${others.map(opt).join('')}</optgroup>` : ''}
            </select>
            <button type="button" data-action="pick" data-group="${esc(g.id)}" data-select="${selId}">Add</button>
          </div>`
        : ''
    }
  </div>`;
}

function renderUnresolved(app) {
  const items = app.model.needs.unresolved;
  if (!items.length) return '';
  return `<div class="callout callout-warning">
    <h3>Requisites this tool cannot plan</h3>
    <p>These courses have a requisite the tool cannot schedule, such as a math course or placement score. The plan assumes you will meet it. If you already have, mark the course in step 2 (or add it under "Other completed courses"), or enter your ALEKS score in step 1.</p>
    <ul>${items.map((u) => `<li><strong>${esc(u.course)}</strong>: ${esc(prettify(u.text, app.data.programs))}</li>`).join('')}</ul>
  </div>`;
}

function renderRouteNotes(app) {
  const notes = app.model.needs.routeNotes;
  if (!notes.length) return '';
  return `<div class="callout">
    <h3>Choices the tool made for you</h3>
    <p>Where a course accepts one of several prerequisites, the tool picked the option that adds the fewest courses to your list. Ask your advisor which option fits your goals.</p>
    <ul>${notes.map((n) => `<li><strong>${esc(n.course)}</strong>: planned with ${esc(n.chosen)}; also accepted: ${esc(n.alternatives.join('; '))}</li>`).join('')}</ul>
  </div>`;
}

function reasonText(app, code) {
  const reasons = app.model.needs.needed.get(code) || [];
  const labels = app.model.program ? groupLabels(app.model.program) : {};
  return reasons
    .map((r) => (r.type === 'requirement' ? `Required: ${labels[r.groupId] || r.groupId}` : r.type === 'prerequisite' ? `Prerequisite for ${r.for}` : 'Added by you'))
    .filter((t, i, all) => all.indexOf(t) === i)
    .join(' · ');
}

const TREE_STATUS = {
  met: ['✓', 'Met'],
  unmet: ['✗', 'Not yet'],
  assumed: ['?', 'Check with advisor'],
  together: ['↔', 'Take in the same term'],
};

function renderTree(result, app) {
  if (result.kind === 'none') return '<p>No requisites listed.</p>';
  const { model, data } = app;
  const node = (r) => {
    let key = r.status;
    // A corequisite still on the list is met by taking both courses in the same term.
    if (r.kind === 'course' && r.status === MET && r.node.timing !== 'before' && !model.planInput.done.has(r.node.course) && !model.other.has(r.node.course)) key = 'together';
    const [icon, text] = TREE_STATUS[key];
    const status = `<span class="req-status status-${key}"><span aria-hidden="true">${icon}</span> ${text}</span>`;
    const label = esc(prettify(r.label, data.programs));
    if (r.children) return `<li>${status} <span class="req-label">${label}:</span><ul>${r.children.map(node).join('')}</ul></li>`;
    const flag = r.node?.flag ? `<span class="hint"> ${esc(r.node.flag)}</span>` : '';
    return `<li>${status} <span class="req-label">${label}</span>${flag}</li>`;
  };
  return `<ul class="req-tree">${node(result)}</ul>`;
}

/** Today's requisite context, where a corequisite still on the list counts as satisfiable. */
function readinessContext(model) {
  const needed = model.needs.needed;
  return {
    ...model.now,
    course: (code, timing) => {
      const s = model.now.course(code, timing);
      return s === UNMET && timing !== 'before' && needed.has(code) ? MET : s;
    },
  };
}

function courseCard(app, item) {
  const { data, model, state } = app;
  const c = data.catalog.get(item.code);
  const result = evaluate(c.req, readinessContext(model));
  const leaves = unmetLeaves(result);
  const mark = (kind, icon, text) => `<span class="status status-${kind}"><span class="status-icon" aria-hidden="true">${icon}</span> ${text}</span>`;
  let readiness;
  if (result.status === MET) readiness = mark('met', '✓', 'Ready to take now');
  else if (result.status === UNMET) readiness = mark('unmet', '✗', `Not yet: needs ${esc(leaves.map((l) => prettify(l.label, data.programs)).join('; '))}`);
  else readiness = mark('assumed', '?', 'Ready, but some requisites need an advisor check');
  const flags = activeFlags(result);
  const variable = c.units && c.units.min !== c.units.max && model.targets.overrides[item.code] == null;
  const unitsId = idFor('units', item.code);
  return `<details class="course-card" data-key="${esc(`card-${item.code}`)}">
    <summary>
      <span class="course-code">${esc(item.code)}</span>
      <span class="course-title">${esc(c.title)}</span>
      <span class="hint">${unitsText(item.units)}</span>
      <span class="reason">${esc(reasonText(app, item.code))}</span>
      <span class="readiness">${readiness}</span>
    </summary>
    <div class="card-body">
      <h4>Requisites as of today</h4>
      ${renderTree(result, app)}
      ${c.requisiteText ? `<p class="catalog-text"><span class="label">Catalog wording:</span> ${esc(c.requisiteText)}</p>` : ''}
      ${flags.map((f) => `<p class="callout callout-warning">${esc(f)}</p>`).join('')}
      ${c.notes.length ? `<ul class="notes">${c.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <p class="hint">${c.offered.length ? `Sections listed for 2026-27: ${esc(seasonsText(c.offered))}.` : 'No sections were listed for 2026-27.'} ${externalLink(c.catalogUrl, `${item.code} in the NAU catalog`)}</p>
      ${
        variable
          ? `<div class="field inline-form"><label for="${unitsId}">Units you plan to take (${c.units.min} to ${c.units.max})</label>
             <input type="number" id="${unitsId}" min="${c.units.min}" max="${c.units.max}" step="1" value="${item.units}" data-change="units" data-code="${esc(item.code)}"></div>`
          : ''
      }
      ${state.extras.includes(item.code) ? `<button type="button" data-action="remove-extra" data-code="${esc(item.code)}">Remove ${esc(item.code)} from my list</button>` : ''}
    </div>
  </details>`;
}

function renderExtras(app) {
  const { data, model, state } = app;
  const listed = new Set([...model.needs.needed.keys(), ...model.done, ...model.ip]);
  const options = [...data.catalog.keys()].filter((c) => !listed.has(c)).sort();
  return `<section class="extras">
    <h3>Add courses</h3>
    <p class="hint">Add courses you want to plan for, such as a minor or courses a graduate program requires. Their prerequisites are added for you.</p>
    <div class="inline-form">
      <label for="extra-select">Course</label>
      <select id="extra-select">
        <option value="">Select a course</option>
        ${options.map((c) => `<option value="${esc(c)}">${esc(c)}: ${esc(data.catalog.get(c).title)}</option>`).join('')}
      </select>
      <button type="button" data-action="add-extra">Add to my list</button>
    </div>
    ${
      state.extras.length
        ? `<ul class="chips">${state.extras.map((c) => `<li>${esc(c)} <button type="button" class="link" data-action="remove-extra" data-code="${esc(c)}" aria-label="Remove ${esc(c)}">Remove</button></li>`).join('')}</ul>`
        : ''
    }
  </section>`;
}
