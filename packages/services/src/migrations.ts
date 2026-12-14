/**
 * Versão e migração da pasta de dados do Career Studio.
 *
 * studio/data-version.json = { dataVersion, lastAppVersion, updatedAt }.
 * - Primeira execução (pasta vazia): grava a versão atual, sem backup.
 * - Versão do app mudou (atualização ou reinstalação) ou dados mais antigos: backup completo
 *   da pasta (e de arquivos extras, como secrets.bin, que segue criptografado) ANTES de tudo,
 *   depois as migrações em ordem. Se uma migração falhar, a pasta é restaurada do backup.
 * - Dados de uma versão MAIS NOVA que este app (downgrade): recusa abrir, para não corromper.
 * Backups antigos são podados (mantém os N mais recentes). Nada aqui apaga dados do usuário
 * fora da pasta de backups.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve, isAbsolute } from 'node:path';
import { tx } from '@ycs/core';
import { readJsonFile, writeJsonFile } from './store.ts';

/** Versão atual do formato da pasta de dados. Suba ao criar uma migração. */
export const DATA_VERSION = 1;
export const DATA_VERSION_FILE = 'data-version.json';
export const BACKUP_INFO_FILE = 'backup.json';

export interface DataVersionFile {
  dataVersion: number;
  lastAppVersion: string;
  updatedAt: string;
}

export interface Migration {
  /** Versão de dados que esta migração produz (de to-1 para to). */
  to: number;
  description: string;
  run(root: string): Promise<void>;
}

/** Migrações registradas (vazio: a v1 é a linha de base). */
export const MIGRATIONS: Migration[] = [];

export class DataTooNewError extends Error {
  readonly code = 'data.too-new';
  constructor(
    readonly dataVersion: number,
    readonly writtenBy: string | null,
  ) {
    super(
      tx(
        `Os dados do Career Studio foram gravados por uma versão mais nova (${writtenBy ?? '?'}, formato ${dataVersion}). Para não corromper nada, esta versão não vai abri-los. Instale a versão mais recente.`,
        `The Career Studio data was written by a newer version (${writtenBy ?? '?'}, format ${dataVersion}). To avoid corrupting it, this version will not open it. Install the latest version.`,
      ),
    );
  }
}

export class MigrationError extends Error {
  readonly code = 'data.migration-failed';
  constructor(
    readonly to: number,
    readonly backupDir: string,
    cause: unknown,
  ) {
    super(
      tx(
        `Falha ao atualizar os dados para o formato ${to}: ${cause instanceof Error ? cause.message : String(cause)}. A pasta foi restaurada do backup (${backupDir}).`,
        `Failed to update the data to format ${to}: ${cause instanceof Error ? cause.message : String(cause)}. The folder was restored from the backup (${backupDir}).`,
      ),
    );
  }
}

export interface PrepareDataOptions {
  appVersion: string;
  /** Pasta dos backups (FORA da pasta de dados). */
  backupsDir: string;
  /** Arquivos fora da pasta de dados que entram no backup (ex.: secrets.bin). */
  extraFiles?: string[];
  keepBackups?: number;
  /** Testes injetam migrações/versão alvo. */
  migrations?: Migration[];
  dataVersion?: number;
  now?: () => Date;
}

export interface PrepareDataReport {
  firstRun: boolean;
  previousAppVersion: string | null;
  backupDir: string | null;
  migratedTo: number[];
}

const isInside = (child: string, parent: string) => {
  const r = relative(resolve(parent), resolve(child));
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};

