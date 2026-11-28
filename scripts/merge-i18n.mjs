// Merges scripts/i18n-additions.json into public/js/lang/*.js.
// Existing keys are replaced, new keys are added before the closing brace.
// Usage: node scripts/merge-i18n.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const additions = JSON.parse(readFileSync(path.join(root, 'scripts', 'i18n-additions.json'), 'utf8'));
const langs = ['hi', 'hinglish', 'en', 'mr', 'bn', 'ta'];

for (const lang of langs) {
  const file = path.join(root, 'public', 'js', 'lang', lang + '.js');
  let src = readFileSync(file, 'utf8');
  const added = [];
  for (const [key, values] of Object.entries(additions)) {
    const value = values[lang];
    if (value == null) continue;
    if (value.includes("'")) throw new Error(lang + '.' + key + ' contains a single quote');
    const entry = key + ": '" + value + "'";
    const existing = new RegExp('\\b' + key + ": '[^']*'");
    if (existing.test(src)) src = src.replace(existing, () => entry);
    else added.push('  ' + entry + ',');
  }
  if (added.length) src = src.replace(/\n};\s*$/, '\n' + added.join('\n') + '\n};\n');
  writeFileSync(file, src);
  console.log(lang + ': ' + Object.keys(additions).length + ' keys merged');
}
