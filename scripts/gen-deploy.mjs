// Writes the default deployment files from src/deploy/templates.ts (the same templates the
// /download package builder uses). Run after editing the templates: npm run gen:deploy
import fs from 'node:fs';
import { DEFAULTS, caddyFile, composeFile, envFile, installPs1, installSh } from '../src/deploy/templates.ts';

export const DEPLOY_FILES = {
  'docker-compose.yml': composeFile(DEFAULTS),
  Caddyfile: caddyFile(),
  '.env.example': envFile(DEFAULTS),
  'install/install.sh': installSh(DEFAULTS),
  // Windows PowerShell 5.1 reads scripts without a BOM as the ANSI code page, which breaks Korean text
  'install/install.ps1': '\uFEFF' + installPs1(DEFAULTS).replace(/\r?\n/g, '\r\n'),
};

if (process.argv.includes('--write')) {
  fs.mkdirSync('install', { recursive: true });
  for (const [file, text] of Object.entries(DEPLOY_FILES)) {
    fs.writeFileSync(file, text);
    console.log('wrote', file);
  }
}
