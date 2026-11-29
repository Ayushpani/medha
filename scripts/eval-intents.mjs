// Measures the on-phone engine (public/js/brain.js) on labelled sentences. This is the engine that runs with no
// internet and no AI key, and that answers phone controls instantly.
//   test/eval/utterances.json  the development set: the rules were improved against it
//   test/eval/holdout.json     the held-out set: written afterwards and never used to change the rules,
//                              so its score is the honest estimate for new sentences
// Prints accuracy overall, by language and by intent, and every miss. Writes docs/eval-results.json.
// Usage: npm run eval            (add --strict to fail below the floors in test/eval/floor.json, as CI does)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify } from '../public/js/brain.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const load = (f) => JSON.parse(readFileSync(path.join(root, 'test/eval', f), 'utf8')).items;
const now = new Date('2026-11-29T10:00:00+05:30');
const pct = (a, b) => (100 * a / b).toFixed(1) + '%';

function evaluate(items) {
  const byLanguage = {};
  const byIntent = {};
  const misses = [];
  let correct = 0;
  const started = process.hrtime.bigint();
  for (const it of items) {
    const r = classify(it.text, { now });
    const gotAction = r.action && r.action.type;
    const ok = r.intent === it.intent && (!it.action || gotAction === it.action);
    if (ok) correct += 1;
    else misses.push({ lang: it.lang, text: it.text, expected: it.intent + (it.action ? ':' + it.action : ''), got: r.intent + (gotAction ? ':' + gotAction : '') });
    for (const [bucket, key] of [[byLanguage, it.lang], [byIntent, it.intent + (it.action ? ':' + it.action : '')]]) {
      bucket[key] = bucket[key] || { n: 0, ok: 0 };
      bucket[key].n += 1;
      if (ok) bucket[key].ok += 1;
    }
  }
  const micros = Number(process.hrtime.bigint() - started) / 1000 / items.length;
  return { total: items.length, correct, accuracy: +(correct / items.length).toFixed(4), microsPerSentence: Math.round(micros), byLanguage, byIntent, misses };
}

function report(title, r) {
  console.log(`${title}: ${r.correct}/${r.total} correct (${pct(r.correct, r.total)}), ${r.microsPerSentence} µs per sentence`);
  for (const [k, v] of Object.entries(r.byLanguage)) console.log(`  ${k.padEnd(9)} ${String(v.ok).padStart(3)}/${String(v.n).padEnd(3)} ${pct(v.ok, v.n)}`);
  if (r.misses.length) {
    console.log('  Misses (with the AI reachable, these are understood by the AI instead):');
    for (const m of r.misses) console.log(`    [${m.lang}] "${m.text}"  expected ${m.expected}, got ${m.got}`);
  }
  console.log('');
}

const dev = evaluate(load('utterances.json'));
const holdout = evaluate(load('holdout.json'));
report('Development set', dev);
report('Held-out set', holdout);

if (!existsSync(path.join(root, 'docs'))) mkdirSync(path.join(root, 'docs'));
writeFileSync(path.join(root, 'docs/eval-results.json'), JSON.stringify({ engine: 'public/js/brain.js classify()', development: dev, holdout }, null, 2) + '\n');

if (process.argv.includes('--strict')) {
  const floor = JSON.parse(readFileSync(path.join(root, 'test/eval/floor.json'), 'utf8'));
  const low = [['development', dev], ['holdout', holdout]].filter(([k, r]) => r.accuracy < floor[k]);
  for (const [k, r] of low) console.error(`${k} accuracy ${pct(r.correct, r.total)} is below the floor of ${pct(floor[k], 1)}`);
  if (low.length) process.exit(1);
}
