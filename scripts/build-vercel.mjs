import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const savedAssetsDir = mkdtempSync(path.join(os.tmpdir(), 'freedive-vercel-public-'));
const savedAssets = path.join(savedAssetsDir, 'public');

function restoreMissingFiles(sourceDir, destinationDir) {
  mkdirSync(destinationDir, {recursive: true});
  for (const entry of readdirSync(sourceDir, {withFileTypes: true})) {
    const source = path.join(sourceDir, entry.name);
    const destination = path.join(destinationDir, entry.name);
    if (entry.isDirectory()) {
      restoreMissingFiles(source, destination);
    } else if (!existsSync(destination)) {
      cpSync(source, destination);
    }
  }
}

try {
  if (existsSync(publicDir)) {
    cpSync(publicDir, savedAssets, {recursive: true});
  }

  process.env.VERCEL_DEMO_BUILD = 'true';
  await build({configFile: path.join(root, 'vite.config.ts')});

  // Restore files such as the brand marks and fonts that are referenced by URL
  // rather than imported into the Vite module graph.
  if (existsSync(savedAssets)) {
    restoreMissingFiles(savedAssets, publicDir);
  }
} finally {
  rmSync(savedAssetsDir, {recursive: true, force: true});
}
