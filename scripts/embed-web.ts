// Gera skill/server/web-embed.ts com a interface (skill/web/**) embutida em base64, para o binário compilado.
// Uso: bun scripts/embed-web.ts   (rode depois do build da interface e antes do bun build --compile)
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
const root = join(import.meta.dir, '..'), web = join(root, 'skill', 'web');
const files: Record<string, [string, string]> = {};
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else {
  const rel = relative(web, p).replace(/\\/g, '/');
  files[rel] = [Bun.file(p).type, readFileSync(p).toString('base64')]; } } };
walk(web);
writeFileSync(join(root, 'skill', 'server', 'web-embed.ts'),
  `// GERADO por scripts/embed-web.ts — não edite.\nexport default ${JSON.stringify(files)} as Record<string, [string, string]>;\n`);
console.log(`web-embed.ts: ${Object.keys(files).length} arquivos`);
