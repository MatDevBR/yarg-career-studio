/**
 * Contrato entre o processo main (dono do estado) e a interface (renderer).
 * Somente tipos serializáveis (sem bigint, sem funções): atravessam o IPC do Electron.
 */
import type { ExportReadiness, PresetChange, ResolutionState, SongIdentity, ValidationIssue } from '@ycs/core';

export type { ResolutionState, SongIdentity, ValidationIssue, PresetChange, ExportReadiness };

export type ProjectOrigin = { kind: 'new' } | { kind: 'imported'; fileName: string; sha256: string } | { kind: 'duplicated'; fromProjectId: string }
  | { kind: 'ai'; artist: string; provider: string; model: string }
  /** Recriação de um jogo do catálogo Game Careers (o template continua intacto). */
  | { kind: 'game'; templateId: string; revision: number; careerId: string; instrument: string; mode: 'faithful' | 'adapted'; gameTitle: string };

export interface ProjectStatus {
  errors: number;
  warnings: number;
  /** Músicas não resolvidas ou ambíguas (bloqueiam exportação). */
  pending: number;
  /** Músicas com referência manual não verificada. */
  unverified: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  title: string;
  description: string;
  presetId: string;
  tierCount: number;
  songCount: number;
  nominalStars: number;
  backgroundUrl: string | null;
  createdAt: string;
  updatedAt: string;
  origin: ProjectOrigin;
  status: ProjectStatus;
  lastExport: { path: string; at: string; presetId: string; draft: boolean } | null;
  installFileName: string;
  /** Outros projetos da estante com o MESMO Id de preset (versões da mesma campanha). */
  sharedPresetIdWith: string[];
}

export interface InstrumentDTO {
  instrument: string;
  difficulties: string[] | null;
}

export interface IdentityOption {
  label: string;
  identity: SongIdentity;
  provenance: string;
}

export interface LibraryChartDTO {
  key: string;
  name: string;
  artist: string;
  album: string | null;
  playlist: string | null;
  genre: string | null;
  charter: string | null;
  year: string | null;
  lengthMs: number | null;
  conId: string | null;
  instruments: InstrumentDTO[] | null;
  /** Texto normalizado para busca (minúsculas, sem acento). */
  search: string;
  state: ResolutionState;
  identity: SongIdentity | null;
  reasons: string[];
  /** Opções de identidade com evidência (ex.: ShortName confirmado só pelo título). */
  options: IdentityOption[];
}

export interface LibraryDTO {
  loaded: boolean;
  fileName: string | null;
  importedAt: string | null;
  sha256: string | null;
  /** songs.json acompanhado: recarregado sozinho quando o arquivo muda. */
  sourcePath: string | null;
  autoSync: boolean;
  stats: {
    entries: number;
    distinctArtistTitle: number;
    distinctArtists: number;
    withConId: number;
    duplicateGroups: number;
  } | null;
  charts: LibraryChartDTO[];
  knownSources: { source: string; count: number }[];
  references: ReferenceDTO[];
  scan: ScanInfoDTO;
}

/** Resultado de uma checagem do songs.json acompanhado. */
export interface LibrarySyncResult {
  status: 'unchanged' | 'updated' | 'missing' | 'invalid' | 'unlinked';
  /** Charts que entraram/saíram (só em `updated`). */
  added: number;
  removed: number;
  library: LibraryDTO;
}

export interface ScanInfoDTO {
  /** Pastas que serão escaneadas (do usuário ou, na falta, as configuradas no YARG). */
  folders: string[];
  /** true quando as pastas vieram do settings.json do YARG. */
  foldersFromYarg: boolean;
  last: {
    scannedAt: string;
    songs: number;
    stats: { ini: number; sng: number; con: number; conExtracted: number; uncertain: number };
    errors: { path: string; message: string }[];
    errorCount: number;
  } | null;
  /** Comparação do scan com as músicas confirmadas no jogo (validação da regra). */
  agreement: { agree: number; disagree: { title: string; confirmed: string; scanned: string; path: string }[]; missing: string[] } | null;
}

