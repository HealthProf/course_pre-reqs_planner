#!/usr/bin/env node
// Fetches a snapshot of public course and progression-plan information from the
// NAU Academic Catalog for the courses listed in scripts/catalog-scope.json.
//
// Output:
//   data/source/catalog-snapshot.json   per-course facts (title, units, sections, requisite text)
//   data/source/progression-plans.json  term-by-term rows of each "Classic" progression plan
//
// The snapshot stores short factual excerpts only (titles, units, offered terms,
// requisite statements, plan rows). It does not store course descriptions.
//
// Usage:  node scripts/fetch-catalog.mjs
// Behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1 (Node 22.21+).

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scope = JSON.parse(await readFile(path.join(root, 'scripts/catalog-scope.json'), 'utf8'));
const BASE = 'https://catalog.nau.edu';
const DELAY_MS = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'course-path-planner-data-refresh' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === 3) throw new Error(`${url}: ${err.message}`);
      await sleep(1000 * attempt);
    }
  }
}

const decode = (s) =>
  s
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

const stripTags = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

const REQ_LABEL = /^(Prerequisite|Corequisite|Co-Requisite|Pre- or Corequisite|Prerequisite or Corequisite)/i;

function parseCoursePage(html, code) {
  const body = stripComments(html);
  const h2 = body.match(/<h2>\s*([^<]+?)\s*<\/h2>/);
  const heading = h2 ? decode(h2[1]).replace(/\s+/g, ' ') : '';
  const title = heading.startsWith(code + ' - ') ? heading.slice(code.length + 3).trim() : null;

  // Split into <strong>Label:</strong> value chunks.
  const fields = [];
  const re = /<strong>\s*([^<]+?)\s*:?\s*<\/strong>([\s\S]*?)(?=<strong>|<\/div>)/g;
  let m;
  while ((m = re.exec(body))) {
    fields.push({ label: decode(m[1]).replace(/:$/, '').trim(), raw: m[2] });
  }
  const field = (name) => fields.find((f) => f.label.toLowerCase() === name.toLowerCase());

  // Units are "3" or a range such as "1-6". The page can append status text after the number.
  const unitsText = field('Units') ? stripTags(field('Units').raw) : '';
  const units = (unitsText.match(/^\d+(?:\s*-\s*\d+)?/) || [null])[0]?.replace(/\s+/g, '') ?? null;
  const sectionsField = field('Sections offered');
  const sections = sectionsField
    ? [...sectionsField.raw.matchAll(/>\s*((?:Fall|Spring|Summer|Winter) \d{4})\s*</g)].map((x) => x[1])
    : [];
  const noSectionsOffered = /No sections currently offered/i.test(body);

  const requisiteParts = fields
    .filter((f) => REQ_LABEL.test(f.label))
    .map((f) => `${f.label}: ${stripTags(f.raw)}`);
  const attributes = field('Course Attributes') ? stripTags(field('Course Attributes').raw) : null;

  // Keep only description sentences that state requisites or consent (not the description itself).
  const desc = field('Description') ? stripTags(field('Description').raw) : '';
  const descriptionRequisiteNotes = desc
    .split(/(?<=\.)\s+/)
    .filter((s) => /consent|prerequisite|corequisite|approval|recommended:/i.test(s));

  return {
    title,
    units,
    sections,
    noSectionsOffered,
    requisiteText: requisiteParts.join(' ') || null,
    attributes,
    descriptionRequisiteNotes,
  };
}

async function fetchCourse(code) {
  const [subject, number] = code.split(' ');
  const searchUrl = `${BASE}/Courses/results?subject=${encodeURIComponent(subject)}&catNbr=${encodeURIComponent(number)}&term=${scope.term}`;
  const results = await get(searchUrl);
  const links = [...results.matchAll(/href="[^"]*course\?courseId=(\d+)[^"]*"[^>]*>\s*([^<]+)</g)];
  const hit = links.find(([, , label]) => decode(label).replace(/\s+/g, ' ').trim().startsWith(`${code} -`));
  if (!hit) return { code, found: false };
  const courseId = hit[1];
  const url = `${BASE}/Courses/course?courseId=${courseId}&term=${scope.term}`;
  await sleep(DELAY_MS);
  const page = await get(url);
  return { code, found: true, courseId, url, ...parseCoursePage(page, code) };
}

