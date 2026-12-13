// Phase 8: fail if anything that looks like a credential reaches the client bundle or the git tree.
// Usage: node scripts/validate/secrets-scan.mjs   (after `npm run build:worker`)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = new URL('../..', import.meta.url).pathname;
const PATTERNS = [
  ['AWS access key', /AKIA[0-9A-Z]{16}/],
  ['private key block', /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['OpenAI/Anthropic-style key', /\bsk-(ant-)?[A-Za-z0-9_-]{24,}/],
  ['Cloudflare API token assignment', /CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?[A-Za-z0-9_-]{30,}/],
  ['FIRMS MAP_KEY value', /(FIRMS_MAP_KEY|MAP_KEY)\s*[=:]\s*["']?[a-f0-9]{32}\b/i],
  ['connection string with password', /\bPassword=(?!terra;|null\b)[^;'"\s]{6,}/],
  ['Cesium ion token', /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{40,}/],
];
// Cesium ships a public default ion token in every build. TERRA never calls ion (and CSP connect-src would
// block it), so exactly that value is allowed; any other ion-style token is still a finding.
const ionSrc = readFileSync(join(ROOT, 'node_modules/@cesium/engine/Source/Core/Ion.js'), 'utf8');
const CESIUM_DEFAULT_TOKEN = ionSrc.match(/eyJ[A-Za-z0-9_.-]{60,}/)?.[0];
const findings = [];
const scan = (file, text) => {
  for (const [name, re] of PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of text.matchAll(g)) {
      if (name === 'Cesium ion token' && CESIUM_DEFAULT_TOKEN && CESIUM_DEFAULT_TOKEN.startsWith(m[0].slice(0, 60))) continue;
      findings.push(`${name}: ${relative(ROOT, file)} → ${m[0].slice(0, 12)}…`);
      break;
    }
  }
};
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

// 1. Client bundle (everything a browser can download).
const assets = join(ROOT, 'apps/web/.open-next/assets');
const bundle = walk(assets).filter((f) => /\.(js|html|json|map|txt)$/.test(f) && !f.includes('/cesium/'));
for (const f of bundle) scan(f, readFileSync(f, 'utf8'));
// Only these NEXT_PUBLIC_ names may exist (none carry secrets).
const ALLOWED_PUBLIC = new Set([]);
for (const f of bundle) for (const m of readFileSync(f, 'utf8').matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)) if (!ALLOWED_PUBLIC.has(m[0])) findings.push(`unexpected public env ${m[0]} in ${relative(ROOT, f)}`);

// 2. Tracked files (fixtures included).
const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter((f) => !/\.(png|jpe?g|webp|gif|ico|woff2?|ttf|grib2|bin)$/i.test(f) && !f.startsWith('apps/web/public/cesium/'));
for (const f of tracked) {
  const p = join(ROOT, f);
  if (statSync(p).size < 20 * 1024 * 1024) scan(p, readFileSync(p, 'utf8'));
}

console.log(`scanned ${bundle.length} bundle files and ${tracked.length} tracked files`);
if (findings.length) {
  console.error(findings.join('\n'));
  process.exit(1);
}
console.log('no credentials found');
