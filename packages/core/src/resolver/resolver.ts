/**
 * Resolução de charts — identificação DETERMINÍSTICA, separada de sugestões.
 *
 * Regras do YARG @ 6eeb988a (CareerSong.FindSongByTuple):
 *  - Source: comparação frouxa (SortString → minúsculas, sem acentos).
 *  - Artist/Title/Charter: igualdade exata, ordinal, case-sensitive.
 *  - ShortName: `song_id` do DTA, exato. conID do export ≠ ShortName.
 * O songs.json não tem Source: ele só pode vir de referências confirmadas (presets produzidos
 * pelo editor do YARG / validados in-game) ou de entrada manual, marcada como não verificada.
 * Nunca derivar Source de Playlist, charter ou conID; nunca corrigir globalmente por autor.
 */
import { isJsonObject, type JsonObject } from '../json/jsonText.ts';
import { identityOf, type SongIdentity } from '../career/ops.ts';
import { allSongs, songDisplayName, str, type CareerPresetDoc } from '../preset/doc.ts';
import { ZERO_SONG_HASH } from '../compat/builds.ts';
import type { LibraryEntry, LibrarySnapshot } from '../library/songsJson.ts';
import type { SongTupleValue } from '../preset/ids.ts';
import { tx } from '../i18n.ts';

export type ProvenanceKind =
  /** Preset produzido/selecionado no editor do YARG. */
  | 'yarg-editor-export'
  /** Usuário confirmou que a referência funciona in-game. */
  | 'user-confirmed-in-game'
  /** Calculado pelo scanner de pastas locais com as regras do YARG.Core. */
  | 'local-scan'
  /** Digitado/escolhido manualmente, sem verificação. */
  | 'user-manual';

export interface Provenance {
  kind: ProvenanceKind;
  file?: string;
  sha256?: string;
  campaignId?: string;
  build?: string;
  note?: string;
}

export interface ConfirmedReference {
  identity: SongIdentity;
  description: string | null;
  provenance: Provenance;
  /**
   * Textos como aparecem no songs.json, quando diferem dos usados pelo jogo
   * (ex.: Charter com tag de cor reescrita pelo YARG e removida no export).
   */
  exportMatch?: { artist: string; title: string; charter: string };
}

/** Mapeamento confirmado pelo usuário entre um chart da biblioteca e uma identidade. */
export interface ChartMapping {
  chartKey: string;
  identity: SongIdentity;
  provenance: Provenance;
}

export type ResolutionState = 'resolved' | 'ambiguous' | 'unresolved' | 'manual-unverified';

export const sameSource = (a: string, b: string) => a.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase() ===
  b.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Artist/Title/Charter exatos (como o YARG); Source frouxa. */
export function tuplesMatchInGame(a: SongTupleValue, b: SongTupleValue): boolean {
  return a.Artist === b.Artist && a.Title === b.Title && a.Charter === b.Charter && sameSource(a.Source, b.Source);
}

export function identitiesEqual(a: SongIdentity, b: SongIdentity): boolean {
  if (a.Identifier !== b.Identifier) return false;
  switch (a.Identifier) {
    case 'SongTuple':
      return tuplesMatchInGame(a.SongTuple, (b as typeof a).SongTuple);
    case 'ShortName':
      return a.ShortName === (b as typeof a).ShortName;
    case 'SongHash':
      return a.SongHash.toUpperCase() === (b as typeof a).SongHash.toUpperCase();
    case 'SongId':
      return a.SongId.toLowerCase() === (b as typeof a).SongId.toLowerCase();
  }
}

/** Extrai referências utilizáveis (identidades completas; hash zero é ignorado). */
export function extractReferences(doc: CareerPresetDoc, provenance: Provenance): ConfirmedReference[] {
  const out: ConfirmedReference[] = [];
  for (const { song } of allSongs(doc.raw)) {
    const identity = identityOf(song);
    if (!identity) continue;
    if (identity.Identifier === 'SongTuple' && Object.values(identity.SongTuple).some((v) => v.length === 0)) continue;
    if (identity.Identifier === 'SongHash' && identity.SongHash === ZERO_SONG_HASH) continue;
    out.push({ identity, description: str(song, 'Description'), provenance: { ...provenance, campaignId: provenance.campaignId ?? str(doc.raw, 'Id') ?? undefined } });
  }
  return out;
}

