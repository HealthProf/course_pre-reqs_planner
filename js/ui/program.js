// Step 1: degree program, track/option choices, and optional facts about the student.

import { activeGroups } from '../requirements.js';
import { esc, idFor, externalLink } from './dom.js';

export function renderProgram(app) {
  const { data, state } = app;
  const programs = Object.values(data.programs);
  const program = state.programId ? data.programs[state.programId] : null;

  const programRadios = programs
    .map(
      (p) => `
      <div class="choice">
        <input type="radio" name="program" id="${idFor('program', p.id)}" value="${esc(p.id)}" data-change="program" ${state.programId === p.id ? 'checked' : ''}>
        <label for="${idFor('program', p.id)}"><strong>${esc(p.name)}</strong>
          <span class="hint">Major units: ${esc(p.majorUnitsText)}. Degree total: ${esc(p.totalUnits)} units.</span></label>
      </div>`,
    )
    .join('');

  return `
  <section class="step" aria-labelledby="step-heading">
    <h2 id="step-heading" tabindex="-1">Step 1: Your degree program</h2>
    <p>Choosing your degree is optional but recommended. It lets the tool list every course the degree requires. Without one, you can build your own list of courses in step 3.</p>

    <fieldset>
      <legend>Degree program</legend>
      ${programRadios}
      <div class="choice">
        <input type="radio" name="program" id="program-none" value="" data-change="program" ${state.programId ? '' : 'checked'}>
        <label for="program-none"><strong>No program</strong>
          <span class="hint">I will choose the courses I want to plan for</span></label>
      </div>
    </fieldset>

    ${program ? renderProgramDetails(app, program) : ''}

    <fieldset>
      <legend>About you (optional)</legend>
      <p class="hint">These answers help the tool check requisites such as class standing and math placement. Leave anything you are unsure of blank.</p>
      <div class="field">
        <label for="in-credits">Total units earned so far, including transfer credit</label>
        <input type="number" id="in-credits" min="0" max="300" step="1" inputmode="numeric" data-change="input" data-key="creditsEarned" value="${state.inputs.creditsEarned ?? ''}" aria-describedby="in-credits-hint">
        <p class="hint" id="in-credits-hint">Used to estimate class standing (sophomore 30, junior 60, senior 90 units). If blank, the tool adds up only the courses you mark completed, which is usually too low.</p>
      </div>
      <div class="choice">
        <input type="checkbox" id="in-english" data-change="input" data-key="englishFoundation" ${state.inputs.englishFoundation ? 'checked' : ''}>
        <label for="in-english">I have met the Foundation English requirement</label>
      </div>
      <div class="choice">
        <input type="checkbox" id="in-math" data-change="input" data-key="mathFoundation" ${state.inputs.mathFoundation ? 'checked' : ''}>
        <label for="in-math">I have met the Math Foundation requirement</label>
      </div>
      <div class="field">
        <label for="in-aleks">ALEKS math placement score</label>
        <input type="number" id="in-aleks" min="0" max="100" step="1" inputmode="numeric" data-change="input" data-key="aleks" value="${state.inputs.aleks ?? ''}" aria-describedby="in-aleks-hint">
        <p class="hint" id="in-aleks-hint">Some chemistry and statistics courses accept an ALEKS score in place of a math course.</p>
      </div>
    </fieldset>

    <div class="step-nav">
      <button type="button" class="primary" data-action="go" data-step="2">Next: courses you have taken</button>
    </div>
  </section>`;
}

function renderProgramDetails(app, program) {
  const { state } = app;
  const choiceGroups = activeGroups(program, state.choices).filter(({ group }) => group.type === 'chooseOne');
  const choices = choiceGroups
    .map(({ group: g }) => {
      const radios = g.options
        .map((o) => {
          const id = idFor('choice', g.id, o.id);
          return `
          <div class="choice">
            <input type="radio" name="${idFor('choice', g.id)}" id="${id}" value="${esc(o.id)}" data-change="choice" data-group="${esc(g.id)}" ${state.choices[g.id] === o.id ? 'checked' : ''}>
            <label for="${id}">${esc(o.label)}${o.note ? `<span class="hint">${esc(o.note)}</span>` : ''}</label>
          </div>`;
        })
        .join('');
      return `<fieldset class="nested">
        <legend>${esc(g.title)}</legend>
        ${g.note ? `<p class="hint">${esc(g.note)}</p>` : ''}
        ${radios}
      </fieldset>`;
    })
    .join('');

  const issues = app.model.targets.issues.filter((i) => i.level === 'warning');
  return `
    <div class="callout callout-warning" role="note">
      <p><strong>Catalog year:</strong> these requirements come from the ${esc(program.catalogYear)} catalog. If you started at NAU under an earlier catalog year, your requirements may be different. Your degree audit shows the catalog year that applies to you.</p>
    </div>
    ${choices}
    ${issues.map((i) => `<p class="callout callout-warning">${esc(i.message)}</p>`).join('')}
    <details class="program-notes" data-key="program-notes">
      <summary>Notes about this degree (${program.notes.length})</summary>
      <ul>${program.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      <p>${esc(program.gradeRule)}</p>
      <p>Official sources: ${externalLink(program.catalogUrl, 'degree requirements in the NAU catalog')} and ${externalLink(program.progressionPlanUrl, 'the four-year progression plan')}.</p>
    </details>`;
}
