/**
 * Cache das respostas de busca (memória + disco opcional em `<dados>/sources/cache/`).
 *
 * Guarda a resposta JSON CRUA do provedor, não o resultado já interpretado: uma correção no parser
 * vale também para o que está em cache. Validade de 24 h por padrão; respostas grandes não entram.
 * Só contém metadados públicos de busca (nada de credenciais, arquivos ou dados do usuário).
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureDir, writeJsonFile } from '../store.ts';

export interface SearchCacheOptions {
  /** Pasta para persistir entre sessões; sem ela o cache vive só na memória. */
  dir?: string | null;
  ttlMs?: number;
  maxMemoryEntries?: number;
  maxDiskEntries?: number;
  /** Respostas maiores que isso (em caracteres do JSON) não são guardadas. */
  maxEntryChars?: number;
}

interface Entry {
  savedAt: number;
  value: unknown;
}

const KEY_RE = /^[a-f0-9]{64}$/;

export class SearchCache {
  private readonly mem = new Map<string, Entry>();
  private readonly dir: string | null;
  private readonly ttlMs: number;
  private readonly maxMemory: number;
  private readonly maxDisk: number;
  private readonly maxChars: number;

  constructor(opts: SearchCacheOptions = {}) {
    this.dir = opts.dir ?? null;
    this.ttlMs = opts.ttlMs ?? 24 * 60 * 60 * 1000;
    this.maxMemory = opts.maxMemoryEntries ?? 200;
    this.maxDisk = opts.maxDiskEntries ?? 500;
    this.maxChars = opts.maxEntryChars ?? 4_000_000;
  }

  /** Chave estável para (provedor, endpoint, corpo). */
  static key(provider: string, endpoint: string, body: unknown): string {
    return createHash('sha256').update(JSON.stringify([provider, endpoint, body])).digest('hex');
  }

  private fresh(e: Entry | null | undefined): e is Entry {
    return !!e && typeof e.savedAt === 'number' && Date.now() - e.savedAt < this.ttlMs && e.savedAt <= Date.now() + 60_000;
  }

  async get(key: string): Promise<unknown | undefined> {
    const m = this.mem.get(key);
    if (this.fresh(m)) return m.value;
    if (m) this.mem.delete(key);
    if (!this.dir || !KEY_RE.test(key)) return undefined;
    try {
      const e = JSON.parse(await readFile(join(this.dir, `${key}.json`), 'utf8')) as Entry;
      if (!this.fresh(e)) return undefined;
      this.remember(key, e);
      return e.value;
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    if (!KEY_RE.test(key)) return;
    const text = JSON.stringify(value);
    if (text === undefined || text.length > this.maxChars) return;
    const e: Entry = { savedAt: Date.now(), value };
    this.remember(key, e);
    if (!this.dir) return;
    try {
      await ensureDir(this.dir);
      await writeJsonFile(join(this.dir, `${key}.json`), e);
      await this.prune();
    } catch {
      // Cache é só otimização: falha de disco não pode quebrar a busca.
    }
  }

  /** Apaga tudo (botão "limpar cache"). Só remove os arquivos de cache que este módulo cria. */
  async clear(): Promise<number> {
    // Conta as entradas distintas (memória + disco) que foram descartadas.
    const keys = new Set(this.mem.keys());
    this.mem.clear();
    if (this.dir) {
      for (const f of await this.files()) {
        await rm(join(this.dir, f), { force: true });
        keys.add(f.slice(0, -5));
      }
    }
    return keys.size;
  }

  private remember(key: string, e: Entry): void {
    this.mem.delete(key);
    this.mem.set(key, e);
    while (this.mem.size > this.maxMemory) this.mem.delete(this.mem.keys().next().value as string);
  }

  private async files(): Promise<string[]> {
    if (!this.dir) return [];
    try {
      return (await readdir(this.dir)).filter((f) => f.endsWith('.json') && KEY_RE.test(f.slice(0, -5)));
    } catch {
      return [];
    }
  }

  /** Mantém no máximo `maxDisk` arquivos, removendo os mais antigos. */
  private async prune(): Promise<void> {
    const files = await this.files();
    if (files.length <= this.maxDisk) return;
    const withTime = await Promise.all(files.map(async (f) => ({ f, t: (await stat(join(this.dir!, f)).catch(() => null))?.mtimeMs ?? 0 })));
    withTime.sort((a, b) => a.t - b.t);
    for (const { f } of withTime.slice(0, files.length - this.maxDisk)) await rm(join(this.dir!, f), { force: true });
  }
}
