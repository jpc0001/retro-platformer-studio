import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const targetDir = resolve(rootDir, 'desktop/www');

const requiredFiles = [
  'index.html',
  'player.html',
  'styles.css',
  'player.css',
  'manifest.json',
  'icon.svg',
  'firebase-applet-config.json',
  'src/vendor/firebase-sdk.js',
];

for (const rel of requiredFiles) {
  if (!existsSync(resolve(rootDir, rel))) {
    throw new Error(`Missing required asset "${rel}". Run "npm run build" first.`);
  }
}

rmSync(targetDir, { recursive: true, force: true });
mkdirSync(targetDir, { recursive: true });

for (const file of [
  'index.html',
  'player.html',
  'styles.css',
  'player.css',
  'manifest.json',
  'icon.svg',
  'firebase-applet-config.json',
]) {
  cpSync(resolve(rootDir, file), resolve(targetDir, file));
}

cpSync(resolve(rootDir, 'src'), resolve(targetDir, 'src'), { recursive: true });

console.log(`Synced Desktop/Steam assets -> ${targetDir}`);
