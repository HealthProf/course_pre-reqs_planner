// Step 4: plan settings, the term-by-term plan, problems, and save/share/print actions.

import { termLabel, termSequence, startTermOptions, seasonOf } from '../terms.js';
import { STRATEGIES } from '../scheduler.js';
import { esc, idFor, badge, unitsText, prettify } from './dom.js';

export function renderPlanner(app) {
  const { model, plan, state } = app;
  const s = plan.settings;
  const empty = model.items.length === 0;

  return `
  <section class="step" aria-labelledby="step-heading">
    <h2 id="step-heading" tabindex="-1">Step 4: Semester plan (optional)</h2>
    <p>The plan orders your remaining courses by their requisites and by the official progression plan, at the load you choose. It is a starting point for a conversation with your advisor, not a registration schedule.</p>

    ${renderSettings(app)}

    ${empty ? '<p class="callout">There is nothing to plan yet. Choose a degree in step 1 or add courses in step 3.</p>' : `${renderSummary(app)}${renderProblems(app)}${renderTerms(app)}${renderNotes(app)}`}

    ${renderActions(app)}

    <div class="step-nav">
      <button type="button" data-action="go" data-step="3">Back</button>
    </div>
  </section>`;
}

function numberField(id, label, value, min, max, key, hint) {
  return `<div class="field">
    <label for="${id}">${label}</label>
    <input type="number" id="${id}" min="${min}" max="${max}" step="1" inputmode="numeric" value="${value}" data-change="setting" data-key="${key}" ${hint ? `aria-describedby="${id}-hint"` : ''}>
    ${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}
  </div>`;
}

function renderSettings(app) {
  const { plan, model } = app;
  const s = plan.settings;
  const terms = startTermOptions(app.today, 3);
  const avg = model.hints.avgNonMajorUnits;
  const suggestion = Math.round(avg);
  const major = Math.max(0, s.targetCredits - s.reservedCredits);
  return `<fieldset class="settings">
    <legend>Plan settings</legend>
    <div class="settings-grid">
      <div class="field">
        <label for="set-start">First term to plan</label>
        <select id="set-start" data-change="setting" data-key="startTerm">
          ${terms.map((t) => `<option value="${t}" ${t === s.startTerm ? 'selected' : ''}>${termLabel(t)}</option>`).join('')}
        </select>
      </div>
      ${numberField('set-target', 'Total units per Fall or Spring term', s.targetCredits, 1, 24, 'targetCredits', 'Full time is 12 or more; 15 a term finishes 120 units in four years.')}
      ${numberField(
        'set-reserved',
        'Units per term kept for general studies and other courses',
        s.reservedCredits,
        0,
        21,
        'reservedCredits',
        `That leaves ${major} units a term for the courses in this plan. ${
          model.program && avg
            ? `The official progression plan averages about ${avg} units a term of general studies and electives. <button type="button" class="link" data-action="use-reserve" data-value="${suggestion}">Use ${suggestion}</button>`
            : ''
        } If you have finished your general studies, use 0.`,
      )}
    </div>
    <div class="settings-grid">
      <div>
        <div class="choice"><input type="checkbox" id="set-summer" data-change="setting" data-key="includeSummer" ${s.includeSummer ? 'checked' : ''}><label for="set-summer">Plan Summer terms</label></div>
        ${s.includeSummer ? numberField('set-summer-units', 'Units each Summer', s.summerCredits, 0, 15, 'summerCredits') : ''}
      </div>
      <div>
        <div class="choice"><input type="checkbox" id="set-winter" data-change="setting" data-key="includeWinter" ${s.includeWinter ? 'checked' : ''}><label for="set-winter">Plan Winter terms</label></div>
        ${s.includeWinter ? numberField('set-winter-units', 'Units each Winter', s.winterCredits, 0, 6, 'winterCredits') : ''}
      </div>
      <div>
        <div class="choice"><input type="checkbox" id="set-offer" data-change="setting" data-key="useOfferings" ${s.useOfferings ? 'checked' : ''} aria-describedby="set-offer-hint"><label for="set-offer">Use the seasons courses were offered in 2026-27</label></div>
        <p class="hint" id="set-offer-hint">An estimate from one year of schedules. Course schedules change; check the class schedule each term.</p>
      </div>
    </div>
  </fieldset>`;
}

