import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const docker = process.platform === 'win32' ? 'docker.exe' : 'docker';
const dockerEnv = {...process.env, COMPOSE_BAKE:'false'};
function useExistingProject() {
  if (!dockerEnv.YOTRIP_COMPOSE_PROJECT) {
    for (const name of ['yotrip','ourworld']) {
      try {
        execFileSync(docker, ['volume','inspect',`${name}_postgres-data`], {cwd:root,stdio:'ignore',windowsHide:true});
        dockerEnv.YOTRIP_COMPOSE_PROJECT=name;
        break;
      } catch (error) {
        if (error.code==='ENOENT') throw error;
      }
    }
  }
  if (dockerEnv.YOTRIP_COMPOSE_PROJECT==='ourworld') dockerEnv.YOTRIP_STATE_NAMESPACE||='ourworld';
}
const run = (command, args) => execFileSync(command, args, {
  cwd: root, stdio: 'inherit', windowsHide: true,
  env: dockerEnv,
});

try {
  run(process.execPath, ['scripts/dev/setup.mjs']);
  run(docker, ['info', '--format', '{{.OSType}}']);
  useExistingProject();
  console.log('Downloading local database, cache, file and mail services…');
  run(docker, ['compose', 'pull', 'postgres', 'redis', 'storage', 'mailpit']);
  // Separate builds also work with Windows workspace paths containing Chinese.
  console.log('Building the API…');
  run(docker, ['build', '--target', 'api', '--tag', 'yotrip-api:local', '.']);
  console.log('Building the web app…');
  run(docker, ['build', '--target', 'web', '--tag', 'yotrip-web:local', '.']);
  run(docker, ['build', '--target', 'frontend-release', '--tag', 'yotrip-frontend-release:local', '.']);
  run(docker, ['compose', 'up', '-d', '--no-build', '--pull', 'never', '--scale', 'api=2']);
  // Resolve the current API container addresses after an image update.
  run(docker, ['compose', 'restart', 'gateway']);

  const binding = execFileSync(docker, ['compose', 'port', 'gateway', '80'], {
    cwd: root, env: dockerEnv, encoding: 'utf8', windowsHide: true,
  }).trim();
  const port = binding.match(/:(\d+)$/)?.[1];
  if (!port) throw new Error('The gateway has no published HTTP port.');
  const local = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 45; i++) {
    try {
      const response = await fetch(local + '/api/v1/ready', { signal: AbortSignal.timeout(3000) });
      if (response.ok) { ready = true; break; }
    } catch { /* services may still be starting */ }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  if (!ready) throw new Error('Gateway not ready. Inspect: docker compose logs --tail=80 api worker gateway');
  run(docker, ['compose', 'run', '--rm', '--no-deps', '-T', 'frontend-release', '--local']);
  console.log(`YoTrip ready: ${local}\nAdmin: ${local}/admin\nMail: http://127.0.0.1:8025`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
