/**
 * Adaptadores de sistema de arquivos (processo main do Electron / CLI).
 *
 * Regra desta fase: NADA é escrito nas pastas de dados do YARG. A instalação direta em
 * `custom/careers` será um fluxo próprio (Fase 2), com preview, consentimento, backup e rollback.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { open, readdir, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { tx } from '@ycs/core';

export class HostError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'HostError';
  }
}

export async function readBytes(path: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(path));
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOENT') throw new HostError(tx(`Arquivo não encontrado: ${path}`, `File not found: ${path}`), 'host.not-found');
    throw new HostError(tx(`Não foi possível ler ${path}: ${e.message}`, `Could not read ${path}: ${e.message}`), 'host.read');
  }
}

/** Raízes de dados do YARG que esta fase trata como somente leitura. */
export function protectedYargRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = env['USERPROFILE'] ?? homedir();
  const roots = [join(home, 'AppData', 'LocalLow', 'YARC')];
  const local = env['LOCALAPPDATA'];
  if (local) roots.push(join(local, 'YARC'));
  return roots.map((r) => normalizeForCompare(r));
}

function normalizeForCompare(p: string): string {
  let full = resolve(p);
  try {
    if (existsSync(full)) full = realpathSync.native(full);
  } catch {
    /* mantém o caminho resolvido */
  }
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

export function isInsideProtectedRoot(target: string, roots = protectedYargRoots()): boolean {
  // Resolve o diretório pai real (o arquivo ainda pode não existir).
  const parent = normalizeForCompare(dirname(resolve(target)));
  const file = parent + sep;
  return roots.some((r) => file === r + sep || file.startsWith(r + sep));
}

export type YargChannel = 'nightly' | 'release';

/** Pastas de dados do YARG por canal (padrão do Windows; podem não existir). */
export function yargDataDirs(env: NodeJS.ProcessEnv = process.env): { channel: YargChannel; dir: string }[] {
  const home = env['USERPROFILE'] ?? homedir();
  const base = join(home, 'AppData', 'LocalLow', 'YARC', 'YARG');
  return (['nightly', 'release'] as const).map((channel) => ({ channel, dir: join(base, channel) }));
}

export interface InstalledCareer {
  channel: YargChannel;
  file: string;
}

/**
 * SOMENTE LEITURA: procura uma carreira instalada pelo Id em `<dados>/custom/careers`.
 * Regra do nome: `<nome>.<id[0..8]>.json` (docs/DISCOVERY.md §4); o Id é confirmado lendo o arquivo.
 */
export async function findInstalledCareers(presetId: string, env: NodeJS.ProcessEnv = process.env): Promise<InstalledCareer[]> {
  const id = presetId.toLowerCase();
  const suffix = `.${id.slice(0, 8)}.json`;
  const found: InstalledCareer[] = [];
  for (const { channel, dir } of yargDataDirs(env)) {
    const careers = join(dir, 'custom', 'careers');
    if (!existsSync(careers)) continue;
    let names: string[] = [];
    try {
      names = await readdir(careers);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.toLowerCase().endsWith(suffix)) continue;
      try {
        const text = (await readFile(join(careers, name), 'utf8')).replace(/^﻿/, '');
        const parsed = JSON.parse(text) as { Id?: unknown };
        if (typeof parsed.Id === 'string' && parsed.Id.toLowerCase() === id) found.push({ channel, file: join(careers, name) });
      } catch {
        /* arquivo ilegível: ignora */
      }
    }
  }
  return found;
}

export interface WriteOptions {
  overwrite?: boolean;
  /** Permitir escrever em pastas do YARG (desligado nesta fase). */
  allowYargData?: boolean;
}

/**
 * Gravação atômica: arquivo temporário no MESMO diretório, fsync e rename.
 * Recusa sobrescrever sem `overwrite` e recusa pastas de dados do YARG.
 */
export async function writeFileAtomic(path: string, bytes: Uint8Array, options: WriteOptions = {}): Promise<void> {
  const target = resolve(path);
  if (!options.allowYargData && isInsideProtectedRoot(target)) {
    throw new HostError(
      tx(`Destino dentro das pastas de dados do YARG (${target}). A instalação direta ainda não é suportada; exporte para outra pasta e importe pelo menu do YARG.`, `Destination inside YARG's data folders (${target}). Direct installation is not supported yet; export to another folder and import it from the YARG menu.`),
      'host.protected-path',
    );
  }
  if (!existsSync(dirname(target))) throw new HostError(tx(`Pasta de destino não existe: ${dirname(target)}`, `Destination folder does not exist: ${dirname(target)}`), 'host.no-dir');
  if (existsSync(target) && !options.overwrite) {
    throw new HostError(tx(`Arquivo já existe: ${target}. Use a opção de sobrescrever se for intencional.`, `File already exists: ${target}. Use the overwrite option if it is intentional.`), 'host.exists');
  }
  const tmp = `${target}.tmp-${randomBytes(6).toString('hex')}`;
  const handle = await open(tmp, 'wx');
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    // Antivírus/indexador do Windows pode segurar o arquivo por instantes: tenta de novo algumas vezes.
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmp, target);
        break;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (attempt >= 4 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw e;
        await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
      }
    }
  } catch (err) {
    await rm(tmp, { force: true });
    throw new HostError(tx(`Falha ao finalizar gravação de ${target}: ${(err as Error).message}`, `Failed to finish writing ${target}: ${(err as Error).message}`), 'host.rename');
  }
}
export * from './scan.ts';