export async function prepareDataDir(root: string, opts: PrepareDataOptions): Promise<PrepareDataReport> {
  const target = opts.dataVersion ?? DATA_VERSION;
  const migrations = [...(opts.migrations ?? MIGRATIONS)].sort((a, b) => a.to - b.to);
  const now = opts.now ?? (() => new Date());
  if (isInside(opts.backupsDir, root)) throw new Error('backupsDir não pode ficar dentro da pasta de dados.');

  const versionFile = join(root, DATA_VERSION_FILE);
  const vf = await readJsonFile<Partial<DataVersionFile>>(versionFile);
  const entries = existsSync(root) ? (await readdir(root)).filter((n) => n !== DATA_VERSION_FILE) : [];
  const stamp = (): DataVersionFile => ({ dataVersion: target, lastAppVersion: opts.appVersion, updatedAt: now().toISOString() });

  if (!vf && entries.length === 0) {
    await mkdir(root, { recursive: true });
    await writeJsonFile(versionFile, stamp());
    return { firstRun: true, previousAppVersion: null, backupDir: null, migratedTo: [] };
  }

  // Sem arquivo de versão mas com dados: pasta anterior ao versionamento (= formato 1).
  const current = Number.isInteger(vf?.dataVersion) && (vf!.dataVersion as number) >= 1 ? (vf!.dataVersion as number) : 1;
  const previousAppVersion = typeof vf?.lastAppVersion === 'string' ? vf.lastAppVersion : null;
  if (current > target) throw new DataTooNewError(current, previousAppVersion);

  const pending = migrations.filter((m) => m.to > current && m.to <= target);
  const needsBackup = previousAppVersion !== opts.appVersion || current < target;
  let backupDir: string | null = null;
  if (needsBackup) {
    backupDir = await backupDataDir(root, {
      backupsDir: opts.backupsDir,
      extraFiles: opts.extraFiles ?? [],
      label: previousAppVersion ?? 'legacy',
      info: { fromAppVersion: previousAppVersion, toAppVersion: opts.appVersion, dataVersion: current },
      now: now(),
    });
    await pruneBackups(opts.backupsDir, opts.keepBackups ?? 5, backupDir);
  }

  const migratedTo: number[] = [];
  for (const m of pending) {
    try {
      await m.run(root);
      migratedTo.push(m.to);
    } catch (e) {
      if (backupDir) await restoreDataDir(root, backupDir);
      throw new MigrationError(m.to, backupDir ?? '', e);
    }
  }
  if (needsBackup || !vf) await writeJsonFile(versionFile, stamp());
  return { firstRun: false, previousAppVersion, backupDir, migratedTo };
}

/** Copia a pasta de dados para backupsDir/<data>-v<versão>/studio (+ extra/). */
export async function backupDataDir(
  root: string,
  o: { backupsDir: string; extraFiles: string[]; label: string; info: Record<string, unknown>; now: Date },
): Promise<string> {
  const ts = o.now.toISOString().replace(/[:.]/g, '-');
  const label = o.label.replace(/[^0-9A-Za-z.+-]/g, '_');
  let dir = join(o.backupsDir, `${ts}-v${label}`);
  for (let i = 2; existsSync(dir); i++) dir = join(o.backupsDir, `${ts}-v${label}-${i}`);
  await mkdir(dir, { recursive: true });
  await cp(root, join(dir, 'studio'), { recursive: true, errorOnExist: true, force: false });
  const extras: string[] = [];
  for (const f of o.extraFiles) {
    if (!existsSync(f)) continue;
    await mkdir(join(dir, 'extra'), { recursive: true });
    await cp(f, join(dir, 'extra', basename(f)));
    extras.push(basename(f));
  }
  await writeFile(
    join(dir, BACKUP_INFO_FILE),
    JSON.stringify({ createdAt: o.now.toISOString(), source: resolve(root), extra: extras, ...o.info }, null, 2) + '\n',
  );
  return dir;
}

/** Restaura a pasta de dados a partir de um backup (substitui o conteúdo atual). */
export async function restoreDataDir(root: string, backupDir: string): Promise<void> {
  const src = join(backupDir, 'studio');
  if (!existsSync(src)) throw new Error(`Backup sem a pasta studio: ${backupDir}`);
  for (const name of existsSync(root) ? await readdir(root) : []) await rm(join(root, name), { recursive: true, force: true });
  await cp(src, root, { recursive: true });
}

/** Mantém só os `keep` backups mais recentes (apenas pastas criadas por nós, com backup.json). */
export async function pruneBackups(backupsDir: string, keep: number, protect?: string): Promise<string[]> {
  if (!existsSync(backupsDir)) return [];
  const ours = (await readdir(backupsDir, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && existsSync(join(backupsDir, d.name, BACKUP_INFO_FILE)))
    .map((d) => d.name)
    .sort()
    .reverse();
  const removed: string[] = [];
  for (const name of ours.slice(Math.max(1, keep))) {
    const full = join(backupsDir, name);
    if (protect && resolve(full) === resolve(protect)) continue;
    await rm(full, { recursive: true, force: true });
    removed.push(full);
  }
  return removed;
}
