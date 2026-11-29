import {createHash, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFile, lstat, mkdir, readFile, readdir, rm} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pruneReleases, publishRelease} from './frontend-release.mjs';

const source = '/source';
const work = '/app';
const releases = '/srv/frontend';
const inputs = [
  'apps/web/src', 'apps/web/public', 'apps/web/index.html', 'apps/web/package.json',
  'apps/web/tsconfig.json', 'apps/web/vite.config.ts',
  'packages/contracts/src', 'packages/contracts/assets', 'packages/contracts/package.json', 'packages/contracts/tsconfig.json',
  'packages/globe/src', 'packages/globe/public', 'packages/globe/index.html', 'packages/globe/mini.html',
  'packages/globe/package.json', 'packages/globe/tsconfig.json', 'packages/globe/vite.config.ts',
  'scripts/generate/sync-design.mjs', 'scripts/generate/sync-globe.mjs',
];
const ignored = new Set(['apps/web/public/globe', 'apps/web/public/openapi.json']);
const log = message => console.log(`[frontend-hot-deploy] ${message}`);

async function scan(root, cache) {
  const hash = createHash('sha256');
  const files = [];
  async function visit(relative) {
    if (ignored.has(relative)) return;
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
  for (const input of inputs) await visit(input);
  return {fingerprint: hash.digest('hex'), files};
}

const run = (command, ...args) => execFileSync(command, args, {cwd: work, stdio: 'inherit'});
const workspaceManifests=inputs.filter(path=>path.endsWith('/package.json'));
const dependencyFingerprint=async()=>{
  const manifests=await Promise.all(workspaceManifests.map(path=>readFile(join(work,path))));
  return createHash('sha256').update(Buffer.concat(manifests)).digest('hex');
};
const cache = new Map();
let attempted;
let observed;
let stableSince=Date.now();
let installFingerprint=await dependencyFingerprint();
let stopping=false;
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{stopping=true;});

while(!stopping){
  try{
    const snapshot=await scan(source,cache);
    if(snapshot.fingerprint!==observed){
      observed=snapshot.fingerprint;
      stableSince=Date.now();
    }
    if(observed!==attempted&&Date.now()-stableSince>=1000){
      attempted=observed;
      log(`Building ${attempted.slice(0,12)}`);
      for(const input of inputs)await rm(join(work,input),{recursive:true,force:true});
      for(const file of snapshot.files){
        const target=join(work,file);
        await mkdir(dirname(target),{recursive:true});
        await copyFile(join(source,file),target);
      }
      if((await scan(work,new Map())).fingerprint!==attempted){
        attempted=undefined;
        throw new Error('Source changed while copying; waiting for a stable snapshot');
      }
      const dependencies=await dependencyFingerprint();
      if(installFingerprint!==dependencies){
        run('npm','ci','--prefer-offline','--no-audit','--no-fund');
        installFingerprint=dependencies;
      }
      run('node','scripts/generate/sync-design.mjs','--web-only');
      run('npm','run','build','-w','@ourworld/contracts');
      run('npm','run','build','-w','@ourworld/globe');
      run('node','scripts/generate/sync-globe.mjs','--web-only');
      // Keep the OpenAPI document from the running backend release.
      await copyFile(join(releases,'current/openapi.json'),join(work,'apps/web/public/openapi.json'));
      run('npm','run','build','-w','@ourworld/web');
      if(!stopping&&(await scan(source,cache)).fingerprint===attempted){
        const version=`${Date.now()}-hot-${attempted.slice(0,12)}-${randomUUID().slice(0,8)}`;
        await publishRelease(join(work,'apps/web/dist'),releases,version);
        log(`Published ${version}`);
        await pruneReleases(releases,version).catch(error=>log(`Release cleanup: ${error.message}`));
      }
    }
  }catch(error){log(`Build or scan failed; last release retained: ${error.message}`);}
  if(!stopping)await delay(1000);
}
