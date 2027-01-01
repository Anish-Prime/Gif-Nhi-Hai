import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const dir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(dir, '../../.env') });

const apiUrl = (process.env.EXTENSION_API_URL || 'http://localhost:3000').replace(/\/$/, '');
const cdnUrl = (process.env.R2_PUBLIC_URL || '').replace(/\/$/, '');

if (!cdnUrl) {
  throw new Error('Missing R2_PUBLIC_URL in root .env');
}

const outDir = path.join(dir, 'dist');
fs.mkdirSync(outDir, { recursive: true });

for (const file of ['manifest.json', 'popup.html', 'popup.js', 'background.js', 'content.js']) {
  const raw = fs.readFileSync(path.join(dir, file), 'utf8');
  const rendered = raw
    .replaceAll('__API_URL__', apiUrl)
    .replaceAll('__CDN_URL__', cdnUrl);
  fs.writeFileSync(path.join(outDir, file), rendered);
}

console.log(`Built extension -> packages/extension/dist (API: ${apiUrl}, CDN: ${cdnUrl})`);