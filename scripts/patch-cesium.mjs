// postinstall: make Cesium's bundled knockout CSP-safe (Phase 8, D-044).
// knockout 3.5.1 finds the global object with `this || (0,eval)("this")`. In an ES module `this` is
// undefined, so it calls eval — which a strict Content-Security-Policy (no 'unsafe-eval') blocks, and the
// whole Cesium module then fails to load. `globalThis` is the same object without eval. Idempotent.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const FROM = '(0,eval)("this")';
const TO = 'globalThis/* terra:csp-safe (was (0,eval)("this")) */';
let file;
try {
  file = createRequire(import.meta.url).resolve('@cesium/widgets/Source/ThirdParty/knockout-3.5.1.js', { paths: [process.cwd(), new URL('../apps/web/', import.meta.url).pathname] });
} catch {
  console.warn('[patch-cesium] @cesium/widgets not installed; nothing to patch');
  process.exit(0);
}
if (!existsSync(file)) process.exit(0);
const src = readFileSync(file, 'utf8');
if (src.includes('terra:csp-safe')) {
  console.log('[patch-cesium] already patched');
} else if (src.split(FROM).length === 2) {
  writeFileSync(file, src.replace(FROM, TO));
  console.log('[patch-cesium] knockout global lookup no longer uses eval');
} else {
  // Cesium changed this file. The CSP e2e test (tests/e2e/security.spec.ts) fails loudly if eval is still reached.
  console.warn(`[patch-cesium] expected exactly one ${FROM} in ${file}; not patched — check the CSP test`);
}