function libraryMatchesTuple(entry: LibraryEntry, t: SongTupleValue): boolean {
  return entry.artist === t.Artist && entry.name === t.Title && entry.charter === t.Charter;
}

// ------------------------------------------------------------------ lado da biblioteca

export interface ChartResolution {
  entry: LibraryEntry;
  state: ResolutionState;
  identity: SongIdentity | null;
  /** Referências que sustentam (ou conflitam com) a resolução. */
  references: ConfirmedReference[];
  reasons: string[];
}

/**
 * Força da evidência: o que o próprio YARG validou (editor/jogo) vale mais que o cálculo a
 * partir das pastas locais, que vale mais que a digitação manual.
 */
export const PROVENANCE_RANK: Record<ProvenanceKind, number> = {
  'yarg-editor-export': 3,
  'user-confirmed-in-game': 3,
  'local-scan': 2,
  'user-manual': 1,
};

export const PROVENANCE_LABEL: Record<ProvenanceKind, string> = {
  get 'yarg-editor-export'() {
    return tx('exportado pelo editor do YARG', 'exported by the YARG editor');
  },
  get 'user-confirmed-in-game'() {
    return tx('confirmado no jogo', 'confirmed in game');
  },
  get 'local-scan'() {
    return tx('calculado da pasta de músicas', 'computed from the songs folder');
  },
  'user-manual': 'informado manualmente',
};

const sourceOf = (r: ConfirmedReference) => (r.identity as { SongTuple: SongTupleValue }).SongTuple.Source;

/** O chart da biblioteca corresponde à referência? Usa os textos do export quando diferem dos do jogo. */
export function referenceMatchesEntry(entry: LibraryEntry, ref: ConfirmedReference): boolean {
  if (ref.identity.Identifier !== 'SongTuple') return false;
  const m = ref.exportMatch;
  if (m) return entry.artist === m.artist && entry.name === m.title && entry.charter === m.charter;
  return libraryMatchesTuple(entry, ref.identity.SongTuple);
}

/** Identidades distintas, ordenadas da evidência mais forte para a mais fraca. */
function rankDistinct(refs: readonly ConfirmedReference[]): { ref: ConfirmedReference; rank: number }[] {
  const out: { ref: ConfirmedReference; rank: number }[] = [];
  for (const r of refs) {
    const rank = PROVENANCE_RANK[r.provenance.kind];
    const same = out.find((d) => identitiesEqual(d.ref.identity, r.identity));
    if (!same) out.push({ ref: r, rank });
    else if (rank > same.rank) Object.assign(same, { ref: r, rank });
  }
  return out.sort((a, b) => b.rank - a.rank);
}

