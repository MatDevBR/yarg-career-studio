/**
 * Game Careers: catálogo de templates (embutidos + do usuário), capas locais e a ponte entre
 * template → verificação da biblioteca → plano → criação pelo ProjectStore existente.
 *
 * Tudo é local: nenhum método daqui usa rede ou IA. As capas exibidas vêm de provedores locais
 * (CoverArtProvider; hoje, as imagens na pasta de dados). O SteamGridDB (coverSearch.ts) é só uma
 * FONTE DE BUSCA: o usuário escolhe uma capa, ela é baixada e gravada aqui por setCover, com um
 * arquivo de crédito ao lado; depois disso tudo funciona offline.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import {
  availabilityTotals,
  buildCampaignFromGameCareer,
  dlcAvailability,
  dlcPackOf,
  dlcTemplateTiers,
  careerOf,
  FRANCHISES,
  getLocale,
  instrumentLabel,
  isProvisionalKey,
  LibraryMatcher,
  localText,
  missingListText,
  omitReasonText,
  parseGameTemplate,
  planGameCareer,
  sniffMedia,
  TARGET_INSTRUMENTS,
  tx,
  type CareerPresetDoc,
  type ChartMapping,
  type ConfirmedReference,
  type GameCareerPlan,
  type GameTemplate,
  type TemplateSong,
  type LibrarySnapshot,
  type MissingRow,
  type SongChoice,
  type SongMatch,
  type TargetInstrument,
  type TemplateCareer,
  type TierRequirement,
} from '@ycs/core';
import { ensureDir, writeBytes, writeJsonFile } from '../store.ts';
import type { CatalogCheckDTO, CatalogDTO, CheckSongDTO, CoverCreditDTO, GameCareerInput, GameDetailDTO, GameDlcDTO, GameSummaryDTO, GameTierDTO, PlanPreviewDTO } from './catalogApi.ts';

/** Fonte de capas para exibição. Devolve o caminho de um arquivo local (PNG/JPEG) ou null. */
export interface CoverArtProvider {
  readonly id: string;
  coverPath(templateId: string): string | null;
}

const ART_EXT = ['png', 'jpg'] as const;
const TEMPLATE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Capas importadas pelo usuário, guardadas na pasta de dados do Career Studio. */
export class LocalCoverProvider implements CoverArtProvider {
  readonly id = 'local';
  constructor(readonly dir: string) {}
  coverPath(templateId: string): string | null {
    if (!TEMPLATE_ID_RE.test(templateId)) return null;
    for (const ext of ART_EXT) {
      const p = join(this.dir, `${templateId}.${ext}`);
      if (existsSync(p)) return p;
    }
    return null;
  }
}

interface Loaded {
  template: GameTemplate;
  file: string;
  origin: 'builtin' | 'user';
}

export interface CatalogHost {
  library: () => LibrarySnapshot | null;
  refs: () => ConfirmedReference[];
  mappings: () => ChartMapping[];
  createProject: (doc: CareerPresetDoc, origin: { templateId: string; revision: number; careerId: string; instrument: TargetInstrument; mode: 'faithful' | 'adapted'; gameTitle: string }) => Promise<string>;
  setBackground: (projectId: string, bytes: Uint8Array) => Promise<void>;
  coverUrl: (templateId: string, version: string) => string;
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...jsonFiles(p));
    else if (d.isFile() && d.name.toLowerCase().endsWith('.json')) out.push(p);
  }
  return out.sort();
}

export class CatalogService {
  private games = new Map<string, Loaded>();
  private invalid: CatalogDTO['invalid'] = [];
  readonly userDir: string;
  readonly artDir: string;
  private readonly providers: CoverArtProvider[];

  constructor(
    studioRoot: string,
    private readonly builtinDir: string | null,
    private readonly host: CatalogHost,
    extraProviders: CoverArtProvider[] = [],
  ) {
    this.userDir = join(studioRoot, 'catalog', 'games');
    this.artDir = join(studioRoot, 'catalog', 'art');
    this.providers = [new LocalCoverProvider(this.artDir), ...extraProviders];
  }

