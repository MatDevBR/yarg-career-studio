/**
 * Copia os dados do app INSTALADO para a pasta do modo desenvolvimento, para testar o código com
 * as suas campanhas reais sem nunca alterá-las:
 *
 *   npm run dev:seed            → só copia se a pasta dev ainda não tiver dados
 *   npm run dev:seed -- --force → faz backup da pasta dev atual e copia de novo
 *
 * Origem (só leitura):  %APPDATA%\YARG Career Studio\{studio, secrets.bin}
 * Destino:              %APPDATA%\YARG Career Studio (dev)\{studio, secrets.bin}
 * As chaves de API (secrets.bin) seguem criptografadas pelo Windows para o mesmo usuário.
 * Feche o modo dev antes de rodar.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const appData = process.env['APPDATA'];
if (!appData) throw new Error('APPDATA não definido (este script é para Windows).');
const prod = join(appData, 'YARG Career Studio');
const dev = join(appData, 'YARG Career Studio (dev)');
const force = process.argv.includes('--force');

if (!existsSync(join(prod, 'studio'))) {
  console.error(`Nada para copiar: ${join(prod, 'studio')} não existe.`);
  process.exit(1);
}
const devStudio = join(dev, 'studio');
if (existsSync(devStudio) && readdirSync(devStudio).length > 0) {
  if (!force) {
    console.error(`A pasta dev já tem dados (${devStudio}). Use "npm run dev:seed -- --force" para substituí-los (com backup).`);
    process.exit(1);
  }
  const bak = join(dev, 'backups', `seed-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(bak, { recursive: true });
  renameSync(devStudio, join(bak, 'studio'));
  if (existsSync(join(dev, 'secrets.bin'))) renameSync(join(dev, 'secrets.bin'), join(bak, 'secrets.bin'));
  console.log(`Dados dev anteriores movidos para ${bak}`);
}
mkdirSync(dev, { recursive: true });
cpSync(join(prod, 'studio'), devStudio, { recursive: true });
if (existsSync(join(prod, 'secrets.bin'))) cpSync(join(prod, 'secrets.bin'), join(dev, 'secrets.bin'));
console.log(`Copiado: ${prod} → ${dev} (os dados do app instalado não foram alterados).`);