/** Qual identidade usar para um chart da biblioteca, se houver evidência. */
export function resolveChart(entry: LibraryEntry, refs: readonly ConfirmedReference[], mappings: readonly ChartMapping[] = []): ChartResolution {
  const mapping = mappings.find((m) => m.chartKey === entry.key);
  const tupleRefs = refs.filter((r) => referenceMatchesEntry(entry, r));
  const ranked = rankDistinct(tupleRefs);
  if (mapping && !(ranked[0] && ranked[0].rank > PROVENANCE_RANK[mapping.provenance.kind])) {
    const state: ResolutionState = mapping.provenance.kind === 'user-manual' ? 'manual-unverified' : 'resolved';
    return { entry, state, identity: mapping.identity, references: [], reasons: [`Mapeamento salvo (${PROVENANCE_LABEL[mapping.provenance.kind]}).`] };
  }
  if (ranked.length > 0) {
    const top = ranked.filter((d) => d.rank === ranked[0]!.rank);
    if (top.length > 1) {
      const sources = top.map((d) => sourceOf(d.ref)).join(', ');
      return { entry, state: 'ambiguous', identity: null, references: tupleRefs, reasons: [tx(`Evidências de mesmo peso divergem na Source (${sources}). Escolha explícita necessária.`, `Evidence of equal weight disagrees on the Source (${sources}). An explicit choice is required.`)] };
    }
    const best = top[0]!;
    const reasons = [`Source "${sourceOf(best.ref)}" — ${PROVENANCE_LABEL[best.ref.provenance.kind]}.`];
    for (const other of ranked.slice(1)) {
      reasons.push(tx(`⚠ Divergência: ${PROVENANCE_LABEL[other.ref.provenance.kind]} indica "${sourceOf(other.ref)}".`, `⚠ Mismatch: ${PROVENANCE_LABEL[other.ref.provenance.kind]} says "${sourceOf(other.ref)}".`));
    }
    return { entry, state: 'resolved', identity: best.ref.identity, references: tupleRefs, reasons };
  }
  const weak = refs.filter((r) => r.identity.Identifier === 'ShortName' && r.description === entry.name);
  if (weak.length > 0) {
    return {
      entry,
      state: 'ambiguous',
      identity: null,
      references: weak,
      reasons: [tx('Há ShortName confirmado para uma música com o mesmo título, mas o songs.json não contém song_id: confirme manualmente.', 'There is a confirmed ShortName for a song with the same title, but songs.json has no song_id: confirm it manually.')],
    };
  }
  return { entry, state: 'unresolved', identity: null, references: [], reasons: [tx('Source desconhecida: o songs.json não contém Source. Use uma referência do editor do YARG ou informe manualmente.', 'Unknown Source: songs.json does not contain Source. Use a reference from the YARG editor or enter it manually.')] };
}

/**
 * Monta uma identidade a partir de um chart da biblioteca e de uma Source informada pelo usuário.
 * Os textos de Artist/Title/Charter vêm EXATAMENTE do export (sem normalização).
 */
export function manualTupleIdentity(entry: LibraryEntry, source: string): SongIdentity {
  if (!entry.charter) throw new Error(tx('Chart sem Charter no songs.json: não é possível montar SongTuple.', 'Chart without Charter in songs.json: cannot build a SongTuple.'));
  if (source.trim().length === 0) throw new Error('Source vazia.');
  return { Identifier: 'SongTuple', SongTuple: { Artist: entry.artist, Title: entry.name, Source: source, Charter: entry.charter } };
}

// ------------------------------------------------------------------ lado da campanha

export interface EntryResolution {
  songEntryId: string;
  tierId: string | null;
  tierIndex: number;
  songIndex: number;
  label: string;
  identifier: string | null;
  state: ResolutionState;
  libraryMatches: LibraryEntry[];
  reference: ConfirmedReference | null;
  reasons: string[];
}

export function resolveCampaign(doc: CareerPresetDoc, library: LibrarySnapshot | null, refs: readonly ConfirmedReference[]): EntryResolution[] {
  return allSongs(doc.raw).map(({ song, tier, tierIndex, songIndex }) => resolveEntry(song, tier, tierIndex, songIndex, library, refs));
}

