import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..', 'data', 'fixtures');
/** Latest dated fixture for provider/name (fixtures are named <UTC date>_<name>). */
export function fixture(provider: string, name: string): unknown {
  const files = readdirSync(join(root, provider)).filter((f) => f.endsWith(`_${name}`)).sort();
  if (!files.length) throw new Error(`no fixture ${provider}/${name}`);
  return JSON.parse(readFileSync(join(root, provider, files[files.length - 1]), 'utf8'));
}
