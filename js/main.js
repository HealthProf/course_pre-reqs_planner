// App controller: loads data and state, renders the current step, and handles events.
// All state changes go through update(), which saves, recomputes and re-renders.

import { loadData } from './data.js';
import { loadState, saveState, clearState, defaultState, encodeShare, decodeShare, exportFile, importFile } from './state.js';
import { computeModel, makePlan } from './model.js';
import { setupDisclaimer } from './ui/disclaimer.js';
import { renderProgram } from './ui/program.js';
import { renderChecklist } from './ui/checklist.js';
import { renderNeeds } from './ui/needs.js';
import { renderPlanner } from './ui/planner.js';
import { renderPrint } from './ui/print.js';
import { esc, formatDate } from './ui/dom.js';

const VIEWS = { 1: renderProgram, 2: renderChecklist, 3: renderNeeds, 4: renderPlanner };
const CODE = /^[A-Z]{2,4} \d{3}[A-Z]?$/;

const app = {
  data: null,
  state: null,
  model: null,
  plan: null,
  today: new Date(),
  ui: { step: 1, search: '', open: new Map(), shareUrl: '', otherInvalid: '' },
};

const main = document.getElementById('main-content');
const live = document.getElementById('live');
const disclaimer = setupDisclaimer(() => app.data?.meta.compiled);

function announce(message) {
  live.textContent = '';
  setTimeout(() => (live.textContent = message), 60);
}

function recompute() {
  app.model = computeModel(app.data, app.state, { today: app.today });
  app.plan = makePlan(app.model);
}

function render({ focusHeading = false } = {}) {
  const active = document.activeElement;
  const activeId = active && main.contains(active) ? active.id : null;
  let selection = null;
  try {
    if (activeId && typeof active.selectionStart === 'number') selection = [active.selectionStart, active.selectionEnd];
  } catch {
    /* inputs without text selection */
  }
  const scrollY = window.scrollY;

  main.innerHTML = VIEWS[app.ui.step](app);
  restoreDetails();
  for (const b of document.querySelectorAll('.steps button')) {
    if (Number(b.dataset.step) === app.ui.step) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  }

  if (focusHeading) {
    window.scrollTo(0, 0);
    document.getElementById('step-heading')?.focus();
    return;
  }
  window.scrollTo(0, scrollY);
  if (activeId) {
    const el = document.getElementById(activeId);
    if (el) {
      el.focus({ preventScroll: true });
      if (selection) {
        try {
          el.setSelectionRange(...selection);
        } catch {
          /* ignore */
        }
      }
    }
  }
}

// Keep <details> open or closed across re-renders.
function restoreDetails() {
  for (const d of main.querySelectorAll('details[data-key]')) {
    if (app.ui.search && d.classList.contains('course-group')) continue; // search opens every group
    const saved = app.ui.open.get(d.dataset.key);
    if (saved != null) d.open = saved;
  }
}
main.addEventListener(
  'toggle',
  (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement) || !d.dataset.key) return;
    if (app.ui.search && d.classList.contains('course-group')) return;
    app.ui.open.set(d.dataset.key, d.open);
  },
  true,
);

function update(mutate, opts = {}) {
  mutate(app.state);
  saveState(app.state);
  recompute();
  render(opts);
}

const clampInput = (el) => {
  if (el.value === '') return null;
  const n = Math.round(Number(el.value));
  if (!Number.isFinite(n)) return null;
  return Math.min(Number(el.max ?? n), Math.max(Number(el.min ?? n), n));
};

/** "mat114, soc 101" -> ["MAT 114", "SOC 101"], plus the tokens that are not course codes. */
function parseCodes(text) {
  const valid = [];
  const invalid = [];
  for (const raw of text.split(/[,;\n]+/)) {
    const t = raw.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!t) continue;
    const code = t.replace(/^([A-Z]{2,4})\s?(\d{3}[A-Z]?)$/, '$1 $2');
    if (CODE.test(code)) {
      if (!valid.includes(code)) valid.push(code);
    } else invalid.push(raw.trim());
  }
  return { valid, invalid };
}

// ---------- change events (inputs, selects, radios) ----------

const onChange = {
  program(el) {
    update((s) => {
      s.programId = el.value || null;
      s.choices = {};
      s.picks = {};
      s.pins = {};
    });
    announce(el.value ? `Selected ${app.data.programs[el.value].name}.` : 'No program selected.');
  },
  choice(el) {
    update((s) => {
      s.choices[el.dataset.group] = el.value;
      s.pins = {};
    });
  },
  input(el) {
    const key = el.dataset.key;
    update((s) => {
      s.inputs[key] = el.type === 'checkbox' ? el.checked : clampInput(el);
    });
  },
  status(el) {
    const code = el.dataset.code;
    update((s) => {
      if (el.value) s.status[code] = el.value;
      else delete s.status[code];
      delete s.pins[code];
    });
  },
  other(el) {
    const { valid, invalid } = parseCodes(el.value);
    app.ui.otherInvalid = invalid.join(', ');
    update((s) => {
      s.otherCourses = valid;
    });
  },
  units(el) {
    const v = clampInput(el);
    update((s) => {
      if (v == null) delete s.unitChoices[el.dataset.code];
      else s.unitChoices[el.dataset.code] = v;
    });
  },
  setting(el) {
    const key = el.dataset.key;
    update((s) => {
      if (el.type === 'checkbox') s.settings[key] = el.checked;
      else if (key === 'startTerm') {
        s.settings.startTerm = Number(el.value);
        for (const [id, ord] of Object.entries(s.pins)) if (ord < s.settings.startTerm) delete s.pins[id];
      } else {
        const v = clampInput(el);
        if (v != null) s.settings[key] = v;
      }
    });
  },
  move(el) {
    const id = el.dataset.id;
    const ord = Number(el.value);
    update((s) => {
      s.pins[id] = ord;
    });
    const v = app.plan.validation.violations.filter((x) => x.id === id && x.level === 'error');
    announce(v.length ? `Moved. ${v.length} problem${v.length === 1 ? '' : 's'} with this move; see the list above the plan.` : 'Moved. The rest of the plan was rebuilt around it.');
  },
  async import(el) {
    const file = el.files && el.files[0];
    if (!file) return;
    try {
      const next = importFile(await file.text(), { programIds: Object.keys(app.data.programs) });
      if (!confirm('Replace your current progress with the contents of this file?')) return;
      app.state = next;
      app.ui.shareUrl = '';
      saveState(app.state);
      recompute();
      render();
      announce('Backup file opened.');
    } catch {
      alert('That file could not be read. Choose a backup file downloaded from this tool.');
    } finally {
      el.value = '';
    }
  },
};