function renderSummary(app) {
  const { model, plan, data } = app;
  const used = plan.terms.filter((t) => t.items.length);
  if (!used.length) return '';
  const last = used[used.length - 1];
  const majorPlanned = plan.terms.reduce((s, t) => s + t.majorUnits, 0);
  const reserved = plan.terms.reduce((s, t) => s + (t.ord <= last.ord ? t.reserved : 0), 0);
  const start = model.planInput.startCredits;
  const total = start + majorPlanned + reserved;
  const program = model.program;
  let totalNote = '';
  const soFar = `${start} so far${model.credits.estimated ? ', counted only from courses marked here' : ''}`;
  if (program) {
    const gap = program.totalUnits - total;
    if (gap > 0) {
      totalNote = `<p class="callout callout-warning">By the end of this plan you would have about <strong>${total}</strong> units (${soFar}, ${majorPlanned} planned, ${reserved} reserved). The degree needs at least ${program.totalUnits}, so you would need about ${gap} more units of general studies or electives. Reserve more units a term or add terms.</p>`;
    } else {
      const extra = -gap >= 2 * plan.settings.reservedCredits && plan.settings.reservedCredits > 0
        ? ` That is ${-gap} more than the degree needs. If most of your general studies are done, reserving fewer units a term would shorten the plan.`
        : '';
      totalNote = `<p class="hint">By the end of this plan you would have about ${total} units (${soFar}, ${majorPlanned} planned, ${reserved} reserved). The degree needs at least ${program.totalUnits}, along with General Studies, upper-division and GPA rules this tool does not check.${extra}</p>`;
    }
  }
  const strategy = STRATEGIES.find((x) => x.id === plan.strategy);
  return `<div class="plan-summary">
    <p class="summary-line">Planned through <strong>${esc(last.label)}</strong>: ${used.length} ${used.length === 1 ? 'term' : 'terms'}, ${majorPlanned} units of planned courses.</p>
    <p class="hint">The planner tries a few orderings and keeps the one that finishes first; ties go to the order of the official progression plan. This plan uses: ${esc(strategy ? strategy.label : 'progression-plan order first')}.</p>
    ${totalNote}
  </div>`;
}

function renderProblems(app) {
  const { plan, data } = app;
  const errors = plan.validation.violations.filter((v) => v.level === 'error');
  const warnings = [...plan.warnings, ...plan.validation.violations.filter((v) => v.level === 'warning')];
  if (!errors.length && !warnings.length && !plan.unplaced.length) {
    return `<p class="callout callout-ok">${badge('met')} Every placed course has its requisites in an earlier term (or the same term where allowed).</p>`;
  }
  return `<div class="problems" role="region" aria-label="Problems with this plan">
    ${errors.length ? `<h3>Problems to fix (${errors.length})</h3><ul class="issue-list">${errors.map((v) => `<li>${badge('error')} ${esc(prettify(v.message, data.programs))}</li>`).join('')}</ul>` : ''}
    ${warnings.length ? `<h3>Warnings (${warnings.length})</h3><ul class="issue-list">${warnings.map((v) => `<li>${badge('warning')} ${esc(v.message)}</li>`).join('')}</ul>` : ''}
    ${
      plan.unplaced.length
        ? `<h3>Not placed (${plan.unplaced.length})</h3><ul class="issue-list">${plan.unplaced.map((u) => `<li>${badge('unmet')} <strong>${esc(u.label)}</strong>: ${esc(u.reasons.map((r) => prettify(r, data.programs)).join(' '))}</li>`).join('')}</ul>`
        : ''
    }
  </div>`;
}

