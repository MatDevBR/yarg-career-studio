/**
 * Define a versão do app em todos os package.json (a raiz é a fonte; o desktop é o que o
 * electron-builder e app.getVersion() usam).
 *
 *   npm run release:version -- 0.3.0-alpha.2
 *
 * Não cria tag nem commit. Avisa se o CHANGELOG.md ainda não tem a seção da versão.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareSemver, isValidSemver } from '../../packages/services/src/update/semver.ts';
import { ROOT, changelogSection, readVersions } from './lib.ts';

const next = (process.argv[2] ?? '').replace(/^v/, '');
if (!isValidSemver(next)) {
  console.error('Uso: npm run release:version -- <MAJOR.MINOR.PATCH[-alpha.N]>');
  process.exit(1);
}
const current = readVersions()['package.json']!;
if (compareSemver(next, current) <= 0) {
  console.error(`A versão nova (${next}) precisa ser maior que a atual (${current}).`);
  process.exit(1);
}
execSync(`npm version ${next} --workspaces --include-workspace-root --no-git-tag-version`, { cwd: ROOT, stdio: 'inherit' });
const versions = readVersions();
const wrong = Object.entries(versions).filter(([, v]) => v !== next);
if (wrong.length) throw new Error(`Versões fora de sincronia: ${wrong.map(([f, v]) => `${f}=${v}`).join(', ')}`);
console.log(`Versão definida: ${next} (${Object.keys(versions).length} package.json).`);
if (!changelogSection(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), next)) {
  console.log(`Lembrete: escreva a seção "## [${next}] - AAAA-MM-DD" no CHANGELOG.md (vira as notas da release).`);
}
