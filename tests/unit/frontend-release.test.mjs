import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,readlink,readdir,utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publishRelease,pruneReleases} from '../../scripts/deploy/frontend-release.mjs';
import {frontendInputs,scanFrontendInputs} from '../../scripts/deploy/frontend-source.mjs';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'yotrip-release-test-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const dist=join(root,'dist'),releases=join(root,'releases');
 await mkdir(join(dist,'assets'),{recursive:true});
 return {dist,releases};
}
async function output(dist,name='first'){
 await writeFile(join(dist,`assets/${name}.js`),`console.log('${name}');`);
 await writeFile(join(dist,'index.html'),`<!doctype html><html><head><script type="module" src="/assets/${name}.js"></script></head><body>${name}</body></html>`);
}
test('a release becomes visible with its version and all entry assets together',async t=>{
 const {dist,releases}=await fixture(t);await output(dist);
 const fingerprint='b'.repeat(64);
 await publishRelease(dist,releases,'100-first','a'.repeat(40),fingerprint);
 assert.equal(await readlink(join(releases,'current')),'releases/100-first');
 const html=await readFile(join(releases,'current/index.html'),'utf8');assert.match(html,/<meta name="yotrip-frontend-version" content="100-first">/);
 const metadata=JSON.parse(await readFile(join(releases,'current/frontend-version.json'),'utf8'));
 assert.equal(metadata.version,'100-first');
 assert.equal(metadata.revision,'a'.repeat(40));
 assert.equal(metadata.sourceFingerprint,fingerprint);
 assert.match(await readFile(join(releases,'shared/assets/first.js'),'utf8'),/first/);
 await output(dist,'second');await publishRelease(dist,releases,'200-second');
 assert.match(await readFile(join(releases,'current/index.html'),'utf8'),/second/);
 assert.match(await readFile(join(releases,'shared/assets/first.js'),'utf8'),/first/,'old tabs can still fetch their hashed modules');
 assert.match(await readFile(join(releases,'shared/assets/second.js'),'utf8'),/second/);
});

test('the watcher fingerprint only changes with build inputs',async t=>{
 const {dist}=await fixture(t);
 for(const path of frontendInputs)await mkdir(join(dist,path),{recursive:true});
 const sample=join(dist,'apps/web/src/example.ts');
 const cache=new Map();
 await writeFile(sample,'export const example = 1;');
 const initial=await scanFrontendInputs(dist,cache);
 await writeFile(join(dist,'apps/web/public/openapi.json'),'{}');
 assert.equal((await scanFrontendInputs(dist,cache)).fingerprint,initial.fingerprint);
 await writeFile(sample,'export const example = 42;');
 assert.notEqual((await scanFrontendInputs(dist,cache)).fingerprint,initial.fingerprint);
});

test('incomplete output cannot replace the working release',async t=>{
 const {dist,releases}=await fixture(t);await output(dist);await publishRelease(dist,releases,'100-good');
 await writeFile(join(dist,'index.html'),'<html><head><script type="module" src="/assets/missing.js"></script></head></html>');
 await assert.rejects(publishRelease(dist,releases,'200-bad'),/Missing build asset/);
 assert.equal(await readlink(join(releases,'current')),'releases/100-good');
});

test('release cleanup retains fresh legacy chunks and every current chunk',async t=>{
 const {dist,releases}=await fixture(t);
 for(let i=1;i<=6;i++){
  await output(dist,`entry-${i}`);
  if(i>1)await rm(join(dist,'assets',`entry-${i-1}.js`));
  await publishRelease(dist,releases,`1000${i}`,'a'.repeat(40));
 }
 const old=new Date(Date.now()-2*86400000);
 await utimes(join(releases,'shared/assets/entry-1.js'),old,old);
 await utimes(join(releases,'shared/assets/entry-6.js'),old,old);
 await pruneReleases(releases,'10006');
 assert.equal((await readdir(join(releases,'releases'))).length,5);
 await assert.rejects(readFile(join(releases,'shared/assets/entry-1.js')),{code:'ENOENT'});
 assert.match(await readFile(join(releases,'shared/assets/entry-2.js'),'utf8'),/entry-2/);
 assert.match(await readFile(join(releases,'shared/assets/entry-6.js'),'utf8'),/entry-6/);
});
