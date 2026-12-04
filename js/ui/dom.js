// Small helpers shared by the views. Every piece of text that goes into HTML
// passes through esc(), including text from the data files.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A DOM-safe id from arbitrary parts ("st", "BIO 201L", "done" -> "st-BIO_201L-done"). */
export const idFor = (...parts) => parts.map((p) => String(p).replace(/[^A-Za-z0-9_]+/g, '_')).join('-');

export const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const SEASON_ORDER = ['fall', 'winter', 'spring', 'summer'];
export const seasonsText = (list) =>
  [...list].sort((a, b) => SEASON_ORDER.indexOf(a) - SEASON_ORDER.indexOf(b)).map(cap1).join(', ');

export const unitsText = (u) => `${u} ${u === 1 ? 'unit' : 'units'}`;

export function formatDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Status of a requisite or check, shown with a symbol and words (never color alone). */
export const STATUS = {
  met: { icon: '✓', text: 'Met' },
  unmet: { icon: '✗', text: 'Not yet' },
  assumed: { icon: '?', text: 'Check with advisor' },
  error: { icon: '✗', text: 'Problem' },
  warning: { icon: '!', text: 'Warning' },
  note: { icon: 'i', text: 'Note' },
};

export const badge = (kind, extra = '') =>
  `<span class="status status-${kind}"><span class="status-icon" aria-hidden="true">${STATUS[kind].icon}</span> ${STATUS[kind].text}${extra}</span>`;

/** Replace program ids in generated text with readable names. */
export function prettify(text, programs) {
  let out = String(text);
  for (const [id, p] of Object.entries(programs)) out = out.split(id).join(p.shortName);
  return out;
}

export const externalLink = (href, text) =>
  `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}<span class="sr-only"> (opens in a new tab)</span></a>`;
