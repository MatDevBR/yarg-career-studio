/**
 * Instalação de charts baixadas: um .sng por música, gravado com segurança numa pasta escolhida.
 *
 * - Baixa só de URLs permitidas (`isAllowedChartDownload`), sem seguir redirecionamentos.
 * - Grava `.ycs-download-*.partial` no MESMO diretório, confere tamanho e estrutura (`inspectSng`)
 *   e só então dá o nome final. Qualquer falha ou cancelamento apaga o parcial.
 * - Nunca sobrescreve: o nome final é criado com link/cópia exclusivos. Se já existe o mesmo conteúdo
 *   (sha256), informa "já instalada"; se o conteúdo é outro, usa "(2)", "(3)"...
 * - Recusa as pastas de dados do YARG (mesma regra de `writeFileAtomic`).
 * - Manifesto `installs.json` (pasta de dados do app): o "desfazer" só apaga um arquivo criado aqui
 *   e cujo sha256 ainda confere.
 */
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, createReadStream, existsSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readFile, rm, rmdir, statfs } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { campaignFolderName, inspectSng, installFileName, isAllowedChartDownload, tx, type DrumKind, type InstalledChart, type RandomAccess, type RemoteChart, type SngInspection, type SourceDifficulty, type SourceInstrument } from '@ycs/core';
import { isInsideProtectedRoot, protectedYargRoots } from '@ycs/host';
import { writeJsonFile } from '../store.ts';
import { isAbort } from './provider.ts';

export type GetFetch = (url: string, init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal; redirect: 'error' }) => Promise<Response>;

export type InstallErrorKind =
  | 'not-allowed'
  | 'protected-path'
  | 'no-dir'
  | 'not-found'
  | 'http'
  | 'too-large'
  | 'no-space'
  | 'truncated'
  | 'invalid-file'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'disk';

export class InstallError extends Error {
  constructor(
    readonly kind: InstallErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'InstallError';
  }
}

export interface InstallRecord extends InstalledChart {
  id: string;
  provider: RemoteChart['provider'];
  chartId: number;
  md5: string;
  /** BLAKE3 da chart no Encore (para campanhas compartilhadas). Ausente em instalações antigas. */
  chartHash?: string | null;
  sha256: string;
  size: number;
  path: string;
  installedAt: string;
  url: string;
  noVideo: boolean;
  /** Identidade lida do próprio .sng, como o YARG vai ver (rich text preservado). */
  song: { name: string; artist: string; charter: string; source: string };
  /** Como o provedor descreveu a chart na busca. */
  remote: { title: string; artist: string; charter: string | null; album: string | null; year: number | null };
  instruments: string[];
  tracks: Partial<Record<SourceInstrument, SourceDifficulty[]>>;
  drumType: DrumKind | null;
  hasVocals: boolean | null;
  album: string | null;
  year: number | null;
}

export type InstallOutcome = { status: 'installed'; record: InstallRecord } | { status: 'already'; path: string; record: InstallRecord | null };

export type UndoOutcome = 'removed' | 'missing' | 'changed' | 'unknown';

export interface InstallProgress {
  (received: number, total: number | null): void;
}

export interface ChartInstallerOptions {
  manifestPath: string;
  userAgent: string;
  fetch?: GetFetch;
  /** Maior .sng aceito (bytes). */
  maxBytes?: number;
  /** Sem receber dados por esse tempo, o download é abortado. */
  idleTimeoutMs?: number;
  /** Folga exigida no disco além do tamanho do arquivo. */
  diskMarginBytes?: number;
  protectedRoots?: string[];
}

interface Manifest {
  version: 1;
  installs: InstallRecord[];
}

const MAX_COPIES = 50;

function fdReader(path: string): { io: RandomAccess; close: () => void } {
  const fd = openSync(path, 'r');
  const size = fstatSync(fd).size;
  return {
    io: {
      size,
      read(offset, length) {
        const len = Math.max(0, Math.min(length, size - offset));
        const buf = Buffer.alloc(len);
        let got = 0;
        while (got < len) {
          const n = readSync(fd, buf, got, len - got, offset + got);
          if (n === 0) break;
          got += n;
        }
        return new Uint8Array(buf.buffer, buf.byteOffset, got);
      },
    },
    close: () => closeSync(fd),
  };
}

