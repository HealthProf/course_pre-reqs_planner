// App state: shape, validation, browser persistence, share links and file export.
// Nothing here talks to a server. Share links keep the state in the URL fragment
// (after "#"), which browsers do not send to the web server.

export const STATE_VERSION = 1;
const STORAGE_KEY = 'coursePathPlanner.state.v1';
const ACK_KEY = 'coursePathPlanner.disclaimerAck';

export function defaultState() {
  return {
    v: STATE_VERSION,
    programId: null,
    choices: {},
    picks: {},
    extras: [],
    status: {}, // code -> 'done' | 'ip'
    otherCourses: [],
    inputs: { creditsEarned: null, englishFoundation: false, mathFoundation: false, aleks: null },
    settings: {
      startTerm: null,
      targetCredits: 15,
      reservedCredits: 6,
      includeSummer: false,
      summerCredits: 6,
      includeWinter: false,
      winterCredits: 3,
      useOfferings: true,
    },
    unitChoices: {},
    pins: {},
  };
}

const CODE = /^[A-Z]{2,4} \d{3}[A-Z]?$/;
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const num = (x, lo, hi, dflt) => {
  const n = Number(x);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : dflt;
};

/** Accept only known keys and well-formed values from untrusted input (storage, files, links). */
export function sanitizeState(raw, { programIds = null } = {}) {
  const s = defaultState();
  if (!isObj(raw)) return s;
  if (typeof raw.programId === 'string' && (!programIds || programIds.includes(raw.programId))) s.programId = raw.programId;
  if (isObj(raw.choices)) for (const [k, v] of Object.entries(raw.choices)) if (typeof v === 'string' && k.length < 64 && v.length < 64) s.choices[k] = v;
  if (isObj(raw.picks)) {
    for (const [k, v] of Object.entries(raw.picks)) if (Array.isArray(v) && k.length < 64) s.picks[k] = v.filter((c) => typeof c === 'string' && CODE.test(c)).slice(0, 40);
  }
  if (Array.isArray(raw.extras)) s.extras = [...new Set(raw.extras.filter((c) => typeof c === 'string' && CODE.test(c)))].slice(0, 80);
  if (isObj(raw.status)) for (const [k, v] of Object.entries(raw.status)) if (CODE.test(k) && (v === 'done' || v === 'ip')) s.status[k] = v;
  if (Array.isArray(raw.otherCourses)) s.otherCourses = [...new Set(raw.otherCourses.filter((c) => typeof c === 'string' && CODE.test(c)))].slice(0, 80);
  if (isObj(raw.inputs)) {
    const i = raw.inputs;
    s.inputs.creditsEarned = i.creditsEarned === null || i.creditsEarned === '' ? null : num(i.creditsEarned, 0, 300, null);
    s.inputs.englishFoundation = i.englishFoundation === true;
    s.inputs.mathFoundation = i.mathFoundation === true;
    s.inputs.aleks = i.aleks === null || i.aleks === '' ? null : num(i.aleks, 0, 100, null);
  }
  if (isObj(raw.settings)) {
    const t = raw.settings;
    const d = s.settings;
    s.settings = {
      startTerm: t.startTerm == null ? null : num(t.startTerm, 2000 * 4, 2100 * 4, null),
      targetCredits: num(t.targetCredits, 1, 24, d.targetCredits),
      reservedCredits: num(t.reservedCredits, 0, 21, d.reservedCredits),
      includeSummer: t.includeSummer === true,
      summerCredits: num(t.summerCredits, 0, 15, d.summerCredits),
      includeWinter: t.includeWinter === true,
      winterCredits: num(t.winterCredits, 0, 6, d.winterCredits),
      useOfferings: t.useOfferings !== false,
    };
  }
  if (isObj(raw.unitChoices)) for (const [k, v] of Object.entries(raw.unitChoices)) if (CODE.test(k)) s.unitChoices[k] = num(v, 0, 12, undefined);
  if (isObj(raw.pins)) for (const [k, v] of Object.entries(raw.pins)) if (k.length < 80) { const o = num(v, 2000 * 4, 2100 * 4, null); if (o != null) s.pins[k] = o; }
  return s;
}

// ---------- browser persistence ----------

export function loadState(storage = globalThis.localStorage, opts) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? sanitizeState(JSON.parse(raw), opts) : defaultState();
  } catch {
    return defaultState();
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or disabled: the app keeps working without saving */
  }
}

export function clearState(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function getAck(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(ACK_KEY);
  } catch {
    return null;
  }
}

export function setAck(version, storage = globalThis.localStorage) {
  try {
    storage?.setItem(ACK_KEY, version);
  } catch {
    /* ignore */
  }
}

// ---------- share links ----------

function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Encode state for the URL fragment: "z" + deflated base64url, or "j" + plain base64url. */
export async function encodeShare(state) {
  const json = new TextEncoder().encode(JSON.stringify(state));
  if (typeof CompressionStream === 'function') {
    try {
      return 'z' + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
    } catch {
      /* fall through */
    }
  }
  return 'j' + toBase64Url(json);
}

export async function decodeShare(token, opts) {
  if (typeof token !== 'string' || token.length < 2 || token.length > 20000) throw new Error('Invalid share link');
  const kind = token[0];
  let bytes = fromBase64Url(token.slice(1));
  if (kind === 'z') {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot open compressed share links');
    bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  } else if (kind !== 'j') {
    throw new Error('Invalid share link');
  }
  return sanitizeState(JSON.parse(new TextDecoder().decode(bytes)), opts);
}

// ---------- file export / import ----------

export function exportFile(state, meta) {
  return {
    app: 'Course Path Planner (Unofficial)',
    notice: 'Unofficial planning file. Not affiliated with Northern Arizona University. Confirm your plan with your academic advisor.',
    exportedAt: new Date().toISOString(),
    dataVersion: meta?.dataVersion ?? null,
    state,
  };
}

export function importFile(text, opts) {
  const parsed = JSON.parse(text);
  return sanitizeState(isObj(parsed) && parsed.state ? parsed.state : parsed, opts);
}