function parsePlan(html) {
  const body = stripComments(html);
  const terms = [];
  const termRe = /Year (\d+)(?:&#160;|\s)*<\/span>\s*Term (\d+):\s*(Fall|Spring|Summer|Winter)/g;
  const marks = [...body.matchAll(termRe)].map((m) => ({ year: +m[1], term: +m[2], season: m[3], index: m.index }));
  marks.forEach((mk, i) => {
    const chunk = body.slice(mk.index, i + 1 < marks.length ? marks[i + 1].index : body.length);
    const rows = [];
    // Each plan row is a <tr> with a title cell (class "classTitle" or "classTitlenodata")
    // and a units cell, optionally followed by a <tr class="classDetails"> with notes.
    const trs = [...chunk.matchAll(/<tr(?:\s+class="([^"]*)")?\s*>([\s\S]*?)<\/tr>/g)];
    trs.forEach((tr) => {
      const [, cls, inner] = tr;
      if (cls === 'classDetails') {
        const last = rows[rows.length - 1];
        if (last) {
          const details = stripTags(inner);
          last.gradeRequired = (details.match(/Grade Required:\s*(.*?)(?:Notes:|$)/) || [])[1]?.trim() || null;
          last.notes = (details.match(/Notes:\s*(.*)$/) || [])[1]?.trim() || null;
        }
        return;
      }
      const t = inner.match(/<td class="classTitle(?:nodata)?">([\s\S]*?)<\/td>\s*<td class="center">([\s\S]*?)<\/td>/);
      if (!t) return;
      const label = stripTags(t[1]);
      const codeMatch = label.match(/^([A-Z]{2,4}) (\d{3}[A-Z]?)\b/);
      rows.push({
        code: codeMatch ? `${codeMatch[1]} ${codeMatch[2]}` : null,
        label,
        units: stripTags(t[2]),
        gradeRequired: null,
        notes: null,
      });
    });
    terms.push({ year: mk.year, term: mk.term, season: mk.season, rows });
  });
  return terms;
}

async function main() {
  const codes = [...scope.degree.map((c) => [c, 'degree']), ...scope.supporting.map((c) => [c, 'supporting'])];
  const courses = {};
  for (const [code, kind] of codes) {
    process.stdout.write(`${code} `);
    courses[code] = { scope: kind, ...(await fetchCourse(code)) };
    await sleep(DELAY_MS);
  }
  process.stdout.write('\n');

  const fetchedAt = new Date().toISOString().slice(0, 10);
  await writeFile(
    path.join(root, 'data/source/catalog-snapshot.json'),
    JSON.stringify({ source: `${BASE} course pages`, catalogYear: scope.catalogYear, term: scope.term, fetchedAt, courses }, null, 1) + '\n',
  );

  const plans = {};
  for (const plan of scope.programs) {
    const url = `${BASE}/ProgressionPlans/view.jsp?inst=NAU00&cat=${scope.catalogYear}&type=4YR&plan=${plan}&sub=%20`;
    plans[plan] = { url, terms: parsePlan(await get(url)) };
    await sleep(DELAY_MS);
  }
  await writeFile(
    path.join(root, 'data/source/progression-plans.json'),
    JSON.stringify({ source: `${BASE}/ProgressionPlans`, catalogYear: scope.catalogYear, fetchedAt, plans }, null, 1) + '\n',
  );

  const missing = Object.values(courses).filter((c) => !c.found).map((c) => c.code);
  console.log(`Fetched ${Object.keys(courses).length} courses (${missing.length} not found: ${missing.join(', ') || 'none'}).`);
  for (const [p, v] of Object.entries(plans)) console.log(`${p}: ${v.terms.length} terms, ${v.terms.reduce((n, t) => n + t.rows.length, 0)} rows`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
