// Term arithmetic. A term is identified by an integer "ord" that increases in
// calendar order: Spring (Jan-May), Summer (May-Aug), Fall (Aug-Dec), Winter
// (the December-January session, labeled with the December year, as NAU does).

export const SEASONS = ['spring', 'summer', 'fall', 'winter'];
const LABEL = { spring: 'Spring', summer: 'Summer', fall: 'Fall', winter: 'Winter' };

export function termOrd(year, season) {
  const i = SEASONS.indexOf(season);
  if (i < 0) throw new Error(`Unknown season: ${season}`);
  return year * 4 + i;
}

export function termFromOrd(ord) {
  return { year: Math.floor(ord / 4), season: SEASONS[((ord % 4) + 4) % 4] };
}

export function termLabel(ord) {
  const { year, season } = termFromOrd(ord);
  return `${LABEL[season]} ${year}`;
}

export function seasonOf(ord) {
  return termFromOrd(ord).season;
}

export function isMainTerm(ord) {
  const s = seasonOf(ord);
  return s === 'fall' || s === 'spring';
}

/** Parse "Fall 2026" (as written on catalog pages) into an ord. */
export function parseTermLabel(label) {
  const m = /^(Spring|Summer|Fall|Winter)\s+(\d{4})$/i.exec(String(label).trim());
  if (!m) return null;
  return termOrd(Number(m[2]), m[1].toLowerCase());
}

/** The next Fall or Spring term that has not started yet on the given date. */
export function defaultStartTerm(date = new Date()) {
  const y = date.getFullYear();
  const m = date.getMonth(); // 0 = January
  const d = date.getDate();
  // Approximate start dates: Spring mid-January, Fall late August.
  if (m === 0 && d < 10) return termOrd(y, 'spring');
  if (m < 7 || (m === 7 && d < 20)) return termOrd(y, 'fall');
  return termOrd(y + 1, 'spring');
}

/**
 * Generate the sequence of plannable terms starting at startOrd (inclusive).
 * Summer and Winter terms are included only when enabled.
 */
export function termSequence(startOrd, count, { includeSummer = false, includeWinter = false } = {}) {
  const out = [];
  let ord = startOrd;
  while (out.length < count) {
    const s = seasonOf(ord);
    if (s === 'fall' || s === 'spring' || (s === 'summer' && includeSummer) || (s === 'winter' && includeWinter)) {
      out.push(ord);
    }
    ord += 1;
  }
  return out;
}

/** Terms offered for selection in the UI (a window around today). */
export function startTermOptions(date = new Date(), years = 3) {
  const first = defaultStartTerm(date) - 4;
  return termSequence(first, years * 4 + 4, { includeSummer: true, includeWinter: true });
}
