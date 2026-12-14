/** Armazenamento local do app (pasta de dados do Career Studio, nunca a do YARG). */
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { unsafeEntryNameReason } from '@ycs/core';
import { writeFileAtomic } from '@ycs/host';
import { tx } from '@ycs/core';

export class AppPaths {
  constructor(public readonly root: string) {}
  get projectsDir() {
    return join(this.root, 'projects');
  }
  projectDir(id: string) {
    assertSafeId(id);
    return join(this.projectsDir, id);
  }
  get libraryDir() {
    return join(this.root, 'library');
  }
  get referencesDir() {
    return join(this.root, 'references');
  }
  get mappingsFile() {
    return join(this.root, 'mappings.json');
  }
}

const ID_RE = /^[a-zA-Z0-9-]{1,64}$/;
export function assertSafeId(id: string): void {
  if (!ID_RE.test(id)) throw new Error(tx(`Identificador inválido: ${id}`, `Invalid identifier: ${id}`));
}

/** Caminho de um arquivo de mídia dentro de `dir`, recusando nomes inseguros. */
export function safeChildPath(dir: string, name: string): string {
  const reason = unsafeEntryNameReason(name);
  if (reason) throw new Error(tx(`Nome de arquivo inseguro "${name}": ${reason}`, `Unsafe file name "${name}": ${reason}`));
  const base = resolve(dir);
  const full = resolve(base, ...name.split('/'));
  if (!full.startsWith(base + sep)) throw new Error(tx(`Nome de arquivo fora da pasta: ${name}`, `File name outside the folder: ${name}`));
  return full;
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

export async function readJsonFile<T>(path: string): Promise<T | null> {
  if (!existsSync(path)) return null;
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeFileAtomic(path, new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n'), { overwrite: true });
}

export async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  await writeFileAtomic(path, bytes, { overwrite: true });
}
