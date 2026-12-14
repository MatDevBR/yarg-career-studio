/**
 * Gera o par de chaves Ed25519 das atualizações.
 *
 *   npm run release:keygen            → chave de PRODUÇÃO: grava a privada fora do repositório
 *                                       (%USERPROFILE%\.yarg-career-studio\update-signing-key.txt) e
 *                                       a pública em apps/desktop/src/main/update/publicKey.ts.
 *   npm run release:keygen -- --test  → chave de TESTE: grava as duas em tmp/update-test-key/ (gitignored),
 *                                       sem tocar no publicKey.ts.
 *
 * A privada nunca é impressa. Não sobrescreve uma chave existente sem --force (trocar a chave de
 * produção faz os apps já instalados recusarem as próximas atualizações).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { generateUpdateKeyPair } from '../../packages/services/src/update/signature.ts';
import { ROOT } from './lib.ts';

const test = process.argv.includes('--test');
const force = process.argv.includes('--force');
const keys = generateUpdateKeyPair();

if (test) {
  const dir = join(ROOT, 'tmp', 'update-test-key');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'private.txt'), keys.privateKey + '\n');
  writeFileSync(join(dir, 'public.txt'), keys.publicKey + '\n');
  console.log(`Chave de TESTE gravada em ${dir} (private.txt / public.txt).`);
  process.exit(0);
}

const dir = join(homedir(), '.yarg-career-studio');
const privFile = join(dir, 'update-signing-key.txt');
const pubFile = join(ROOT, 'apps', 'desktop', 'src', 'main', 'update', 'publicKey.ts');
const current = /UPDATE_PUBLIC_KEY = '([^']*)'/.exec(readFileSync(pubFile, 'utf8'))?.[1] ?? '';
if ((existsSync(privFile) || current) && !force) {
  console.error('Já existe uma chave de produção (arquivo privado ou publicKey.ts preenchido). Use --force só se souber o que faz:');
  console.error('apps já instalados só aceitam atualizações assinadas com a chave com que foram compilados.');
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
writeFileSync(privFile, keys.privateKey + '\n', { mode: 0o600 });
writeFileSync(pubFile, readFileSync(pubFile, 'utf8').replace(/UPDATE_PUBLIC_KEY = '[^']*'/, `UPDATE_PUBLIC_KEY = '${keys.publicKey}'`));
console.log(`Chave pública gravada em ${pubFile}:`);
console.log(`  ${keys.publicKey}`);
console.log(`Chave PRIVADA gravada em ${privFile} (não impressa).`);
console.log('Próximos passos: copie o conteúdo desse arquivo para o secret YCS_UPDATE_SIGNING_KEY do repositório no GitHub');
console.log('e guarde uma cópia num gerenciador de senhas. Nunca a coloque no repositório.');
