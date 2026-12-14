/**
 * Conferência antes de publicar (workflow de release):
 *   npx tsx scripts/release/check-release.ts <tag> [arquivo-de-notas]
 * - a tag é v<versão> e a versão é a mesma em todos os package.json;
 * - o CHANGELOG.md tem a seção da versão (grava as notas no arquivo indicado);
 * - imprime "prerelease=true|false" e "version=..." para o GITHUB_OUTPUT.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValidSemver, parseSemver } from '../../packages/services/src/update/semver.ts';
import { ROOT, changelogSection, readVersions } from './lib.ts';

const tag = process.argv[2] ?? '';
const notesFile = process.argv[3];
const version = tag.replace(/^refs\/tags\//, '').replace(/^v/, '');
const fail = (m: string) => {
  console.error(`::error::${m}`);
  process.exit(1);
};
if (!/^v/.test(tag.replace(/^refs\/tags\//, '')) || !isValidSemver(version)) fail(`Tag inválida: "${tag}" (esperado v<MAJOR.MINOR.PATCH[-alpha.N]>).`);
const versions = readVersions();
const wrong = Object.entries(versions).filter(([, v]) => v !== version);
if (wrong.length) fail(`A tag ${tag} não bate com: ${wrong.map(([f, v]) => `${f}=${v}`).join(', ')}. Rode npm run release:version.`);
const notes = changelogSection(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), version);
if (!notes) fail(`CHANGELOG.md não tem a seção "## [${version}]".`);
if (notesFile) writeFileSync(notesFile, notes + '\n');
const prerelease = parseSemver(version)!.prerelease.length > 0;
const out = `version=${version}\nprerelease=${prerelease}\n`;
if (process.env['GITHUB_OUTPUT']) appendFileSync(process.env['GITHUB_OUTPUT'], out);
console.log(out.trim());
