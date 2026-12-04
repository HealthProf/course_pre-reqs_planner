import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { assemble } from '../js/data.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readJson = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

export function loadDataSync() {
  const meta = readJson('data/meta.json');
  const programs = {};
  for (const { id, file } of meta.programs) programs[id] = readJson(path.join('data', file));
  return assemble({
    meta,
    snapshot: readJson('data/source/catalog-snapshot.json'),
    logic: readJson('data/requisite-logic.json'),
    plans: readJson('data/source/progression-plans.json'),
    programs,
  });
}
