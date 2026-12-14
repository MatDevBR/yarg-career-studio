/**
 * Assina a release gerada em apps/desktop/release (usado pelo workflow de release; roda local
 * também, para testar atualizações com uma chave de teste).
 *
 *   YCS_UPDATE_SIGNING_KEY=<privada base64>  npx tsx scripts/release/sign.ts [pasta]
 *
 * - Confere que o sha512 do instalador bate com o latest.yml e que a versão bate com package.json.
 * - Acrescenta ao latest.yml: ycsSignature (Ed25519 sobre app/arquivo/versão/sha512) e
 *   releaseNotes (texto da seção do CHANGELOG.md).
 * - Gera SHA256SUMS.txt (para quem baixa manualmente conferir os arquivos).
 * A chave privada nunca é impressa nem gravada.
 */
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha512File, signUpdate, verifyUpdateSignature, publicKeyFrom } from '../../packages/services/src/update/signature.ts';
import { ROOT, changelogSection, latestYmlExe, latestYmlVersion, readVersions, withSignatureAndNotes } from './lib.ts';

const dir = process.argv[2] ?? join(ROOT, 'apps', 'desktop', 'release');
const key = process.env['YCS_UPDATE_SIGNING_KEY'];
if (!key) {
  console.error('Defina YCS_UPDATE_SIGNING_KEY (chave privada Ed25519 em base64).');
  process.exit(1);
}

const ymlPath = join(dir, 'latest.yml');
const yml = readFileSync(ymlPath, 'utf8');
const exe = latestYmlExe(yml);
const version = latestYmlVersion(yml);
if (!exe || !version) throw new Error('latest.yml sem instalador .exe ou versão.');
// Teste local (YCS_ALLOW_TEST_KEY=1): aceita chave de teste e versão diferente do package.json.
const testMode = process.env['YCS_ALLOW_TEST_KEY'] === '1';
const pkgVersion = readVersions()['package.json'];
if (!testMode && version !== pkgVersion) throw new Error(`latest.yml (${version}) diferente de package.json (${pkgVersion}).`);

const sha512 = await sha512File(join(dir, exe.url));
if (sha512 !== exe.sha512) throw new Error(`sha512 de ${exe.url} não bate com o latest.yml.`);

const signature = signUpdate(key, { file: exe.url, version, sha512 });
// Confere com a pública derivada da privada (pega chave errada/corrompida antes de publicar).
const pub = createPublicKey(createPrivateKey({ key: Buffer.from(key.trim(), 'base64'), format: 'der', type: 'pkcs8' }))
  .export({ format: 'der', type: 'spki' })
  .toString('base64');
if (!publicKeyFrom(pub) || !verifyUpdateSignature(pub, { file: exe.url, version, sha512 }, signature)) throw new Error('Assinatura não confere.');
const embedded = /UPDATE_PUBLIC_KEY = '([^']*)'/.exec(readFileSync(join(ROOT, 'apps/desktop/src/main/update/publicKey.ts'), 'utf8'))?.[1];
if (!testMode && embedded !== pub) {
  throw new Error('A chave de assinatura não corresponde à chave pública embutida no app (publicKey.ts). Os apps instalados recusariam esta atualização.');
}

const notes =
  changelogSection(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), version) ??
  (testMode ? '### Teste local\n- Atualização gerada só para testar o fluxo de atualização.\n- **Nada** é publicado.' : null);
if (!notes && !testMode) throw new Error(`CHANGELOG.md sem a seção da versão ${version}.`);
writeFileSync(ymlPath, withSignatureAndNotes(yml, signature, notes));

const sha256 = (f: string) =>
  new Promise<string>((res, rej) => {
    const h = createHash('sha256');
    createReadStream(join(dir, f)).on('data', (c) => h.update(c)).on('error', rej).on('end', () => res(h.digest('hex')));
  });
const files = readdirSync(dir).filter((f) => /\.(exe|blockmap|yml)$/i.test(f) && !f.includes('__uninstaller')).sort();
const sums = await Promise.all(files.map(async (f) => `${await sha256(f)}  ${f}`));
writeFileSync(join(dir, 'SHA256SUMS.txt'), sums.join('\n') + '\n');

console.log(`Assinado: ${exe.url} (${version}). Notas: ${notes ? 'sim' : 'NÃO (sem seção no CHANGELOG)'}. SHA256SUMS.txt: ${files.length} arquivos.`);