export async function sha256File(path: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest('hex');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errCode = (e: unknown) => (e as NodeJS.ErrnoException | null)?.code;

export class ChartInstaller {
  private readonly fetchImpl: GetFetch;
  private readonly maxBytes: number;
  private readonly idleTimeoutMs: number;
  private readonly diskMargin: number;
  private readonly roots: string[];
  private lock: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: ChartInstallerOptions) {
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
    this.maxBytes = opts.maxBytes ?? 1024 * 1024 * 1024;
    this.idleTimeoutMs = opts.idleTimeoutMs ?? 30_000;
    this.diskMargin = opts.diskMarginBytes ?? 64 * 1024 * 1024;
    this.roots = opts.protectedRoots ?? protectedYargRoots();
  }

  /** Serializa leituras/escritas do manifesto e a escolha do nome final. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  private async readManifest(): Promise<Manifest> {
    if (!existsSync(this.opts.manifestPath)) return { version: 1, installs: [] };
    try {
      const m = JSON.parse(await readFile(this.opts.manifestPath, 'utf8')) as Manifest;
      if (m && m.version === 1 && Array.isArray(m.installs)) return m;
    } catch {
      /* cai no erro abaixo */
    }
    // Nunca reescreve um manifesto ilegível: perderia o registro do que foi instalado.
    throw new InstallError('disk', tx(`O histórico de instalações está ilegível (${this.opts.manifestPath}). Nada foi alterado.`, `The install history is unreadable (${this.opts.manifestPath}). Nothing was changed.`));
  }

  async list(): Promise<InstallRecord[]> {
    return this.exclusive(async () => (await this.readManifest()).installs.slice());
  }

  /** Confere o destino sem gravar nada (para a UI avisar antes). */
  checkDestination(destDir: string): string {
    const dest = resolve(destDir);
    if (!isAbsolute(destDir)) throw new InstallError('no-dir', tx('Escolha uma pasta de destino.', 'Choose a destination folder.'));
    if (isInsideProtectedRoot(join(dest, 'probe.sng'), this.roots))
      throw new InstallError('protected-path', tx(`Essa pasta fica dentro dos dados do YARG (${dest}). Escolha uma pasta de músicas fora dela.`, `That folder is inside YARG's data (${dest}). Choose a songs folder outside it.`));
    let st;
    try {
      st = statSync(dest);
    } catch {
      st = null;
    }
    if (!st?.isDirectory()) throw new InstallError('no-dir', tx(`A pasta de destino não existe: ${dest}`, `The destination folder does not exist: ${dest}`));
    return dest;
  }

  /**
   * Subpasta da campanha dentro do destino: um único segmento (`campaignFolderName`), criada se faltar.
   * Recusa se o nome já existe e não é uma pasta comum (arquivo, atalho/junção).
   */
  private async campaignDir(base: string, subDir: string): Promise<{ dir: string; created: boolean }> {
    const name = campaignFolderName(subDir);
    if (!name || name !== subDir) throw new InstallError('no-dir', tx('Nome de pasta da campanha inválido.', 'Invalid campaign folder name.'));
    const dir = join(base, name);
    let created = false;
    try {
      await mkdir(dir);
      created = true;
    } catch (e) {
      if (errCode(e) !== 'EEXIST') throw new InstallError('disk', tx(`Não foi possível criar a pasta ${dir}: ${(e as Error).message}`, `Could not create the folder ${dir}: ${(e as Error).message}`));
    }
    const st = await lstat(dir).catch(() => null);
    if (!st?.isDirectory() || st.isSymbolicLink()) throw new InstallError('no-dir', tx(`Já existe "${name}" na pasta de destino e não é uma pasta comum.`, `"${name}" already exists in the destination folder and is not a regular folder.`));
    return { dir, created };
  }

  async install(chart: RemoteChart, destDir: string, o: { noVideo?: boolean; subDir?: string | null; signal?: AbortSignal; onProgress?: InstallProgress } = {}): Promise<InstallOutcome> {
    const noVideo = !!o.noVideo && !!chart.downloadNoVideoUrl;
    const url = noVideo ? chart.downloadNoVideoUrl! : chart.downloadUrl;
    if (!isAllowedChartDownload(url)) throw new InstallError('not-allowed', tx('Endereço de download não permitido.', 'Download address not allowed.'));
    const base = this.checkDestination(destDir);
    if (o.signal?.aborted) throw new InstallError('cancelled', tx('Download cancelado.', 'Download cancelled.'));
    const sub = o.subDir ? await this.campaignDir(base, o.subDir) : null;
    const dest = sub?.dir ?? base;
    let placed = false;

    const partial = join(dest, `.ycs-download-${randomBytes(6).toString('hex')}.partial`);
    try {
      const { sha256, size } = await this.download(url, partial, dest, o.signal, o.onProgress);
      const check = this.inspect(partial);
      if (!check.ok || !check.metadata) throw new InstallError('invalid-file', tx(`O arquivo baixado não é uma chart válida: ${check.problem}`, `The downloaded file is not a valid chart: ${check.problem}`));
      if (o.signal?.aborted) throw new InstallError('cancelled', tx('Download cancelado.', 'Download cancelled.'));

      return await this.exclusive(async () => {
        const manifest = await this.readManifest();
        const known = manifest.installs.find((r) => r.sha256 === sha256 && existsSync(r.path));
        if (known && (await sha256File(known.path)) === sha256) return { status: 'already', path: known.path, record: known } as const;

        for (let copy = 1; copy <= MAX_COPIES; copy++) {
          const target = join(dest, installFileName(chart, copy));
          if (existsSync(target)) {
            if ((await sha256File(target).catch(() => null)) === sha256) return { status: 'already', path: target, record: manifest.installs.find((r) => r.path === target) ?? null } as const;
            continue;
          }
          if (!(await this.placeExclusive(partial, target))) continue;
          const meta = check.metadata!;
          const record: InstallRecord = {
            id: randomBytes(8).toString('hex'),
            provider: chart.provider,
            chartId: chart.chartId,
            md5: chart.md5,
            chartHash: chart.chartHash,
            sha256,
            size,
            path: target,
            installedAt: new Date().toISOString(),
            url,
            noVideo,
            song: { name: meta.name, artist: meta.artist, charter: meta.charter, source: meta.source },
            remote: { title: chart.title, artist: chart.artist, charter: chart.charter, album: chart.album, year: chart.year },
            instruments: Object.keys(chart.tracks),
            tracks: chart.tracks,
            drumType: chart.drumType,
            hasVocals: chart.hasVocals,
            album: chart.album,
            year: chart.year,
          };
          try {
            await writeJsonFile(this.opts.manifestPath, { ...manifest, installs: [...manifest.installs, record] });
          } catch (e) {
            // Sem registro não há como desfazer com segurança: retira o arquivo recém-criado.
            await rm(target, { force: true });
            throw new InstallError('disk', tx(`Não foi possível registrar a instalação: ${(e as Error).message}`, `Could not record the installation: ${(e as Error).message}`));
          }
          placed = true;
          return { status: 'installed', record } as const;
        }
        throw new InstallError('disk', tx('Há cópias demais dessa chart na pasta.', 'Too many copies of this chart in the folder.'));
      });
    } finally {
      await rm(partial, { force: true }).catch(() => undefined);
      // Pasta da campanha criada agora e que ficou vazia (falha, cancelamento, "já instalada"): sai.
      if (sub?.created && !placed) await rmdir(sub.dir).catch(() => undefined);
    }
  }

  /** Desfaz uma instalação: só apaga se o arquivo ainda for exatamente o que foi instalado. */
  async undo(id: string): Promise<UndoOutcome> {
    return this.exclusive(async () => {
      const manifest = await this.readManifest();
      const rec = manifest.installs.find((r) => r.id === id);
      if (!rec) return 'unknown';
      const drop = () => writeJsonFile(this.opts.manifestPath, { ...manifest, installs: manifest.installs.filter((r) => r.id !== id) });
      if (!existsSync(rec.path)) {
        await drop();
        return 'missing';
      }
      if ((await sha256File(rec.path)) !== rec.sha256) return 'changed';
      await rm(rec.path);
      await drop();
      return 'removed';
    });
  }

  private inspect(path: string): SngInspection {
    const r = fdReader(path);
    try {
      return inspectSng(r.io);
    } finally {
      r.close();
    }
  }

  /** Cria `target` com o conteúdo de `partial` sem nunca substituir algo existente. false = nome ocupado. */
  private async placeExclusive(partial: string, target: string): Promise<boolean> {
    for (let attempt = 0; ; attempt++) {
      try {
        try {
          await link(partial, target);
        } catch (e) {
          const c = errCode(e);
          if (c === 'EEXIST') return false;
          if (c !== 'EPERM' && c !== 'ENOTSUP' && c !== 'EXDEV' && c !== 'EINVAL' && c !== 'ENOSYS') throw e;
          // Sistemas de arquivos sem hard link (FAT/exFAT): cópia exclusiva.
          await copyFile(partial, target, constants.COPYFILE_EXCL);
        }
        return true;
      } catch (e) {
        const c = errCode(e);
        if (c === 'EEXIST') return false;
        // Antivírus/indexador segurando o arquivo: tenta de novo algumas vezes.
        if ((c === 'EBUSY' || c === 'EACCES') && attempt < 3) {
          await sleep(300 * (attempt + 1));
          continue;
        }
        throw new InstallError('disk', tx(`Não foi possível gravar ${target}: ${(e as Error).message}`, `Could not write ${target}: ${(e as Error).message}`));
      }
    }
  }

  private async download(url: string, partial: string, dest: string, signal: AbortSignal | undefined, onProgress: InstallProgress | undefined): Promise<{ sha256: string; size: number }> {
    const idle = new AbortController();
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const touch = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => idle.abort(Object.assign(new Error('idle'), { name: 'TimeoutError' })), this.idleTimeoutMs);
    };
    const combined = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
    const cancelled = () => new InstallError('cancelled', tx('Download cancelado.', 'Download cancelled.'));
    const transport = (e: unknown) => {
      if (e instanceof InstallError) return e;
      if (signal?.aborted) return cancelled();
      if (isAbort(e) || idle.signal.aborted) return new InstallError('timeout', tx('O download parou de receber dados.', 'The download stopped receiving data.'));
      return new InstallError('network', tx('A conexão caiu durante o download.', 'The connection dropped during the download.'));
    };

    touch();
    let fh: Awaited<ReturnType<typeof open>> | null = null;
    try {
      let res: Response;
      try {
        res = await this.fetchImpl(url, { method: 'GET', headers: { 'User-Agent': this.opts.userAgent, Accept: 'application/octet-stream' }, signal: combined, redirect: 'error' });
      } catch (e) {
        throw transport(e);
      }
      if (res.status === 404 || res.status === 410)
        throw new InstallError('not-found', tx('Essa chart não está mais disponível para download. Abra a página dela no Encore.', 'This chart is no longer available for download. Open its page on Encore.'));
      if (res.status !== 200 || !res.body) throw new InstallError('http', tx(`O servidor de arquivos respondeu com erro (HTTP ${res.status}).`, `The file server returned an error (HTTP ${res.status}).`));

      const lenHeader = res.headers.get('content-length');
      const total = lenHeader !== null && /^\d+$/.test(lenHeader) ? Number(lenHeader) : null;
      if (total !== null && total > this.maxBytes) throw new InstallError('too-large', tx('O arquivo é grande demais.', 'The file is too large.'));
      if (total !== null) {
        const fs = await statfs(dest).catch(() => null);
        if (fs && Number(fs.bavail) * Number(fs.bsize) < total + this.diskMargin) throw new InstallError('no-space', tx('Não há espaço livre suficiente na pasta de destino.', 'Not enough free space in the destination folder.'));
      }

      fh = await open(partial, 'wx');
      const hash = createHash('sha256');
      let received = 0;
      const reader = res.body.getReader();
      // Não depende de o corpo reagir ao sinal: cancelar/tempo esgotado encerram a leitura daqui.
      const stop = () => void reader.cancel().catch(() => undefined);
      combined.addEventListener('abort', stop, { once: true });
      try {
        for (;;) {
          let step: Awaited<ReturnType<typeof reader.read>>;
          try {
            step = await reader.read();
          } catch (e) {
            throw transport(e);
          }
          if (combined.aborted) throw transport(combined.reason);
          if (step.done) break;
          touch();
          received += step.value.length;
          if (received > this.maxBytes) throw new InstallError('too-large', tx('O arquivo é grande demais.', 'The file is too large.'));
          hash.update(step.value);
          await fh.write(step.value);
          onProgress?.(received, total);
        }
      } catch (e) {
        await reader.cancel().catch(() => undefined);
        throw e;
      } finally {
        combined.removeEventListener('abort', stop);
      }
      if (signal?.aborted) throw cancelled();
      if (total !== null && received !== total) throw new InstallError('truncated', tx('O download veio incompleto.', 'The download is incomplete.'));
      await fh.sync();
      return { sha256: hash.digest('hex'), size: received };
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      await fh?.close().catch(() => undefined);
    }
  }
}