  /** Relê os templates. Um arquivo inválido é listado com o erro e não derruba o catálogo. */
  async load(): Promise<void> {
    const games = new Map<string, Loaded>();
    const invalid: CatalogDTO['invalid'] = [];
    const sources: { dir: string | null; origin: 'builtin' | 'user' }[] = [
      { dir: this.builtinDir, origin: 'builtin' },
      { dir: this.userDir, origin: 'user' },
    ];
    for (const { dir, origin } of sources) {
      if (!dir) continue;
      for (const file of jsonFiles(dir)) {
        const rel = relative(dir, file).replace(/\\/g, '/');
        let raw: unknown;
        try {
          raw = JSON.parse((await readFile(file, 'utf8')).replace(/^﻿/, ''));
        } catch (e) {
          invalid.push({ file: rel, origin, issues: [tx(`JSON inválido: ${(e as Error).message}`, `Invalid JSON: ${(e as Error).message}`)] });
          continue;
        }
        const r = parseGameTemplate(raw);
        if (!r.template) {
          invalid.push({ file: rel, origin, issues: r.issues.slice(0, 30).map((i) => `${i.path}: ${i.message}`) });
          continue;
        }
        if (games.has(r.template.id)) {
          invalid.push({ file: rel, origin, issues: [tx(`Já existe um template com o id "${r.template.id}".`, `A template with id "${r.template.id}" already exists.`)] });
          continue;
        }
        games.set(r.template.id, { template: r.template, file, origin });
      }
    }
    this.games = games;
    this.invalid = invalid;
  }

  /** Template e música (para montar a busca de charts dessa música). */
  templateSong(templateId: string, songId: string): { template: GameTemplate; song: TemplateSong } {
    const t = this.get(templateId).template;
    for (const c of t.careers) for (const tier of c.tiers) for (const s of tier.songs) if (s.id === songId) return { template: t, song: s };
    for (const p of t.dlc?.packs ?? []) for (const s of p.songs) if (s.id === songId) return { template: t, song: s };
    throw new Error(tx('Música não encontrada no template.', 'Song not found in the template.'));
  }

  private get(id: string): Loaded {
    const g = this.games.get(id);
    if (!g) throw new Error(tx(`Jogo não encontrado no catálogo: ${id}`, `Game not found in the catalog: ${id}`));
    return g;
  }

  coverPath(templateId: string): string | null {
    for (const p of this.providers) {
      const path = p.coverPath(templateId);
      if (path) return path;
    }
    return null;
  }

