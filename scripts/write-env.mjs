import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = resolve(rootDir, '.env');

function parseEnvFile(filePath) {
  const vars = {};
  if (!existsSync(filePath)) return vars;
  const content = readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

const fileVars = parseEnvFile(envPath);
const readVar = (key) => process.env[key] ?? fileVars[key] ?? '';

const firebaseConfig = {
  apiKey: readVar('FIREBASE_API_KEY'),
  authDomain: readVar('FIREBASE_AUTH_DOMAIN'),
  projectId: readVar('FIREBASE_PROJECT_ID'),
  storageBucket: readVar('FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: readVar('FIREBASE_MESSAGING_SENDER_ID'),
  appId: readVar('FIREBASE_APP_ID'),
};

const envDir = resolve(rootDir, 'src/environments');
mkdirSync(envDir, { recursive: true });

const makeFile = (production) => `// Auto-generated from .env by scripts/write-env.mjs (gitignored)
import type { AppEnvironment } from './environment.model';

export const environment: AppEnvironment = {
  production: ${production},
  firebase: ${JSON.stringify(firebaseConfig, null, 2).replace(/\n/g, '\n  ')},
};
`;

writeFileSync(resolve(envDir, 'environment.ts'), makeFile(false), 'utf8');
writeFileSync(resolve(envDir, 'environment.prod.ts'), makeFile(true), 'utf8');
