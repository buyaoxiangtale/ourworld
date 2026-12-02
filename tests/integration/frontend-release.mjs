import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim();
const composeSelection=fileURLToPath(new URL('../../scripts/deploy/compose-project.sh',import.meta.url));
const project=execFileSync('bash',['-c','source "$1" && printf "%s" "$YOTRIP_COMPOSE_PROJECT"','bash',composeSelection],{encoding:'utf8'});
const projectLabel=`label=com.docker.compose.project=${project}`;
async function get(path){
 const response=await fetch(new URL(path,base),{cache:'no-store',signal:AbortSignal.timeout(5000)});
 assert.equal(response.status,200,path);
 return response;
}
const published=await (await get('/frontend-version.json')).json();
const hot=/^\d+-hot-[0-9a-f]{12}-[0-9a-f]{8}$/.test(published.version);
if(hot){
 assert.equal(docker('inspect','--format','{{.State.Running}}','yotrip-frontend-hot-deploy'),'true');
}else{
 assert.match(published.revision,/^[0-9a-f]{40}$/,'expected a committed release');
}
assert.equal(docker('ps','-q','--filter',projectLabel,'--filter','label=com.docker.compose.service=frontend-watch'),'','legacy frontend watcher is stopped');
const expectedRevisions=new Set();
for(const [service,expected] of [['api',2],['worker',1]]){
 const ids=docker('ps','-q','--filter',projectLabel,'--filter',`label=com.docker.compose.service=${service}`).split(/\s+/).filter(Boolean);
 assert.equal(ids.length,expected,`expected ${expected} running ${service} containers`);
 const images=docker('inspect','--format','{{.Image}}',...ids).split(/\s+/);
 for(const id of new Set(images)){
  const revision=docker('image','inspect','--format','{{index .Config.Labels "org.opencontainers.image.revision"}}',id);
  assert.match(revision,/^[0-9a-f]{40}$/,`${service} image reports a committed revision`);
  expectedRevisions.add(revision);
 }
}
assert.equal(expectedRevisions.size,1,'both API instances and worker use the same revision');
const [backendRevision]=expectedRevisions;
if(process.env.YOTRIP_EXPECTED_REVISION)assert.equal(backendRevision,process.env.YOTRIP_EXPECTED_REVISION);
if(!hot)assert.equal(backendRevision,published.revision,'frontend and backend use the same committed release');
await get('/api/v1/ready');
const html=await (await get('/')).text();
assert(html.includes(`name="yotrip-frontend-version" content="${published.version}"`));
const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match=>match[1]);
assert(assets.some(path=>path.endsWith('.js')));
await Promise.all(assets.map(get));
assert.equal((await (await get('/frontend-version.json')).json()).version,published.version,'release stays stable throughout verification');
console.log(`Frontend ${published.version}, both API instances and worker at ${backendRevision} verified`);