// ---------- click events (buttons) ----------

const onClick = {
  about: () => disclaimer.open(),
  go(el) {
    app.ui.step = Number(el.dataset.step);
    render({ focusHeading: true });
  },
  pick(el) {
    const group = el.dataset.group;
    const code = el.dataset.code || document.getElementById(el.dataset.select)?.value;
    if (!code) return announce('Choose a course first.');
    update((s) => {
      s.picks[group] = [...new Set([...(s.picks[group] || []), code])];
    });
    announce(`${code} added to the requirement.`);
  },
  unpick(el) {
    update((s) => {
      s.picks[el.dataset.group] = (s.picks[el.dataset.group] || []).filter((c) => c !== el.dataset.code);
      delete s.pins[el.dataset.code];
    });
    announce(`${el.dataset.code} removed from the requirement.`);
  },
  'add-extra'() {
    const code = document.getElementById('extra-select')?.value;
    if (!code) return announce('Choose a course first.');
    update((s) => {
      if (!s.extras.includes(code)) s.extras.push(code);
    });
    announce(`${code} added to your list.`);
  },
  'remove-extra'(el) {
    update((s) => {
      s.extras = s.extras.filter((c) => c !== el.dataset.code);
      delete s.pins[el.dataset.code];
    });
    announce(`${el.dataset.code} removed from your list.`);
  },
  'use-reserve'(el) {
    update((s) => {
      s.settings.reservedCredits = Number(el.dataset.value);
    });
  },
  unpin(el) {
    update((s) => {
      delete s.pins[el.dataset.id];
    });
  },
  'clear-pins'() {
    update((s) => {
      s.pins = {};
    });
    announce('All moves undone.');
  },
  print() {
    renderPrintView();
    window.print();
  },
  export() {
    const blob = new Blob([JSON.stringify(exportFile(app.state, app.data.meta), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `course-path-plan-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    announce('Backup file downloaded.');
  },
  async share() {
    const token = await encodeShare(app.state);
    const url = `${location.origin}${location.pathname}#s=${token}`;
    app.ui.shareUrl = url;
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      /* clipboard blocked: the link is shown for manual copying */
    }
    render();
    announce(copied ? 'Share link copied.' : 'Copy the share link from the box below the buttons.');
    if (!copied) document.getElementById('share-url')?.select();
  },
  reset() {
    if (!confirm('Start over? This clears your program, courses and plan from this browser.')) return;
    clearState();
    app.state = defaultState();
    app.ui = { step: 1, search: '', open: new Map(), shareUrl: '', otherInvalid: '' };
    recompute();
    render({ focusHeading: true });
    announce('Cleared.');
  },
};

function renderPrintView() {
  if (app.data) document.getElementById('print-view').innerHTML = renderPrint(app);
}
window.addEventListener('beforeprint', renderPrintView);

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !onClick[el.dataset.action] || !app.data) return;
  e.preventDefault();
  onClick[el.dataset.action](el, e);
});
main.addEventListener('change', (e) => {
  const el = e.target;
  const handler = el.dataset && onChange[el.dataset.change];
  if (handler) handler(el);
});
main.addEventListener('input', (e) => {
  if (e.target.id === 'course-search') {
    app.ui.search = e.target.value;
    render();
  }
});

// ---------- share links ----------

async function openShareLink() {
  const m = /^#s=(.+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const shared = await decodeShare(m[1], { programIds: Object.keys(app.data.programs) });
    const hasProgress = JSON.stringify(app.state) !== JSON.stringify(defaultState());
    if (hasProgress && !confirm('Open the shared plan? It will replace the progress saved in this browser.')) return;
    app.state = shared;
    saveState(app.state);
    announce('Opened the shared plan.');
  } catch {
    alert('That share link could not be opened. It may be incomplete; ask for the link again.');
  }
}
window.addEventListener('hashchange', async () => {
  if (!app.data || !/^#s=/.test(location.hash)) return;
  await openShareLink();
  recompute();
  render({ focusHeading: true });
});

// ---------- start ----------

async function start() {
  try {
    app.data = await loadData();
  } catch (err) {
    const fileHint = location.protocol === 'file:' ? ' Browsers block data files on pages opened directly from disk; run a local web server instead (see the README).' : '';
    main.innerHTML = `<div class="callout callout-error"><h2>The course data could not be loaded</h2><p>${esc(err.message)}.${esc(fileHint)}</p></div>`;
    disclaimer.openIfNeeded();
    return;
  }
  document.getElementById('data-date').textContent = formatDate(app.data.meta.compiled);
  app.state = loadState(undefined, { programIds: Object.keys(app.data.programs) });
  await openShareLink();
  recompute();
  render();
  disclaimer.openIfNeeded();
}

start();