function renderTerms(app) {
  const { plan, state, data } = app;
  const s = plan.settings;
  const lastOrd = plan.terms.length ? plan.terms[plan.terms.length - 1].ord : s.startTerm;
  const moveTargets = termSequence(s.startTerm, 40, s).filter((o) => o <= lastOrd + 8);
  const pinnedIds = new Set(Object.keys(state.pins));
  const cards = plan.terms
    .map((t) => {
      const total = t.majorUnits + t.reserved;
      const rows = t.items
        .map((i) => {
          const c = i.kind === 'course' ? data.catalog.get(i.code) : null;
          const selId = idFor('move', i.id);
          const pinned = pinnedIds.has(i.id);
          return `<li class="plan-item${pinned ? ' pinned' : ''}">
            <div class="plan-item-main">
              <span class="course-code">${esc(i.kind === 'course' ? i.code : 'Elective')}</span>
              <span class="course-title">${esc(c ? c.title : i.label)}</span>
              <span class="hint">${unitsText(i.units)}</span>
            </div>
            <div class="plan-item-actions">
              <label class="sr-only" for="${selId}">Move ${esc(i.label)} to another term</label>
              <select id="${selId}" data-change="move" data-id="${esc(i.id)}">
                ${moveTargets.map((o) => `<option value="${o}" ${o === t.ord ? 'selected' : ''}>${o === t.ord ? `In ${termLabel(o)}` : `Move to ${termLabel(o)}`}</option>`).join('')}
              </select>
              ${pinned ? `<span class="pin-label">Moved by you</span> <button type="button" class="link" data-action="unpin" data-id="${esc(i.id)}" aria-label="Let the planner place ${esc(i.label)} again">Undo move</button>` : ''}
            </div>
          </li>`;
        })
        .join('');
      return `<section class="term-card season-${seasonOf(t.ord)}" aria-labelledby="${idFor('term', t.ord)}">
        <h3 id="${idFor('term', t.ord)}">${esc(t.label)}</h3>
        <p class="term-load">${t.majorUnits} planned${t.reserved ? ` + ${t.reserved} reserved = ${total} units` : ' units'}${t.majorUnits > t.capacity ? ' <span class="status status-warning">over your load</span>' : ''}</p>
        ${rows ? `<ul class="plan-items">${rows}</ul>` : '<p class="hint">No planned courses this term.</p>'}
        ${t.reserved ? `<p class="reserved">${t.reserved} units: general studies or other courses</p>` : ''}
      </section>`;
    })
    .join('');
  return `<h3 class="sr-only">Terms</h3>
    ${pinnedIds.size ? `<p>${pinnedIds.size} ${pinnedIds.size === 1 ? 'course stays' : 'courses stay'} where you moved ${pinnedIds.size === 1 ? 'it' : 'them'}; the rest are planned around them. <button type="button" class="link" data-action="clear-pins">Undo all moves</button></p>` : ''}
    <div class="term-grid">${cards}</div>`;
}

function renderNotes(app) {
  const { plan, data } = app;
  const notes = plan.validation.notes;
  if (!notes.length) return '';
  return `<details class="advisor-notes" data-key="advisor-notes" open>
    <summary>Questions for your advisor (${notes.length})</summary>
    <p class="hint">Requirements the tool cannot check, such as instructor consent, milestones, and catalog inconsistencies.</p>
    <ul>${notes.map((n) => `<li>${esc(prettify(n.message, data.programs))}</li>`).join('')}</ul>
  </details>`;
}

function renderActions(app) {
  return `<section class="actions" aria-labelledby="actions-heading">
    <h3 id="actions-heading">Save, share or print</h3>
    <p class="hint">Your progress is saved in this browser automatically. Nothing is sent to a server.</p>
    <div class="button-row">
      <button type="button" data-action="print">Print or save as PDF</button>
      <button type="button" data-action="export">Download a backup file</button>
      <input type="file" id="import-file" accept=".json,application/json" class="visually-hidden-file" data-change="import">
      <label class="button" for="import-file">Open a backup file</label>
      <button type="button" data-action="share">Copy a share link</button>
      <button type="button" class="danger" data-action="reset">Start over</button>
    </div>
    <p class="hint">A share link holds your course list and settings inside the link itself (after the # sign), so it is not stored anywhere. Anyone you send it to can see what is in it.</p>
    ${app.ui.shareUrl ? `<div class="field"><label for="share-url">Share link</label><input type="text" id="share-url" readonly value="${esc(app.ui.shareUrl)}"></div>` : ''}
  </section>`;
}
