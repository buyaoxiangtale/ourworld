import {createHash, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, readFile, rm} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pruneReleases, publishRelease} from './frontend-release.mjs';
import {frontendInputs, scanFrontendInputs} from './frontend-source.mjs';

const source = '/source';
const work = '/app';
const releases = '/srv/frontend';
const log = message => console.log(`[frontend-hot-deploy] ${message}`);

const run = (command, ...args) => execFileSync(command, args, {cwd: work, stdio: 'inherit'});
const workspaceManifests=frontendInputs.filter(path=>path.endsWith('/package.json'));
const dependencyFingerprint=async()=>{
  const manifests=await Promise.all(workspaceManifests.map(path=>readFile(join(work,path))));
  return createHash('sha256').update(Buffer.concat(manifests)).digest('hex');
};
const cache = new Map();
// An official release may already contain exactly the source the watcher sees.
const current=await readFile(join(releases,'current/frontend-version.json'),'utf8')
  .then(value=>JSON.parse(value)).catch(()=>null);
let attempted=current?.sourceFingerprint;
let observed;
let stableSince=Date.now();
let installFingerprint=await dependencyFingerprint();
let stopping=false;
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{stopping=true;});

while(!stopping){
  try{
    const snapshot=await scanFrontendInputs(source,cache);
    if(snapshot.fingerprint!==observed){
      observed=snapshot.fingerprint;
      stableSince=Date.now();
    }
    if(observed!==attempted&&Date.now()-stableSince>=1000){
      attempted=observed;
      log(`Building ${attempted.slice(0,12)}`);
      for(const input of frontendInputs)await rm(join(work,input),{recursive:true,force:true});
      for(const file of snapshot.files){
        const target=join(work,file);
        await mkdir(dirname(target),{recursive:true});
        await copyFile(join(source,file),target);
      }
      if((await scanFrontendInputs(work)).fingerprint!==attempted){
        attempted=undefined;
        throw new Error('Source changed while copying; waiting for a stable snapshot');
      }
      const dependencies=await dependencyFingerprint();
      if(installFingerprint!==dependencies){
        run('npm','ci','--prefer-offline','--no-audit','--no-fund');
        installFingerprint=dependencies;
      }
      run('node','scripts/generate/sync-design.mjs','--web-only');
      run('npm','run','build','-w','@yotrip/contracts');
      run('npm','run','build','-w','@yotrip/globe');
      run('node','scripts/generate/sync-globe.mjs','--web-only');
      // Keep the OpenAPI document from the running backend release.
      await copyFile(join(releases,'current/openapi.json'),join(work,'apps/web/public/openapi.json'));
      run('npm','run','build','-w','@yotrip/web');
      if(!stopping&&(await scanFrontendInputs(source,cache)).fingerprint===attempted){
        const version=`${Date.now()}-hot-${attempted.slice(0,12)}-${randomUUID().slice(0,8)}`;
        await publishRelease(join(work,'apps/web/dist'),releases,version,undefined,attempted);
        log(`Published ${version}`);
        await pruneReleases(releases,version).catch(error=>log(`Release cleanup: ${error.message}`));
      }
    }
  }catch(error){log(`Build or scan failed; last release retained: ${error.message}`);}
  if(!stopping)await delay(1000);
}