export interface ReferenceDTO {
  id: string;
  fileName: string;
  addedAt: string;
  campaignName: string;
  campaignId: string;
  entries: number;
  sha256: string;
}

export interface SongDTO {
  entryId: string;
  index: number;
  title: string;
  identifier: string | null;
  artist: string | null;
  source: string | null;
  charter: string | null;
  shortName: string | null;
  description: string | null;
  state: ResolutionState;
  reasons: string[];
  libraryKeys: string[];
  /** Só bate com charts instaladas pelo app que o YARG ainda não exportou (songs.json). */
  pending: boolean;
  /** Chart indicada por quem compartilhou a campanha (arquivo de dicas), se houver. */
  sharedHint: { title: string; artist: string; charter: string | null } | null;
}

export interface TierDTO {
  id: string;
  index: number;
  name: string;
  description: string | null;
  customUnlockText: string | null;
  completionBonusText: string | null;
  venueSize: string | null;
  unlockType: string | null;
  unlockCriteria: number | null;
  completionMode: string | null;
  isBonus: boolean;
  completionBonus: string | null;
  backgroundImage: string | null;
  mediaFilename: string | null;
  venueHint: string | null;
  songs: SongDTO[];
  unlockStep: number | null;
  availableAtUnlock: number | null;
  requiredRatio: number | null;
}

export interface ProjectVM {
  summary: ProjectSummary;
  campaign: {
    title: string | null;
    name: string | null;
    description: string | null;
    source: string | null;
    backgroundImageName: string | null;
  };
  tiers: TierDTO[];
  progression: { totalSongs: number; totalNominalStars: number; allReachable: boolean };
  issues: ValidationIssue[];
  readiness: ExportReadiness;
  /** Mudanças desde o original importado (ou criado). */
  changes: PresetChange[];
  sourceFixes: { songEntryId: string; label: string; from: string; to: string; reference: string }[];
  /** Divergências entre evidências para músicas da campanha (avisos, não bloqueiam). */
  sourceConflicts: string[];
  canUndo: boolean;
  canRedo: boolean;
  enums: {
    CompletionMode: string[];
    UnlockType: string[];
    CompletionBonus: string[];
    VenueSize: string[];
  };
  profileLabel: string;
  libraryLoaded: boolean;
  /** Requisitos sugeridos por média de estrelas por música anterior (chave: "3", "3.5", ...). */
  criteriaSuggestions: Record<string, number[]>;
  /** Músicas com dica de chart recebida junto com a campanha. */
  chartHints: number;
}

export type EditorCommand =
  | { type: 'setCampaign'; fields: Partial<Record<'Title' | 'Name' | 'Description' | 'Source', string | null>> }
  | { type: 'setTier'; tierId: string; fields: Record<string, string | number | boolean | null> }
  | { type: 'addTier'; name: string; atIndex?: number }
  | { type: 'removeTier'; tierId: string }
  | { type: 'moveTier'; tierId: string; toIndex: number }
  | {
      type: 'addSong';
      tierId: string;
      identity: SongIdentity;
      description?: string;
      index?: number;
      /** Quando a identidade foi montada à mão para um chart, lembra o mapeamento (não verificado). */
      rememberForChart?: string;
    }
  | { type: 'setSongIdentity'; entryId: string; identity: SongIdentity; rememberForChart?: string }
  | { type: 'setSongDescription'; entryId: string; description: string | null }
  | { type: 'removeSong'; entryId: string }
  | { type: 'moveSong'; entryId: string; toTierId: string; toIndex: number }
  | { type: 'applyCriteria'; values: { tierId: string; criteria: number }[] }
  | { type: 'applySourceFixes'; entryIds: string[] };

export interface ExportResult {
  ok: boolean;
  path: string | null;
  blockers: string[];
  warnings: string[];
  presetId: string | null;
  draft: boolean;
  /** Arquivo de dicas de charts gravado ao lado (só quando alguma música tem chart do Encore conhecida). */
  hints: { path: string | null; count: number };
}

export interface NewProjectInput {
  name: string;
  title?: string;
  description?: string;
  source?: string;
}
