// Compila o servidor (API + UI embutida) como sidecar do Tauri: src-tauri/binaries/colab-control-server-<target-triple>[.exe]
import { $ } from 'bun';
const root = import.meta.dir + '/../..';
const triple = (await $`rustc -vV`.text()).match(/host: (\S+)/)![1];
const ext = process.platform === 'win32' ? '.exe' : '';
const out = `desktop/src-tauri/binaries/colab-control-server-${triple}${ext}`;
await $`bun scripts/embed-web.ts`.cwd(root);
await $`bun build --compile --minify skill/server/server.ts --outfile ${out}`.cwd(root);
console.log('sidecar:', out);
