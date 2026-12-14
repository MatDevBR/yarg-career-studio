/**
 * Feed local de atualizações para teste (só 127.0.0.1, só leitura, só arquivos da pasta):
 *
 *   npx tsx scripts/release/local-feed.ts [pasta] [porta]
 *
 * Depois abra o app INSTALADO com:
 *   $env:YCS_UPDATE_FEED_URL="http://127.0.0.1:8787/"; $env:YCS_UPDATE_PUBKEY="<pública de teste>"
 * (ver docs/RELEASES.md › Testar uma atualização).
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join, resolve } from 'node:path';
import { ROOT } from './lib.ts';

const dir = resolve(process.argv[2] ?? join(ROOT, 'tmp', 'update-feed'));
const port = Number(process.argv[3] ?? 8787);
if (!existsSync(join(dir, 'latest.yml'))) {
  console.error(`Sem latest.yml em ${dir}.`);
  process.exit(1);
}

createServer((req, res) => {
  const name = basename(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
  const file = join(dir, name);
  if (req.method !== 'GET' || !name || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end();
    console.log(`404 ${req.url}`);
    return;
  }
  const size = statSync(file).size;
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (range) {
    const start = Number(range[1]);
    const end = range[2] ? Number(range[2]) : size - 1;
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    createReadStream(file).pipe(res);
  }
  console.log(`200 ${name}${range ? ` (${req.headers.range})` : ''}`);
}).listen(port, '127.0.0.1', () => console.log(`Feed local: http://127.0.0.1:${port}/  (${dir})`));