  /** Crédito gravado junto da capa (ex.: SteamGridDB). Arquivo ausente ou malformado = null. */
  coverCredit(templateId: string): CoverCreditDTO | null {
    if (!TEMPLATE_ID_RE.test(templateId) || !this.coverPath(templateId)) return null;
    const file = join(this.artDir, `${templateId}.json`);
    if (!existsSync(file)) return null;
    try {
      return parseCredit(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return null;
    }
  }

  private coverUrl(templateId: string): string | null {
    const p = this.coverPath(templateId);
    return p ? this.host.coverUrl(templateId, String(Math.round(statSync(p).mtimeMs))) : null;
  }

  // ------------------------------------------------------------ leitura

  private summary(l: Loaded): GameSummaryDTO {
    const t = l.template;
    const loc = getLocale();
    return {
      id: t.id,
      revision: t.revision,
      title: t.game.title,
      shortTitle: t.game.shortTitle,
      franchise: t.game.franchise,
      year: t.game.year,
      developer: t.game.developer,
      platforms: t.game.platforms,
      description: localText(t.game.description, loc),
      accent: t.art.accent,
      coverUrl: this.coverUrl(t.id),
      coverCredit: this.coverCredit(t.id),
      origin: l.origin,
      careers: t.careers.map((c) => ({
        id: c.id,
        label: localText(c.label, loc),
        instrument: c.instrument,
        platforms: c.platforms,
        unlock: c.unlock,
        structure: c.structure,
        note: c.note ? localText(c.note, loc) : null,
        tierCount: c.tiers.length,
        songCount: c.tiers.reduce((n, x) => n + x.songs.length, 0),
      })),
      dlcSongCount: (t.dlc?.packs ?? []).reduce((n, p) => n + p.songs.length, 0),
    };
  }

  list(): CatalogDTO {
    // Franquias conhecidas primeiro (na ordem de FRANCHISES), "other" por último; dentro delas, por ano.
    const rank = (f: string) => {
      if (f === 'other') return 1000;
      const i = FRANCHISES.findIndex((x) => x.id === f);
      return i === -1 ? 500 : i;
    };
    const games = [...this.games.values()]
      .map((g) => this.summary(g))
      .sort((a, b) => rank(a.franchise) - rank(b.franchise) || a.franchise.localeCompare(b.franchise) || a.year - b.year || a.title.localeCompare(b.title));
    return { games, invalid: this.invalid, userDir: this.userDir };
  }

  detail(id: string): GameDetailDTO {
    const l = this.get(id);
    const t = l.template;
    const loc = getLocale();
    const careerTiers: Record<string, GameTierDTO[]> = {};
    const songDTO = (s: TemplateSong) => ({ id: s.id, title: s.title, artist: s.artist, version: s.version, role: s.role, required: s.required, note: s.note ? localText(s.note, loc) : null });
    for (const c of t.careers) {
      careerTiers[c.id] = c.tiers.map((tier) => ({
        id: tier.id,
        name: tier.name,
        venue: tier.venue,
        isBonus: tier.isBonus,
        requirement: requirementText(tier.requirement, c),
        note: tier.note ? localText(tier.note, loc) : null,
        songs: tier.songs.map((s) => songDTO(s)),
      }));
    }
    let dlc: GameDlcDTO | null = null;
    if (t.dlc) {
      const packs = [...t.dlc.packs].map((p, i) => ({ p, i })).sort((a, b) => (a.p.released < b.p.released ? -1 : a.p.released > b.p.released ? 1 : a.i - b.i));
      dlc = {
        platforms: t.dlc.platforms,
        note: t.dlc.note ? localText(t.dlc.note, loc) : null,
        packs: packs.map(({ p }) => ({ id: p.id, name: p.name, released: p.released, year: Number(p.released.slice(0, 4)), songs: p.songs.map((s) => songDTO(s)) })),
        songCount: packs.reduce((n, x) => n + x.p.songs.length, 0),
      };
    }
    return {
      ...this.summary(l),
      platformReference: t.game.platformReference,
      coverHint: t.art.coverHint,
      adaptations: t.adaptations.map((a) => ({ id: a.id, original: localText(a.original, loc), adapted: localText(a.adapted, loc) })),
      unverified: t.unverified.map((u) => localText(u, loc)),
      sources: t.sources,
      careerTiers,
      dlc,
    };
  }

  // ------------------------------------------------------------ verificação da biblioteca

  private matcher(): LibraryMatcher | null {
    const lib = this.host.library();
    return lib ? new LibraryMatcher(lib, this.host.refs(), this.host.mappings()) : null;
  }

  /** Conferência da carreira e das DLCs do jogo (as DLCs entram como tiers à parte). */
  private matches(template: GameTemplate, career: TemplateCareer, instrument: TargetInstrument, matcher: LibraryMatcher | null): Map<string, SongMatch> {
    const all: TemplateCareer = { ...career, tiers: [...career.tiers, ...dlcTemplateTiers(template.dlc)] };
    if (matcher) return matcher.matchCareer(all, instrument);
    const out = new Map<string, SongMatch>();
    for (const t of all.tiers) for (const s of t.songs) out.set(s.id, { songId: s.id, status: 'missing', candidates: [], preselected: null });
    return out;
  }

  check(templateId: string, careerId: string, instrument: TargetInstrument): CatalogCheckDTO {
    assertInstrument(instrument);
    const t = this.get(templateId).template;
    const career = careerOf(t, careerId);
    const matcher = this.matcher();
    const matches = this.matches(t, career, instrument, matcher);
    const songCheck = (s: TemplateSong): CheckSongDTO => {
      const m = matches.get(s.id)!;
      return {
        id: s.id,
        title: s.title,
        artist: s.artist,
        version: s.version,
        role: s.role,
        required: s.required,
        status: m.status,
        preselected: m.preselected,
        candidates: m.candidates.slice(0, 12).map((c) => ({
          chartKey: c.chartKey,
          title: c.title,
          artist: c.artist,
          charter: c.charter,
          kind: c.kind,
          reasons: c.reasons,
          state: c.state,
          hasIdentity: c.identity !== null,
          fit: c.fit,
          pending: c.pending === true,
        })),
      };
    };
    let dlc: CatalogCheckDTO['dlc'] = null;
    if (t.dlc) {
      const packs = [...t.dlc.packs].map((p, i) => ({ p, i })).sort((a, b) => (a.p.released < b.p.released ? -1 : a.p.released > b.p.released ? 1 : a.i - b.i));
      dlc = {
        totals: dlcAvailability(t.dlc, matches)!,
        packs: packs.map(({ p }) => {
          const songs = p.songs.map(songCheck);
          return { id: p.id, name: p.name, isBonus: true, released: p.released, year: Number(p.released.slice(0, 4)), total: songs.length, found: songs.filter((s) => s.status === 'found').length, songs };
        }),
      };
    }
    return {
      dlc,
      templateId,
      careerId,
      instrument,
      libraryLoaded: matcher !== null,
      totals: availabilityTotals(career, matches),
      tiers: career.tiers.map((tier) => {
        const songs = tier.songs.map(songCheck);
        return { id: tier.id, name: tier.name, isBonus: tier.isBonus, total: songs.length, found: songs.filter((s) => s.status === 'found').length, songs };
      }),
    };
  }

  // ------------------------------------------------------------ plano e criação

  /** Recalcula tudo a partir da biblioteca atual: a interface só envia chaves de chart. */
  private plan(input: GameCareerInput): GameCareerPlan & { autoProbable: ReadonlySet<string> } {
    assertInstrument(input.instrument);
    if (input.mode !== 'faithful' && input.mode !== 'adapted') throw new Error(tx('Modo de criação inválido.', 'Invalid creation mode.'));
    const t = this.get(input.templateId).template;
    const career = careerOf(t, input.careerId);
    const matcher = this.matcher();
    const matches = this.matches(t, career, input.instrument, matcher);
    const choices = new Map<string, SongChoice | null>();
    /** Músicas cuja chart provável foi escolhida pelo app (o usuário não escolheu nada nelas). */
    const autoProbable = new Set<string>();
    for (const tier of [...career.tiers, ...dlcTemplateTiers(t.dlc)]) {
      for (const s of tier.songs) {
        const m = matches.get(s.id)!;
        const chosenByUser = Object.prototype.hasOwnProperty.call(input.choices, s.id);
        const key = chosenByUser ? input.choices[s.id] : m.preselected;
        if (!chosenByUser && key && m.status === 'probable') autoProbable.add(s.id);
        if (!key || !matcher) {
          choices.set(s.id, null);
          continue;
        }
        const listed = m.candidates.find((c) => c.chartKey === key);
        const entry = matcher.entry(key);
        if (!entry) {
          choices.set(s.id, null);
          continue;
        }
        const c = listed ?? matcher.candidate(entry, 'exact', [], input.instrument);
        choices.set(s.id, { chartKey: c.chartKey, title: c.title, artist: c.artist, identity: c.identity, fit: c.fit, kind: listed ? listed.kind : 'substitute', state: c.state });
      }
    }
    const skip = new Set(Array.isArray(input.skip) ? input.skip.filter((x) => typeof x === 'string') : []);
    const dlc = parseDlcInput(input.dlc, t);
    if (input.unlock !== undefined && input.unlock !== 'game' && input.unlock !== 'stars') throw new Error(tx('Regra de desbloqueio inválida.', 'Invalid unlock rule.'));
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: input.instrument, mode: input.mode, choices, skip, ...(dlc ? { dlc } : {}), ...(input.unlock ? { unlock: input.unlock } : {}), ...(input.name ? { name: String(input.name).slice(0, 120) } : {}) });
    return Object.assign(plan, { autoProbable });
  }

  preview(input: GameCareerInput): PlanPreviewDTO {
    const p = this.plan(input);
    const pending = p.tiers.reduce((n, t) => n + t.songs.filter((s) => isProvisionalKey(s.choice.chartKey)).length, 0);
    const pendingWarning = pending
      ? [tx(`${pending} música(s) acabaram de ser instaladas e o YARG ainda não as conhece. Antes de jogar, atualize as músicas no YARG.`, `${pending} song(s) were just installed and YARG does not know them yet. Before playing, refresh the songs in YARG.`)]
      : [];
    const auto = p.tiers.flatMap((t) => t.songs.filter((s) => p.autoProbable.has(s.song.id)).map((s) => `"${s.song.title}" → "${s.choice.title}" (${s.choice.artist})`));
    const autoWarning = auto.length
      ? [
          tx(
            `${auto.length} música(s) com correspondência provável foram escolhidas automaticamente; confira: ${auto.join('; ')}.`,
            `${auto.length} song(s) with a probable match were chosen automatically; please check: ${auto.join('; ')}.`,
          ),
        ]
      : [];
    return {
      name: p.name,
      canCreate: p.blockers.length === 0,
      blockers: p.blockers.map((b) => b.message),
      warnings: [...autoWarning, ...pendingWarning, ...p.warnings.map((w) => w.message)],
      changes: p.changes,
      omitted: p.omitted.map((o) => ({ tier: o.tierName, title: o.song.title, artist: o.song.artist, reason: omitReasonText(o.reason), required: o.song.required })),
      tiers: p.tiers.map((t) => ({ name: t.tier.name, isBonus: t.tier.isBonus, isDlc: t.isDlc === true, songs: t.songs.length, unlock: t.unlockText ?? tx('Liberado desde o início', 'Unlocked from the start') })),
      songCount: p.tiers.reduce((n, t) => n + t.songs.length, 0),
      dlc: p.dlc,
      unlockMode: p.unlockMode,
    };
  }

  /** Cria um projeto NOVO (o template nunca é alterado) e devolve o id. */
  async create(input: GameCareerInput): Promise<string> {
    const p = this.plan(input);
    const doc = buildCampaignFromGameCareer(p);
    const id = await this.host.createProject(doc, {
      templateId: p.template.id,
      revision: p.template.revision,
      careerId: p.career.id,
      instrument: p.instrument,
      mode: p.mode,
      gameTitle: p.template.game.title,
    });
    const cover = this.coverPath(p.template.id);
    if (cover) {
      try {
        await this.host.setBackground(id, await readFile(cover));
      } catch {
        /* capa ilegível: a campanha funciona sem ela */
      }
    }
    return id;
  }

  /** Lista das músicas que faltam (ausentes, prováveis não confirmadas, sem identidade…). */
  missingList(input: GameCareerInput, format: 'txt' | 'csv'): { text: string; count: number; suggestedName: string } {
    const p = this.plan({ ...input, mode: 'adapted' });
    const packOf = dlcPackOf(p.template.dlc);
    const rows: MissingRow[] = [...p.omitted, ...p.dlcOmitted]
      .filter((o) => o.reason !== 'skipped' && o.reason !== 'duplicate')
      .map((o) => {
        const pack = p.dlcOmitted.includes(o) ? packOf.get(o.song.id) : undefined;
        return { tier: o.tierName, artist: o.song.artist, title: o.song.title, version: pack ? `DLC: ${pack.name}` : o.song.version, role: pack ? 'dlc' : o.song.role, required: o.song.required, reason: omitReasonText(o.reason) };
      });
    const title = p.template.game.title;
    const suffix = input.instrument !== 'any' ? ` (${instrumentLabel(input.instrument)})` : '';
    return {
      text: missingListText(title + suffix, rows, format),
      count: rows.length,
      suggestedName: `${p.template.id}-${tx('faltando', 'missing')}.${format}`,
    };
  }

  // ------------------------------------------------------------ capas

  /** Grava a capa. Com credit, guarda o crédito ao lado; sem ele (importação manual), apaga o antigo. */
  async setCover(templateId: string, bytes: Uint8Array, credit: CoverCreditDTO | null = null): Promise<void> {
    this.get(templateId);
    const info = sniffMedia(bytes);
    if (info.kind !== 'png' && info.kind !== 'jpeg') throw new Error(tx('A capa precisa ser PNG ou JPEG.', 'The cover must be PNG or JPEG.'));
    if (bytes.length > 20 * 1024 * 1024) throw new Error(tx('Imagem grande demais (máx. 20 MB).', 'Image too large (max. 20 MB).'));
    await ensureDir(this.artDir);
    const ext = info.kind === 'png' ? 'png' : 'jpg';
    await writeBytes(join(this.artDir, `${templateId}.${ext}`), bytes);
    for (const other of ART_EXT) if (other !== ext) await rm(join(this.artDir, `${templateId}.${other}`), { force: true });
    const creditFile = join(this.artDir, `${templateId}.json`);
    if (credit) await writeJsonFile(creditFile, credit);
    else await rm(creditFile, { force: true });
  }

  async removeCover(templateId: string): Promise<void> {
    if (!TEMPLATE_ID_RE.test(templateId)) return;
    for (const ext of [...ART_EXT, 'json']) await rm(join(this.artDir, `${templateId}.${ext}`), { force: true });
  }

  /** Lança se o id não estiver no catálogo. */
  assertGame(templateId: string): void {
    this.get(templateId);
  }
}

