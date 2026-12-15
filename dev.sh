#!/usr/bin/env bash
set -e
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

for app in faca-library-backend faca-library-frontend; do
  if [[ ! -d "$app/node_modules" ]]; then
    npm --prefix "$app" ci
  fi
done

# Node handles the npm process trees on both Git Bash and Unix.
exec node --input-type=commonjs <<'NODE'
const { spawn, spawnSync } = require('node:child_process');
const windows = process.platform === 'win32';
const children = new Set();
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (!child.pid) continue;
    if (windows) {
      const result = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, encoding: 'utf8' });
      if (result.status !== 0) console.error(result.error || result.stderr);
    } else {
      try { process.kill(-child.pid, 'SIGTERM'); }
      catch (err) { if (err.code !== 'ESRCH') throw err; }
    }
  }
}

process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
console.log('Khởi động BE và FE. Nhấn Ctrl+C để dừng cả hai.');
for (const app of ['backend', 'frontend']) {
  const child = spawn('npm run dev', {
    cwd: 'faca-library-' + app,
    shell: true,
    detached: !windows,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.add(child);
  child.on('error', err => {
    console.error(app, err.message);
    stop(1);
  });
  child.on('exit', code => {
    children.delete(child);
    if (!stopping) console.log(app + ' đã dừng.');
    stop(code ?? 1);
  });
}
NODE
