// Copies CesiumJS runtime directories (Workers, Assets, Widgets, ThirdParty) into public/cesium.
// Paths follow the installed cesium package layout: node_modules/cesium/Build/Cesium/*.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('cesium/package.json'));
const { version } = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));
const src = join(pkgDir, 'Build', 'Cesium');
const out = join(process.cwd(), 'public', 'cesium');
const stamp = join(out, '.version');
try {
  if ((await readFile(stamp, 'utf8')).trim() === version) process.exit(0);
} catch {}
await mkdir(out, { recursive: true });
for (const d of ['Workers', 'Assets', 'Widgets', 'ThirdParty']) {
  await cp(join(src, d), join(out, d), { recursive: true });
}
await writeFile(stamp, version);
console.log(`cesium ${version} assets → public/cesium`);
