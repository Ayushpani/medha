// Loads .env for `npm start` (docker compose passes the same values itself). Imported first in server.js,
// so every other module sees the keys. Values already set in the environment win. No dependency needed.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), '.env');
if (process.env.NO_DOTENV === '1') { /* tests that must run without keys */ } else try {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {
  // No .env: fine, every key is optional.
}
