/** Constrói os DTOs enviados à interface a partir do estado do main. */
import {
  analyzeProgression,
  decodeChartsAvailable,
  DEFAULT_PROFILE,
  diffPresets,
  exportReadiness,
  installedCareerFileName,
  isJsonObject,
  knownSources,
  normalizeForSearch,
  packageFromParts,
  proposeSourceFixes,
  resolveCampaign,
  resolveChart,
  songsOf,
  str,
  suggestUnlockCriteria,
  tiersOf,
  validatePreset,
  allSongs,
  activeHints,
  hintSongsOf,
  isPendingResolution,
  type ChartMapping,
  type PresetPackage,
  type ConfirmedReference,
  type EntryResolution,
  type LibrarySnapshot,
  type SongIdentity,
} from '@ycs/core';
import type { ProjectSession } from './projectStore.ts';
import type { IdentityOption, LibraryChartDTO, LibraryDTO, ProjectStatus, ProjectSummary, ProjectVM, ReferenceDTO, ScanInfoDTO, SongDTO, TierDTO } from './api.ts';
import { tx } from '@ycs/core';

const PENDING_REASON = () =>
  tx(
    'Instalada pelo Career Studio: atualize as músicas no YARG antes de jogar. Quando o songs.json novo for salvo por cima do acompanhado, o app o recarrega sozinho.',
    'Installed by Career Studio: refresh the songs in YARG before playing. When the new songs.json is saved over the tracked one, the app reloads it by itself.',
  );

export interface VMContext {
  scan: ScanInfoDTO;
  library: LibrarySnapshot | null;
  libraryMeta: { fileName: string; importedAt: string; sha256: string; sourcePath?: string } | null;
  refs: ConfirmedReference[];
  references: ReferenceDTO[];
  mappings: ChartMapping[];
  mediaUrl: (projectId: string, name: string, version: string) => string;
}

/**
 * Validação + resolução + prontidão para exportar. A Revisão, o diálogo de exportação e a
 * exportação real usam esta mesma função, com o mesmo contexto, para nunca discordarem.
 */
export function analyzePackage(pkg: PresetPackage, ctx: Pick<VMContext, 'library' | 'refs'>, options: { allowDraft?: boolean } = {}) {
  const report = validatePreset(pkg);
  const resolutions = resolveCampaign(pkg.doc, ctx.library, ctx.refs);
  const readiness = exportReadiness(report, ctx.library ? resolutions : null, options);
  return { report, resolutions, readiness };
}

function analyze(session: ProjectSession, ctx: VMContext) {
  return analyzePackage(packageFromParts(session.doc, session.media), ctx);
}

function statusOf(report: ReturnType<typeof validatePreset>, resolutions: EntryResolution[]): ProjectStatus {
  return {
    errors: report.errorCount,
    warnings: report.warningCount,
    pending: resolutions.filter((r) => r.state === 'unresolved' || r.state === 'ambiguous').length,
    unverified: resolutions.filter((r) => r.state === 'manual-unverified').length,
  };
}

export function buildSummary(session: ProjectSession, ctx: VMContext, analysis = analyze(session, ctx)): ProjectSummary {
  const raw = session.doc.raw;
  const prog = analyzeProgression(raw);
  const bg = str(raw, 'BackgroundImageName');
  const name = str(raw, 'Name') ?? '';
  const id = str(raw, 'Id') ?? '';
  return {
    id: session.meta.id,
    name,
    title: str(raw, 'Title') ?? name,
    description: str(raw, 'Description') ?? '',
    presetId: id,
    tierCount: tiersOf(raw).length,
    songCount: prog.totalSongs,
    nominalStars: prog.totalNominalStars,
    backgroundUrl: bg && session.media.has(bg) ? ctx.mediaUrl(session.meta.id, bg, session.meta.updatedAt) : null,
    createdAt: session.meta.createdAt,
    updatedAt: session.meta.updatedAt,
    origin: session.meta.origin,
    status: statusOf(analysis.report, analysis.resolutions),
    lastExport: session.meta.lastExport,
    installFileName: installedCareerFileName(name, id),
    sharedPresetIdWith: [],
  };
}