function resolveEntry(
  song: JsonObject,
  tier: JsonObject,
  tierIndex: number,
  songIndex: number,
  library: LibrarySnapshot | null,
  refs: readonly ConfirmedReference[],
): EntryResolution {
  const base = {
    songEntryId: String(song['Id'] ?? ''),
    tierId: str(tier, 'Id'),
    tierIndex,
    songIndex,
    label: songDisplayName(song),
    identifier: str(song, 'Identifier'),
  };
  const identity = identityOf(song);
  const reasons: string[] = [];
  if (!identity) {
    const t = song['SongTuple'];
    const why = isJsonObject(t) ? tx('SongTuple incompleta.', 'Incomplete SongTuple.') : tx('Identificação ausente ou inválida.', 'Missing or invalid identification.');
    return { ...base, state: 'unresolved', libraryMatches: [], reference: null, reasons: [why] };
  }
  const reference = refs.find((r) => identitiesEqual(r.identity, identity)) ?? null;

  if (identity.Identifier === 'SongTuple') {
    const t = identity.SongTuple;
    if (Object.values(t).some((v) => v.length === 0)) {
      return { ...base, state: 'unresolved', libraryMatches: [], reference: null, reasons: [tx('SongTuple com campo vazio: o YARG não resolve.', 'SongTuple with an empty field: YARG cannot resolve it.')] };
    }
    // Evidências para o MESMO chart (textos do jogo), separadas em "mesma Source" e "outra Source".
    const sameChart = refs.filter(
      (r) => r.identity.Identifier === 'SongTuple' && r.identity.SongTuple.Artist === t.Artist && r.identity.SongTuple.Title === t.Title && r.identity.SongTuple.Charter === t.Charter,
    );
    const matched = rankDistinct(sameChart.filter((r) => identitiesEqual(r.identity, identity)))[0] ?? null;
    const others = rankDistinct(sameChart.filter((r) => !identitiesEqual(r.identity, identity)));
    const exportKeys = new Set(sameChart.filter((r) => r.exportMatch).map((r) => `${r.exportMatch!.artist}\u0000${r.exportMatch!.title}\u0000${r.exportMatch!.charter}`));
    const libraryMatches = library
      ? library.entries.filter((e) => libraryMatchesTuple(e, t) || exportKeys.has(`${e.artist}\u0000${e.name}\u0000${e.charter}`))
      : [];
    const bestRef = matched?.ref ?? null;
    if (library && libraryMatches.length === 0) {
      reasons.push(tx('Nenhum chart da biblioteca tem Artist/Title/Charter exatamente iguais.', 'No chart in the library has exactly the same Artist/Title/Charter.'));
      return { ...base, state: 'unresolved', libraryMatches, reference: bestRef, reasons };
    }
    if (libraryMatches.length > 1) {
      reasons.push(tx(`${libraryMatches.length} charts com Artist/Title/Charter idênticos; o YARG usaria o primeiro encontrado.`, `${libraryMatches.length} charts with identical Artist/Title/Charter; YARG would use the first one found.`));
      return { ...base, state: 'ambiguous', libraryMatches, reference: bestRef, reasons };
    }
    const divergences = others.map((o) => tx(`⚠ ${PROVENANCE_LABEL[o.ref.provenance.kind]} indica Source "${sourceOf(o.ref)}".`, `⚠ ${PROVENANCE_LABEL[o.ref.provenance.kind]} says Source "${sourceOf(o.ref)}".`));
    if (matched) {
      reasons.push(`Source "${t.Source}" — ${PROVENANCE_LABEL[matched.ref.provenance.kind]}.`, ...divergences);
      const stronger = others[0] && others[0].rank > matched.rank;
      return { ...base, state: stronger ? 'ambiguous' : 'resolved', libraryMatches, reference: matched.ref, reasons };
    }
    if (others.length > 0) {
      reasons.push(tx(`A Source "${t.Source}" não bate com as evidências; o YARG provavelmente não reconhece esta música.`, `The Source "${t.Source}" does not match the evidence; YARG probably won't recognize this song.`), ...divergences);
      return { ...base, state: 'unresolved', libraryMatches, reference: null, reasons };
    }
    reasons.push(tx('Chart encontrado, mas a Source não pode ser verificada (sem referência nem leitura da pasta de músicas).', 'Chart found, but the Source cannot be verified (no reference and no songs folder scan).'));
    return { ...base, state: 'manual-unverified', libraryMatches, reference: null, reasons };
  }

  if (identity.Identifier === 'ShortName') {
    const libraryMatches = library ? library.entries.filter((e) => e.name === base.label || e.name === str(song, 'Description')) : [];
    if (reference) {
      return { ...base, state: 'resolved', libraryMatches, reference, reasons: [tx('ShortName confirmado por referência.', 'ShortName confirmed by a reference.')] };
    }
    return { ...base, state: 'manual-unverified', libraryMatches, reference, reasons: [tx('ShortName não verificável pelo songs.json (não contém song_id).', 'ShortName cannot be verified with songs.json (it has no song_id).')] };
  }

  if (identity.Identifier === 'SongHash' && identity.SongHash === ZERO_SONG_HASH) {
    return { ...base, state: 'unresolved', libraryMatches: [], reference: null, reasons: [tx('Hash zero não identifica música.', 'A zero hash does not identify a song.')] };
  }
  return {
    ...base,
    state: reference ? 'resolved' : 'manual-unverified',
    libraryMatches: [],
    reference,
    reasons: [reference ? tx('Confirmado por referência.', 'Confirmed by a reference.') : tx(`${identity.Identifier} não verificável offline.`, `${identity.Identifier} cannot be verified offline.`)],
  };
}