function parseCredit(v: unknown): CoverCreditDTO | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o['source'] !== 'steamgriddb') return null;
  const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : null);
  const text = (x: unknown) => (typeof x === 'string' ? x.slice(0, 300) : null);
  const gameId = int(o['sgdbGameId']);
  const gridId = int(o['gridId']);
  const url = text(o['url']);
  if (gameId === null || gridId === null || !url || !url.startsWith('https://')) return null;
  return {
    source: 'steamgriddb',
    sgdbGameId: gameId,
    sgdbGameName: text(o['sgdbGameName']) ?? '',
    gridId,
    author: text(o['author']),
    url,
    appliedAt: text(o['appliedAt']) ?? '',
    ...(o['auto'] === true ? { auto: true, exactMatch: o['exactMatch'] === true } : {}),
  };
}

/** Valida as escolhas de DLC vindas da interface: só pacotes do template e regra conhecida. */
function parseDlcInput(v: GameCareerInput['dlc'], t: GameTemplate): { packIds: Set<string>; unlock: 'start' | 'after-main' } | null {
  if (!v || !t.dlc) return null;
  if (v.unlock !== 'start' && v.unlock !== 'after-main') throw new Error(tx('Regra de desbloqueio da DLC inválida.', 'Invalid DLC unlock rule.'));
  const known = new Set(t.dlc.packs.map((p) => p.id));
  const packIds = new Set((Array.isArray(v.packIds) ? v.packIds : []).filter((x): x is string => typeof x === 'string' && known.has(x)));
  return packIds.size > 0 ? { packIds, unlock: v.unlock } : null;
}

function assertInstrument(i: unknown): asserts i is TargetInstrument {
  if (!(TARGET_INSTRUMENTS as readonly unknown[]).includes(i)) throw new Error(tx('Instrumento inválido.', 'Invalid instrument.'));
}

/** Requisito original em texto (para a tela do jogo, antes de qualquer adaptação). */
export function requirementText(r: TierRequirement, career: TemplateCareer): string {
  switch (r.kind) {
    case 'start':
      return tx('Liberado desde o início', 'Unlocked from the start');
    case 'previous-tier':
      return r.complete === 'all' ? tx('Concluir todas as músicas do tier anterior', 'Complete every song of the previous tier') : tx(`Concluir ${r.complete} músicas do tier anterior`, `Complete ${r.complete} songs of the previous tier`);
    case 'all-main':
      return tx('Concluir a carreira', 'Finish the career');
    case 'stars-per-song':
      return tx(`Média de ${r.value} estrelas por música anterior`, `Average of ${r.value} stars per earlier song`);
    case 'stars':
      return tx(`${r.value} estrelas`, `${r.value} stars`);
  }
  return career.unlock;
}
