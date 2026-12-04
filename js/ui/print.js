// Print view: a plain worksheet with the disclaimer on it, rendered into #print-view
// before printing. It is hidden on screen.

import { disclaimerPoints } from './disclaimer.js';
import { esc, formatDate, unitsText, prettify } from './dom.js';
import { activeGroups } from '../requirements.js';

export function renderPrint(app) {
  const { data, model, plan, state } = app;
  const program = model.program;
  const choiceText = program
    ? activeGroups(program, state.choices)
        .filter(({ group }) => group.type === 'chooseOne' && state.choices[group.id])
        .map(({ group }) => group.options.find((o) => o.id === state.choices[group.id])?.label)
        .filter(Boolean)
    : [];
  const today = formatDate(app.today.toISOString().slice(0, 10));
  const errors = plan.validation.violations.filter((v) => v.level === 'error');
  const warnings = plan.validation.violations.filter((v) => v.level === 'warning');

  const terms = plan.terms
    .filter((t) => t.items.length || t.reserved)
    .map(
      (t) => `<tr>
        <th scope="row">${esc(t.label)}</th>
        <td>${t.items.map((i) => `${esc(i.kind === 'course' ? `${i.code} ${data.catalog.get(i.code)?.title || ''}` : i.label)} (${i.units})`).join('<br>') || 'None'}</td>
        <td>${t.majorUnits}${t.reserved ? ` + ${t.reserved} reserved` : ''}</td>
      </tr>`,
    )
    .join('');

  return `
    <header>
      <h1>Course Path Planner (Unofficial): planning worksheet</h1>
      <p>Printed ${esc(today)}. ${program ? `Degree: ${esc(program.name)} (${esc(program.catalogYear)} catalog).` : 'No degree selected.'} ${choiceText.length ? `Choices: ${esc(choiceText.join('; '))}.` : ''}</p>
    </header>
    <div class="print-disclaimer">
      <p><strong>Not an official NAU document.</strong></p>
      <ul>${disclaimerPoints(data.meta.compiled).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    </div>
    <h2>Semester plan</h2>
    <p>Settings: ${plan.settings.targetCredits} units per Fall/Spring term with ${plan.settings.reservedCredits} kept for general studies and other courses${plan.settings.includeSummer ? `; Summer up to ${plan.settings.summerCredits}` : ''}${plan.settings.includeWinter ? `; Winter up to ${plan.settings.winterCredits}` : ''}. Units counted so far: ${model.planInput.startCredits}${model.credits.estimated ? ' (estimated from courses marked complete)' : ''}.</p>
    ${terms ? `<table><thead><tr><th scope="col">Term</th><th scope="col">Courses (units)</th><th scope="col">Units</th></tr></thead><tbody>${terms}</tbody></table>` : '<p>No plan.</p>'}
    ${plan.unplaced.length ? `<h2>Not placed</h2><ul>${plan.unplaced.map((u) => `<li>${esc(u.label)}: ${esc(u.reasons.join(' '))}</li>`).join('')}</ul>` : ''}
    ${errors.length ? `<h2>Problems</h2><ul>${errors.map((v) => `<li>${esc(prettify(v.message, data.programs))}</li>`).join('')}</ul>` : ''}
    ${warnings.length ? `<h2>Warnings</h2><ul>${warnings.map((v) => `<li>${esc(v.message)}</li>`).join('')}</ul>` : ''}
    ${model.needs.unresolved.length ? `<h2>Requisites this tool cannot plan</h2><ul>${model.needs.unresolved.map((u) => `<li>${esc(u.course)}: ${esc(prettify(u.text, data.programs))}</li>`).join('')}</ul>` : ''}
    ${plan.validation.notes.length ? `<h2>Questions for my advisor</h2><ul>${plan.validation.notes.map((n) => `<li>${esc(prettify(n.message, data.programs))}</li>`).join('')}</ul>` : ''}
    <h2>Completed or in progress</h2>
    <p>Completed: ${[...model.done].sort().map(esc).join(', ') || 'none marked'}.${model.ip.size ? ` In progress: ${[...model.ip].sort().map(esc).join(', ')}.` : ''}${model.other.size ? ` Other: ${[...model.other].map(esc).join(', ')}.` : ''}</p>
    <h2>Notes from my advising appointment</h2>
    <div class="note-lines"></div>
    <p class="print-footer">Made with Course Path Planner (Unofficial), a student-built tool that is not affiliated with Northern Arizona University. ${unitsText(model.items.reduce((s, i) => s + i.units, 0))} remaining in this plan.</p>`;
}