export function buildProjectVM(session: ProjectSession, ctx: VMContext): ProjectVM {
  const analysis = analyze(session, ctx);
  const raw = session.doc.raw;
  const prog = analyzeProgression(raw);
  const byEntry = new Map(analysis.resolutions.map((r) => [r.songEntryId, r]));
  const hints = activeHints(session.meta.chartHints, hintSongsOf(raw));

  const tiers: TierDTO[] = tiersOf(raw).map((t, index) => {
    const p = prog.tiers[index]!;
    const songs: SongDTO[] = songsOf(t).map((s, si) => {
      const entryId = String(s['Id'] ?? '');
      const r = byEntry.get(entryId);
      const tuple = isJsonObject(s['SongTuple']) ? s['SongTuple'] : null;
      const pending = !!r && isPendingResolution(r);
      return {
        entryId,
        index: si,
        title: r?.label ?? String(s['Description'] ?? ''),
        identifier: str(s, 'Identifier'),
        artist: tuple ? (typeof tuple['Artist'] === 'string' ? tuple['Artist'] : null) : null,
        source: tuple ? (typeof tuple['Source'] === 'string' ? tuple['Source'] : null) : null,
        charter: tuple ? (typeof tuple['Charter'] === 'string' ? tuple['Charter'] : null) : null,
        shortName: str(s, 'ShortName'),
        description: str(s, 'Description'),
        state: r?.state ?? 'unresolved',
        reasons: pending ? [...(r?.reasons ?? []), PENDING_REASON()] : (r?.reasons ?? []),
        libraryKeys: r?.libraryMatches.map((e) => e.key) ?? [],
        pending,
        sharedHint: hintView(hints.get(entryId)),
      };
    });
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    return {
      id: String(t['Id'] ?? ''),
      index,
      name: str(t, 'Name') ?? '',
      description: str(t, 'Description'),
      customUnlockText: str(t, 'CustomUnlockText'),
      completionBonusText: str(t, 'CompletionBonusText'),
      venueSize: str(t, 'VenueSize'),
      unlockType: str(t, 'UnlockType'),
      unlockCriteria: num(t['UnlockCriteria']),
      completionMode: str(t, 'CompletionMode'),
      isBonus: t['IsBonus'] === true,
      completionBonus: str(t, 'CompletionBonus'),
      backgroundImage: str(t, 'BackgroundImage'),
      mediaFilename: str(t, 'MediaFilename'),
      venueHint: str(t, 'VenueHint'),
      songs,
      unlockStep: p.unlockStep,
      availableAtUnlock: p.availableAtUnlock,
      requiredRatio: p.requiredRatio,
    };
  });

  const fixResult = proposeSourceFixes(session.doc, ctx.refs);
  const fixes = fixResult.proposals.map((p) => ({
    songEntryId: p.songEntryId,
    label: p.label,
    from: p.from,
    to: p.to,
    reference: p.reference.provenance.kind === 'local-scan' ? tx('pasta de músicas', 'songs folder') : (p.reference.provenance.file ?? p.reference.provenance.kind),
  }));

  return {
    summary: buildSummary(session, ctx, analysis),
    campaign: {
      title: str(raw, 'Title'),
      name: str(raw, 'Name'),
      description: str(raw, 'Description'),
      source: str(raw, 'Source'),
      backgroundImageName: str(raw, 'BackgroundImageName'),
    },
    tiers,
    progression: { totalSongs: prog.totalSongs, totalNominalStars: prog.totalNominalStars, allReachable: prog.allReachable },
    issues: analysis.report.issues,
    readiness: analysis.readiness,
    changes: diffPresets(session.original, raw).slice(0, 500),
    sourceFixes: fixes,
    sourceConflicts: fixResult.conflicts,
    canUndo: session.history.length > 0,
    canRedo: session.future.length > 0,
    enums: {
      CompletionMode: [...DEFAULT_PROFILE.enums.CompletionMode],
      UnlockType: [...DEFAULT_PROFILE.enums.UnlockType],
      CompletionBonus: [...DEFAULT_PROFILE.enums.CompletionBonus],
      VenueSize: [...DEFAULT_PROFILE.enums.VenueSize],
    },
    profileLabel: DEFAULT_PROFILE.label,
    libraryLoaded: ctx.library !== null,
    criteriaSuggestions: Object.fromEntries(
      [3, 3.5, 4, 4.5].map((k) => [String(k), suggestUnlockCriteria(raw, k).map((s) => s.suggested)]),
    ),
    chartHints: hints.size,
  };
}

const hintView = (h: { title: string; artist: string; charter: string | null } | undefined) => (h ? { title: h.title, artist: h.artist, charter: h.charter } : null);

function identityLabel(identity: SongIdentity): string {
  switch (identity.Identifier) {
    case 'SongTuple':
      return `SongTuple · Source "${identity.SongTuple.Source}"`;
    case 'ShortName':
      return `ShortName ${identity.ShortName}`;
    case 'SongHash':
      return `SongHash ${identity.SongHash.slice(0, 8)}…`;
    case 'SongId':
      return `SongId ${identity.SongId}`;
  }
}

export function buildLibraryVM(ctx: VMContext): LibraryDTO {
  const lib = ctx.library;
  const charts: LibraryChartDTO[] = (lib?.entries ?? []).map((e) => {
    const r = resolveChart(e, ctx.refs, ctx.mappings);
    const options: IdentityOption[] =
      r.state === 'ambiguous'
        ? r.references.map((ref) => ({
            label: identityLabel(ref.identity),
            identity: ref.identity,
            provenance: ref.provenance.file ?? ref.provenance.kind,
          }))
        : [];
    return {
      key: e.key,
      name: e.name,
      artist: e.artist,
      album: e.album,
      playlist: e.playlist,
      genre: e.genre,
      charter: e.charter,
      year: e.year,
      lengthMs: e.songLengthMs,
      conId: e.conId,
      instruments: decodeChartsAvailable(e.chartsAvailable)?.map((i) => ({ instrument: i.instrument, difficulties: i.difficulties })) ?? null,
      search: [e.search.name, e.search.artist, e.search.album, e.search.charter, normalizeForSearch(e.genre), normalizeForSearch(e.playlist)].join(' | '),
      state: r.state,
      identity: r.identity,
      reasons: r.reasons,
      options,
    };
  });
  return {
    loaded: lib !== null,
    fileName: ctx.libraryMeta?.fileName ?? null,
    importedAt: ctx.libraryMeta?.importedAt ?? null,
    sha256: ctx.libraryMeta?.sha256 ?? null,
    sourcePath: ctx.libraryMeta?.sourcePath ?? null,
    autoSync: !!ctx.libraryMeta?.sourcePath,
    stats: lib
      ? {
          entries: lib.stats.entries,
          distinctArtistTitle: lib.stats.distinctArtistTitle,
          distinctArtists: lib.stats.distinctArtists,
          withConId: lib.stats.withConId,
          duplicateGroups: lib.stats.duplicateGroups.length,
        }
      : null,
    charts,
    knownSources: knownSources(ctx.refs.filter((r) => r.provenance.kind !== 'local-scan')),
    references: ctx.references,
    scan: ctx.scan,
  };
}

export function countSongs(session: ProjectSession): number {
  return allSongs(session.doc.raw).length;
}
