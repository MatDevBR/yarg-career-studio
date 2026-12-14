/**
 * Projetos persistentes: cada projeto é uma pasta com
 *   project.json   metadados (id interno ≠ Id do preset)
 *   preset.json    documento atual (bytes preservados quando não editado)
 *   original.json  base para o diff de revisão (como importado/criado)
 *   media/         mídias do pacote (fundo e entradas desconhecidas preservadas)
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import {
  allSongs,
  docFromJsonBytes,
  duplicateAsNewCampaign,
  extractEntry,
  newCampaign,
  newGuid,
  readPresetFile,
  serializeDoc,
  setCampaignFields,
  tiersOf,
  type CareerPresetDoc,
  type JsonObject,
  type StoredChartHint,
} from '@ycs/core';
import { readBytes } from '@ycs/host';
import { AppPaths, ensureDir, readJsonFile, safeChildPath, writeBytes, writeJsonFile } from './store.ts';
import type { NewProjectInput, ProjectOrigin } from './api.ts';
import { tx } from '@ycs/core';

export interface ProjectMeta {
  formatVersion: 1;
  id: string;
  createdAt: string;
  updatedAt: string;
  origin: ProjectOrigin;
  /** Entradas do pacote importado que não são referenciadas pelo preset, mas devem ser preservadas. */
  preservedEntries: string[];
  lastExport: { path: string; at: string; presetId: string; draft: boolean } | null;
  /** Dicas de charts recebidas com a campanha (arquivo .chart-sources.json). Opcional: projetos antigos não têm. */
  chartHints?: StoredChartHint[];
}

export interface ProjectSession {
  meta: ProjectMeta;
  doc: CareerPresetDoc;
  original: JsonObject;
  media: Map<string, Uint8Array>;
  history: CareerPresetDoc[];
  future: CareerPresetDoc[];
}

const HISTORY_LIMIT = 200;

export class ProjectStore {
  private sessions = new Map<string, ProjectSession>();
  constructor(private readonly paths: AppPaths) {}

  private dir(id: string) {
    return this.paths.projectDir(id);
  }

  async listIds(): Promise<string[]> {
    if (!existsSync(this.paths.projectsDir)) return [];
    const entries = await readdir(this.paths.projectsDir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && existsSync(join(this.paths.projectsDir, e.name, 'project.json'))).map((e) => e.name);
  }

  async get(id: string): Promise<ProjectSession> {
    const cached = this.sessions.get(id);
    if (cached) return cached;
    const dir = this.dir(id);
    const meta = await readJsonFile<ProjectMeta>(join(dir, 'project.json'));
    if (!meta) throw new Error(tx(`Projeto não encontrado: ${id}`, `Project not found: ${id}`));
    const doc = docFromJsonBytes(await readBytes(join(dir, 'preset.json')));
    const originalPath = join(dir, 'original.json');
    const original = existsSync(originalPath) ? docFromJsonBytes(await readBytes(originalPath)).raw : doc.raw;
    const media = new Map<string, Uint8Array>();
    const mediaDir = join(dir, 'media');
    if (existsSync(mediaDir)) {
      for (const e of await readdir(mediaDir, { recursive: true, withFileTypes: true })) {
        if (!e.isFile()) continue;
        const full = resolve(e.parentPath, e.name);
        const name = full.slice(resolve(mediaDir).length + 1).split(sep).join('/');
        media.set(name, await readBytes(full));
      }
    }
    const session: ProjectSession = { meta, doc, original, media, history: [], future: [] };
    this.sessions.set(id, session);
    return session;
  }

  private async persistNew(meta: ProjectMeta, doc: CareerPresetDoc, media: Map<string, Uint8Array>): Promise<ProjectSession> {
    const dir = this.dir(meta.id);
    await ensureDir(join(dir, 'media'));
    const bytes = serializeDoc(doc);
    await writeBytes(join(dir, 'original.json'), bytes);
    await writeBytes(join(dir, 'preset.json'), bytes);
    for (const [name, data] of media) {
      const p = safeChildPath(join(dir, 'media'), name);
      await ensureDir(resolve(p, '..'));
      await writeBytes(p, data);
    }
    await writeJsonFile(join(dir, 'project.json'), meta);
    const session: ProjectSession = { meta, doc: docFromJsonBytes(bytes), original: docFromJsonBytes(bytes).raw, media, history: [], future: [] };
    this.sessions.set(meta.id, session);
    return session;
  }

  private newMeta(origin: ProjectOrigin): ProjectMeta {
    const now = new Date().toISOString();
    return { formatVersion: 1, id: newGuid(), createdAt: now, updatedAt: now, origin, preservedEntries: [], lastExport: null };
  }

