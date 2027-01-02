import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import * as esbuild from 'esbuild';

const dir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(dir, '../../.env') });

const apiUrl = (process.env.EXTENSION_API_URL || 'http://localhost:3000').replace(/\/$/, '');
const cdnUrl = (process.env.R2_PUBLIC_URL || '').replace(/\/$/, '');

if (!cdnUrl) {
  throw new Error('Missing R2_PUBLIC_URL in root .env');
}

const baseManifest = {
  manifest_version: 3,
  name: 'GifNhiHai — Reaction Search',
  version: '1.2.0',
  description: 'Search GIFs & reaction images by tag, @creator, or #id and insert directly into chats.',
  permissions: ['clipboardWrite'],
  host_permissions: [`${apiUrl}/*`, `${cdnUrl}/*`],
  content_scripts: [
    {
      matches: [
        'https://web.whatsapp.com/*',
        'https://www.instagram.com/*',
        'https://web.telegram.org/*',
        'https://discord.com/*',
        'https://web.arattai.in/*',
      ],
      js: ['content.js'],
      run_at: 'document_idle',
    },
  ],
  action: {
    default_popup: 'popup.html',
    default_title: 'GifNhiHai',
  },
  commands: {
    _execute_action: {
      suggested_key: { default: 'Alt+Shift+G' },
      description: 'Open GifNhiHai quick search',
    },
  },
};

const targets = {
  chrome: {
    ...baseManifest,
    background: { service_worker: 'background.js' },
  },
  firefox: {
    ...baseManifest,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: { id: 'gifnhihai@anishprime.in' },
    },
  },
};

const srcDir = path.join(dir, 'src');

for (const [browser, manifest] of Object.entries(targets)) {
  const outDir = path.join(dir, 'dist', browser);
  fs.mkdirSync(outDir, { recursive: true });

  // Bundle content.js + all site adapters into a single IIFE
  await esbuild.build({
    entryPoints: [path.join(srcDir, 'content.js')],
    bundle: true,
    format: 'iife',
    outfile: path.join(outDir, 'content.js'),
  });

  // Template static files
  for (const file of ['background.js', 'popup.html', 'popup.js']) {
    const raw = fs.readFileSync(path.join(srcDir, file), 'utf8');
    const rendered = raw
      .replaceAll('__API_URL__', apiUrl)
      .replaceAll('__CDN_URL__', cdnUrl);
    fs.writeFileSync(path.join(outDir, file), rendered);
  }

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

console.log(`Built extension -> dist/chrome & dist/firefox (API: ${apiUrl}, CDN: ${cdnUrl})`);