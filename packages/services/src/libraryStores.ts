/** Biblioteca (songs.json), referências confirmadas e mapeamentos manuais. */
import { createHash } from 'node:crypto';
import { rm, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import {
  extractReferences,
  importSongsJson,
  newGuid,
  readPresetFile,
  str,
  allSongs,
  scanToReferences,
  type ChartMapping,
  type ConfirmedReference,
  type LibrarySnapshot,
  type ScanResult,
} from '@ycs/core';
import { readBytes, readYargSongFolders, scanSongFolders } from '@ycs/host';
import { AppPaths, ensureDir, readJsonFile, writeBytes, writeJsonFile } from './store.ts';
import type { ReferenceDTO } from './api.ts';
import { tx } from '@ycs/core';

interface LibraryMeta {
  fileName: string;
  importedAt: string;
  sha256: string;
  /** Arquivo acompanhado (o songs.json escolhido no import). Ausente em dados antigos = sem vínculo. */
  sourcePath?: string;
  sourceMtimeMs?: number;
  sourceSize?: number;
}

export type LibrarySyncStatus = 'unchanged' | 'updated' | 'missing' | 'invalid' | 'unlinked';

export class LibraryStore {
  snapshot: LibrarySnapshot | null = null;
  meta: LibraryMeta | null = null;
  constructor(private readonly paths: AppPaths) {}

  private get file() {
    return join(this.paths.libraryDir, 'songs.json');
  }
  private get metaFile() {
    return join(this.paths.libraryDir, 'meta.json');
  }

  async load(): Promise<void> {
    this.meta = await readJsonFile<LibraryMeta>(this.metaFile);
    if (!this.meta) return;
    try {
      this.snapshot = importSongsJson(await readBytes(this.file));
    } catch {
      this.snapshot = null;
      this.meta = null;
    }
  }

  /** Importa uma exportação "Export Songs" do YARG; guarda uma cópia local e passa a acompanhar o arquivo. */
  async import(filePath: string): Promise<void> {
    const before = await stat(filePath).catch(() => null);
    const bytes = await readBytes(filePath);
    const snapshot = importSongsJson(bytes); // valida antes de gravar
    await this.store(filePath, bytes, snapshot, before);
  }

  private async store(filePath: string, bytes: Uint8Array, snapshot: LibrarySnapshot, st: { mtimeMs: number; size: number } | null): Promise<void> {
    await ensureDir(this.paths.libraryDir);
    await writeBytes(this.file, bytes);
    this.meta = {
      fileName: basename(filePath),
      importedAt: new Date().toISOString(),
      sha256: snapshot.sha256,
      sourcePath: filePath,
      ...(st ? { sourceMtimeMs: st.mtimeMs, sourceSize: st.size } : {}),
    };
    await writeJsonFile(this.metaFile, this.meta);
    this.snapshot = snapshot;
  }

  /** Arquivo acompanhado, se houver. */
  get sourcePath(): string | null {
    return this.meta?.sourcePath ?? null;
  }

  /**
   * Relê o songs.json acompanhado se ele mudou. Só LÊ o arquivo do usuário. Um arquivo inválido
   * (por exemplo, ainda sendo gravado pelo YARG) não substitui a cópia atual: a próxima checagem tenta de novo.
   */
  async refreshFromSource(): Promise<LibrarySyncStatus> {
    const path = this.meta?.sourcePath;
    if (!this.meta || !path) return 'unlinked';
    const st = await stat(path).catch(() => null);
    if (!st || !st.isFile()) return 'missing';
    if (st.mtimeMs === this.meta.sourceMtimeMs && st.size === this.meta.sourceSize) return 'unchanged';
    let bytes: Uint8Array;
    try {
      bytes = await readBytes(path);
    } catch {
      return 'missing';
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 === this.meta.sha256) {
      this.meta = { ...this.meta, sourceMtimeMs: st.mtimeMs, sourceSize: st.size };
      await writeJsonFile(this.metaFile, this.meta);
      return 'unchanged';
    }
    let snapshot: LibrarySnapshot;
    try {
      snapshot = importSongsJson(bytes);
    } catch {
      return 'invalid';
    }
    await this.store(path, bytes, snapshot, st);
    return 'updated';
  }

  /** Para de acompanhar o arquivo; a biblioteca carregada continua. */
  async unlinkSource(): Promise<void> {
    if (!this.meta) return;
    const { sourcePath: _p, sourceMtimeMs: _m, sourceSize: _s, ...rest } = this.meta;
    this.meta = rest;
    await writeJsonFile(this.metaFile, this.meta);
  }
}

interface ReferenceMeta extends ReferenceDTO {
  storedAs: string;
}

export class ReferenceStore {
  private metas: ReferenceMeta[] = [];
  private refs = new Map<string, ConfirmedReference[]>();
  constructor(private readonly paths: AppPaths) {}

  private get indexFile() {
    return join(this.paths.referencesDir, 'index.json');
  }

  async load(): Promise<void> {
    this.metas = (await readJsonFile<ReferenceMeta[]>(this.indexFile)) ?? [];
    this.refs.clear();
    for (const m of this.metas) {
      try {
        const bytes = await readBytes(join(this.paths.referencesDir, m.storedAs));
        this.refs.set(m.id, this.extract(bytes, m.fileName, m.sha256));
      } catch {
        /* referência corrompida/ausente: ignorada, continua listada */
      }
    }
  }

  private extract(bytes: Uint8Array, fileName: string, sha256: string): ConfirmedReference[] {
    const pkg = readPresetFile(bytes, fileName);
    return extractReferences(pkg.doc, {
      kind: 'user-confirmed-in-game',
      file: fileName,
      sha256,
      note: tx('Adicionada pelo usuário como campanha reconhecida no YARG.', 'Added by the user as a campaign recognized in YARG.'),
    });
  }

  /** Adiciona um preset cujas músicas o usuário confirmou no jogo. Duplicatas (mesmo hash) são ignoradas. */
  async add(filePath: string): Promise<ReferenceDTO> {
    const bytes = await readBytes(filePath);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const existing = this.metas.find((m) => m.sha256 === sha256);
    if (existing) return existing;
    const fileName = basename(filePath);
    const pkg = readPresetFile(bytes, fileName);
    const refs = this.extract(bytes, fileName, sha256);
    const id = newGuid();
    const storedAs = `${id}${extname(fileName).toLowerCase() === '.json' ? '.json' : '.preset'}`;
    await ensureDir(this.paths.referencesDir);
    await writeBytes(join(this.paths.referencesDir, storedAs), bytes);
    const meta: ReferenceMeta = {
      id,
      fileName,
      addedAt: new Date().toISOString(),
      campaignName: str(pkg.doc.raw, 'Name') ?? str(pkg.doc.raw, 'Title') ?? fileName,
      campaignId: str(pkg.doc.raw, 'Id') ?? '',
      entries: allSongs(pkg.doc.raw).length,
      sha256,
      storedAs,
    };
    this.metas.push(meta);
    this.refs.set(id, refs);
    await writeJsonFile(this.indexFile, this.metas);
    return meta;
  }

  async remove(id: string): Promise<void> {
    const meta = this.metas.find((m) => m.id === id);
    if (!meta) return;
    this.metas = this.metas.filter((m) => m.id !== id);
    this.refs.delete(id);
    await writeJsonFile(this.indexFile, this.metas);
    await rm(join(this.paths.referencesDir, meta.storedAs), { force: true });
  }

  list(): ReferenceDTO[] {
    return this.metas.map(({ storedAs: _s, ...dto }) => dto);
  }

  all(): ConfirmedReference[] {
    return [...this.refs.values()].flat();
  }
}

interface ScanFile {
  folders: string[] | null;
  result: ScanResult | null;
}

/** Resultado do scanner de pastas (somente leitura das pastas; o resultado fica no app). */
export class ScanStore {
  folders: string[] | null = null;
  result: ScanResult | null = null;
  private refsCache: ConfirmedReference[] = [];
  /** `env` controla onde procurar o settings.json do YARG (isolável em testes). */
  constructor(private readonly paths: AppPaths, private readonly env: NodeJS.ProcessEnv = process.env) {}

  private get file() {
    return join(this.paths.root, 'scan.json');
  }

  async load(): Promise<void> {
    const data = await readJsonFile<ScanFile>(this.file);
    this.folders = data?.folders ?? null;
    this.result = data?.result ?? null;
    this.refsCache = this.result ? scanToReferences(this.result.songs) : [];
  }

  private async save(): Promise<void> {
    await ensureDir(this.paths.root);
    const result = this.result ? { ...this.result, errors: this.result.errors.slice(0, 200) } : null;
    await writeJsonFile(this.file, { folders: this.folders, result } satisfies ScanFile);
  }

  /** Pastas configuradas pelo usuário ou, na falta, as do YARG (settings.json, somente leitura). */
  effectiveFolders(): string[] {
    if (this.folders) return this.folders;
    return [...new Set(readYargSongFolders(this.env).flatMap((c) => c.folders))];
  }

  async setFolders(folders: string[]): Promise<void> {
    this.folders = [...new Set(folders)];
    await this.save();
  }

  async run(folders = this.effectiveFolders()): Promise<ScanResult> {
    if (folders.length === 0) throw new Error(tx('Nenhuma pasta de músicas para escanear. Adicione a pasta onde ficam suas músicas.', 'No songs folder to scan. Add the folder where your songs are.'));
    this.result = scanSongFolders(folders);
    this.refsCache = scanToReferences(this.result.songs);
    await this.save();
    return this.result;
  }

  refs(): ConfirmedReference[] {
    return this.refsCache;
  }
}

export class MappingStore {
  private mappings: ChartMapping[] = [];
  constructor(private readonly paths: AppPaths) {}

  async load(): Promise<void> {
    this.mappings = (await readJsonFile<ChartMapping[]>(this.paths.mappingsFile)) ?? [];
  }

  all(): ChartMapping[] {
    return this.mappings;
  }

  async set(mapping: ChartMapping): Promise<void> {
    this.mappings = [...this.mappings.filter((m) => m.chartKey !== mapping.chartKey), mapping];
    await ensureDir(this.paths.root);
    await writeJsonFile(this.paths.mappingsFile, this.mappings);
  }
}