/**
 * Sources que aparecem em referências confirmadas, com contagem. Serve só como atalho de
 * digitação na UI — NUNCA para escolher a Source de um chart automaticamente.
 */
export function knownSources(refs: readonly ConfirmedReference[]): { source: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of refs) {
    if (r.identity.Identifier !== 'SongTuple') continue;
    const s = r.identity.SongTuple.Source;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
}

// ------------------------------------------------------------------ propostas de correção

export interface SourceFixProposal {
  songEntryId: string;
  label: string;
  from: string;
  to: string;
  reference: ConfirmedReference;
}

/**
 * Propõe trocas de Source por entrada: só quando existe referência confirmada com
 * Artist/Title/Charter idênticos e UMA única Source diferente. Nunca aplica sozinho.
 */
export function proposeSourceFixes(doc: CareerPresetDoc, refs: readonly ConfirmedReference[]): { proposals: SourceFixProposal[]; conflicts: string[] } {
  const proposals: SourceFixProposal[] = [];
  const conflicts: string[] = [];
  for (const { song } of allSongs(doc.raw)) {
    const identity = identityOf(song);
    if (!identity || identity.Identifier !== 'SongTuple') continue;
    const t = identity.SongTuple;
    const sameChart = refs.filter(
      (r) => r.identity.Identifier === 'SongTuple' && r.identity.SongTuple.Artist === t.Artist && r.identity.SongTuple.Title === t.Title && r.identity.SongTuple.Charter === t.Charter,
    );
    if (sameChart.length === 0) continue;
    const ranked = rankDistinct(sameChart);
    const topRank = ranked[0]!.rank;
    const top = ranked.filter((d) => d.rank === topRank);
    const current = ranked.find((d) => identitiesEqual(d.ref.identity, identity));
    if (current && current.rank === topRank) {
      // Já sustentada pela evidência mais forte; divergências mais fracas ficam como aviso.
      const weaker = ranked.filter((d) => d !== current && !identitiesEqual(d.ref.identity, identity));
      if (weaker.length > 0) {
        conflicts.push(
          tx(
            `${t.Title}: usa "${t.Source}" (${PROVENANCE_LABEL[current.ref.provenance.kind]}), mas ${weaker.map((w) => `${PROVENANCE_LABEL[w.ref.provenance.kind]} indica "${sourceOf(w.ref)}"`).join('; ')}.`,
            `${t.Title}: uses "${t.Source}" (${PROVENANCE_LABEL[current.ref.provenance.kind]}), but ${weaker.map((w) => `${PROVENANCE_LABEL[w.ref.provenance.kind]} says "${sourceOf(w.ref)}"`).join('; ')}.`,
          ),
        );
      }
      continue;
    }
    if (top.length === 1) {
      const ref = top[0]!.ref;
      proposals.push({ songEntryId: String(song['Id']), label: t.Title, from: t.Source, to: sourceOf(ref), reference: ref });
    } else {
      conflicts.push(tx(`${t.Title}: evidências de mesmo peso com Sources diferentes (${top.map((d) => sourceOf(d.ref)).join(', ')}).`, `${t.Title}: evidence of equal weight with different Sources (${top.map((d) => sourceOf(d.ref)).join(', ')}).`));
    }
  }
  return { proposals, conflicts };
}