  async create(input: NewProjectInput): Promise<ProjectSession> {
    const doc = newCampaign({
      name: input.name,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.source !== undefined ? { source: input.source } : {}),
    });
    return this.persistNew(this.newMeta({ kind: 'new' }), doc, new Map());
  }

  /** Projeto novo a partir de um preset já montado (ex.: plano da IA). IDs do documento são mantidos. */
  async createFromDoc(doc: CareerPresetDoc, origin: ProjectOrigin): Promise<ProjectSession> {
    return this.persistNew(this.newMeta(origin), doc, new Map());
  }

  /** Importa um .preset/.json existente PRESERVANDO o Id da campanha e todos os IDs internos. */
  async importPreset(filePath: string): Promise<ProjectSession> {
    const bytes = await readBytes(filePath);
    const fileName = filePath.split(/[\\/]/).pop() ?? filePath;
    const pkg = readPresetFile(bytes, fileName);
    const media = new Map<string, Uint8Array>();
    for (const e of pkg.otherEntries) if (!e.isDirectory) media.set(e.name, extractEntry(e));
    const meta = this.newMeta({ kind: 'imported', fileName, sha256: createHash('sha256').update(bytes).digest('hex') });
    const referenced = new Set<string>();
    const bg = pkg.doc.raw['BackgroundImageName'];
    if (typeof bg === 'string') referenced.add(bg);
    for (const t of tiersOf(pkg.doc.raw)) if (typeof t['MediaFilename'] === 'string') referenced.add(t['MediaFilename']);
    if (pkg.container === 'json') {
      // Layout de carreira instalada (docs/DISCOVERY.md §4): mídias numa pasta irmã com o mesmo nome
      // do JSON, sem a extensão. Somente leitura; só arquivos referenciados pelo preset.
      const sibling = filePath.replace(/\.json$/i, '');
      for (const name of referenced) {
        try {
          const p = safeChildPath(sibling, name);
          if (existsSync(p)) media.set(name, await readBytes(p));
        } catch {
          /* nome inseguro ou ilegível: fica ausente e a validação acusa */
        }
      }
    }
    meta.preservedEntries = [...media.keys()].filter((n) => !referenced.has(n));
    return this.persistNew(meta, pkg.doc, media);
  }

  /** Cópia intencional com IDs novos (campanha, capítulos e músicas). */
  async duplicate(id: string, name: string): Promise<ProjectSession> {
    const src = await this.get(id);
    const doc = setCampaignFields(duplicateAsNewCampaign(src.doc), { Name: name, Title: name });
    const meta = this.newMeta({ kind: 'duplicated', fromProjectId: id });
    meta.preservedEntries = [...src.meta.preservedEntries];
    if (src.meta.chartHints?.length) {
      // Os Ids das músicas mudam na cópia (mesma ordem): as dicas acompanham pela posição.
      const before = allSongs(src.doc.raw).map((l) => String(l.song['Id'] ?? ''));
      const after = allSongs(doc.raw).map((l) => String(l.song['Id'] ?? ''));
      const map = new Map(before.length === after.length ? before.map((id, i) => [id, after[i]!] as const) : []);
      meta.chartHints = src.meta.chartHints.flatMap((h) => (map.has(h.hint.entryId) ? [{ ...h, hint: { ...h.hint, entryId: map.get(h.hint.entryId)! } }] : []));
    }
    return this.persistNew(meta, doc, new Map(src.media));
  }

  /** Aplica um novo documento como um passo de edição (com histórico) e salva. */
  async commit(session: ProjectSession, next: CareerPresetDoc): Promise<void> {
    session.history.push(session.doc);
    if (session.history.length > HISTORY_LIMIT) session.history.shift();
    session.future = [];
    session.doc = next;
    await this.save(session);
  }

  async undo(session: ProjectSession): Promise<void> {
    const prev = session.history.pop();
    if (!prev) return;
    session.future.push(session.doc);
    session.doc = prev;
    await this.save(session);
  }

  async redo(session: ProjectSession): Promise<void> {
    const next = session.future.pop();
    if (!next) return;
    session.history.push(session.doc);
    session.doc = next;
    await this.save(session);
  }

  async save(session: ProjectSession): Promise<void> {
    const dir = this.dir(session.meta.id);
    session.meta.updatedAt = new Date().toISOString();
    await writeBytes(join(dir, 'preset.json'), serializeDoc(session.doc));
    await writeJsonFile(join(dir, 'project.json'), session.meta);
  }

  async setMedia(session: ProjectSession, name: string, data: Uint8Array | null): Promise<void> {
    const p = safeChildPath(join(this.dir(session.meta.id), 'media'), name);
    if (data) {
      await ensureDir(resolve(p, '..'));
      await writeBytes(p, data);
      session.media.set(name, data);
    } else {
      await rm(p, { force: true });
      session.media.delete(name);
    }
  }

  mediaPath(id: string, name: string): string | null {
    const p = safeChildPath(join(this.dir(id), 'media'), name);
    return existsSync(p) ? p : null;
  }

  /** Remove só a pasta do projeto no Career Studio (nunca músicas, saves ou arquivos do YARG). */
  async delete(id: string): Promise<void> {
    const dir = resolve(this.dir(id));
    if (!dir.startsWith(resolve(this.paths.projectsDir) + sep)) throw new Error(tx('Caminho de projeto inválido.', 'Invalid project path.'));
    this.sessions.delete(id);
    await rm(dir, { recursive: true, force: true });
  }
}
