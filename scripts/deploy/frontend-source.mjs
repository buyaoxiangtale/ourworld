import {createHash} from 'node:crypto';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const frontendInputs = [
  'apps/web/src', 'apps/web/public', 'apps/web/index.html', 'apps/web/package.json',
  'apps/web/tsconfig.json', 'apps/web/vite.config.ts',
  'packages/contracts/src', 'packages/contracts/assets', 'packages/contracts/package.json', 'packages/contracts/tsconfig.json',
  'packages/globe/src', 'packages/globe/public', 'packages/globe/index.html', 'packages/globe/mini.html',
  'packages/globe/package.json', 'packages/globe/tsconfig.json', 'packages/globe/vite.config.ts',
  'scripts/generate/sync-design.mjs', 'scripts/generate/sync-globe.mjs',
];
const generatedInputs = new Set(['apps/web/public/globe', 'apps/web/public/openapi.json']);

export async function scanFrontendInputs(root, cache = new Map()) {
  const hash = createHash('sha256');
  const files = [];
  async function visit(relative) {
    if (generatedInputs.has(relative)) return;
    const path = join(root, relative);
    const info = await lstat(path);
    if (info.isDirectory()) {
      for (const child of (await readdir(path)).sort()) await visit(join(relative, child));
    } else if (info.isFile()) {
      const signature = `${info.size}:${info.mtimeMs}:${info.ctimeMs}:${info.ino}`;
      let entry = cache.get(relative);
      if (entry?.signature !== signature) {
        entry = {signature, digest:createHash('sha256').update(await readFile(path)).digest('hex')};
        cache.set(relative, entry);
      }
      hash.update(relative).update('\0').update(entry.digest);
      files.push(relative);
    } else {
      throw new Error(`Unsupported frontend input: ${relative}`);
    }
  }
  for (const input of frontendInputs) await visit(input);
  return {fingerprint: hash.digest('hex'), files};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log((await scanFrontendInputs(process.cwd())).fingerprint);
}
