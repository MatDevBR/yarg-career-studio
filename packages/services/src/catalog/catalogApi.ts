/**
 * Contrato do Game Careers entre o main e a interface (somente tipos serializáveis).
 */
import type { CareerStructure, CreationMode, InstrumentFit, ResolutionState, SongRole, TargetInstrument, UnlockMode } from '@ycs/core';

export type { CareerStructure, CreationMode, InstrumentFit, SongRole, TargetInstrument };

export interface GameCareerSummaryDTO {
  id: string;
  label: string;
  instrument: TargetInstrument | null;
  platforms: string[];
  unlock: 'songs' | 'stars';
  structure: CareerStructure;
  note: string | null;
  tierCount: number;
  songCount: number;
}

export interface GameSummaryDTO {
  id: string;
  revision: number;
  title: string;
  shortTitle: string;
  franchise: string;
  year: number;
  developer: string;
  platforms: string[];
  description: string;
  accent: string;
  coverUrl: string | null;
  /** De onde veio a capa (null = importada pelo usuário ou sem capa). */
  coverCredit: CoverCreditDTO | null;
  origin: 'builtin' | 'user';
  careers: GameCareerSummaryDTO[];
  /** Músicas de DLC documentadas no template (0 = sem DLC). */
  dlcSongCount: number;
}

export interface CatalogDTO {
  games: GameSummaryDTO[];
  /** Templates que não puderam ser lidos (mostrados para quem está criando um template). */
  invalid: { file: string; origin: 'builtin' | 'user'; issues: string[] }[];
  userDir: string;
}

export interface GameTierDTO {
  id: string;
  name: string;
  venue: string | null;
  isBonus: boolean;
  requirement: string;
  note: string | null;
  songs: { id: string; title: string; artist: string; version: string | null; role: SongRole; required: boolean; note: string | null }[];
}

export interface GameDlcPackDTO {
  id: string;
  name: string;
  /** AAAA-MM-DD ou AAAA-MM, como na fonte. */
  released: string;
  year: number;
  songs: GameTierDTO['songs'];
}

/** DLCs do jogo, em ordem de lançamento. */
export interface GameDlcDTO {
  platforms: string[];
  note: string | null;
  packs: GameDlcPackDTO[];
  songCount: number;
}

export interface GameDetailDTO extends GameSummaryDTO {
  platformReference: string;
  coverHint: string | null;
  adaptations: { id: string; original: string; adapted: string }[];
  unverified: string[];
  sources: { url: string; title: string; accessed: string }[];
  careerTiers: Record<string, GameTierDTO[]>;
  dlc: GameDlcDTO | null;
}

export interface CandidateDTO {
  chartKey: string;
  title: string;
  artist: string;
  charter: string | null;
  kind: 'exact' | 'probable';
  reasons: string[];
  state: ResolutionState;
  hasIdentity: boolean;
  fit: InstrumentFit;
  /** Instalada pelo app e ainda não exportada pelo YARG (songs.json). */
  pending: boolean;
}

export interface CheckSongDTO {
  id: string;
  title: string;
  artist: string;
  version: string | null;
  role: SongRole;
  required: boolean;
  status: 'found' | 'probable' | 'missing';
  candidates: CandidateDTO[];
  preselected: string | null;
}

export interface CheckTierDTO {
  id: string;
  name: string;
  isBonus: boolean;
  found: number;
  total: number;
  songs: CheckSongDTO[];
}

export interface CatalogCheckDTO {
  templateId: string;
  careerId: string;
  instrument: TargetInstrument;
  libraryLoaded: boolean;
  totals: { songs: number; required: number; found: number; foundRequired: number; probable: number; missing: number; percent: number };
  tiers: CheckTierDTO[];
  /** Conferência das DLCs (por pacote); não entra em `totals`. */
  dlc: { totals: CatalogCheckDTO['totals']; packs: (CheckTierDTO & { released: string; year: number })[] } | null;
}

export type DlcUnlock = 'start' | 'after-main';
export type { UnlockMode };

/** O que o usuário decidiu na tela do jogo. */
export interface GameCareerInput {
  templateId: string;
  careerId: string;
  instrument: TargetInstrument;
  mode: CreationMode;
  /** songId → chartKey escolhida (null = nenhuma). Músicas ausentes daqui usam a pré-seleção. */
  choices: Record<string, string | null>;
  skip: string[];
  name?: string;
  /** DLCs como capítulos à parte (um por ano). Omitido ou sem pacotes = sem DLC. */
  dlc?: { packIds: string[]; unlock: DlcUnlock };
  /** Regra de desbloqueio dos capítulos. Omitido = como no jogo. */
  unlock?: UnlockMode;
}

export interface PlanPreviewDTO {
  name: string;
  canCreate: boolean;
  blockers: string[];
  warnings: string[];
  changes: string[];
  omitted: { tier: string; title: string; artist: string; reason: string; required: boolean }[];
  tiers: { name: string; isBonus: boolean; isDlc: boolean; songs: number; unlock: string }[];
  songCount: number;
  /** Resumo da DLC escolhida (null = sem DLC). */
  dlc: { packs: number; songs: number; included: number; chapters: number; unlock: DlcUnlock } | null;
  /** Regra efetiva (stars = carreira por músicas convertida para estrelas). */
  unlockMode: UnlockMode;
}

// ------------------------------------------------------------ capas do SteamGridDB

/** Crédito de uma capa baixada do SteamGridDB (sem a chave, sem dados pessoais). */
export interface CoverCreditDTO {
  source: 'steamgriddb';
  sgdbGameId: number;
  sgdbGameName: string;
  gridId: number;
  author: string | null;
  url: string;
  appliedAt: string;
  /** Escolhida pela busca automática (não pelo usuário). */
  auto?: boolean;
  /** Na busca automática: o nome do jogo no SteamGridDB bateu com o título do template. */
  exactMatch?: boolean;
}

export interface CoverSourceStatusDTO {
  /** Criptografia do Windows disponível (sem ela, a chave não é salva). */
  secureStorage: boolean;
  configured: boolean;
  /** Só os 4 últimos caracteres. */
  hint: string | null;
  keyPage: string;
  /** Buscar sozinho a capa dos jogos sem capa ao abrir o catálogo (padrão: ligado). */
  autoEnabled: boolean;
}

/** Resultado da busca automática de capas. */
export interface CoverAutoFillDTO {
  /** false = não rodou (sem chave, desligada ou nada a fazer). */
  ran: boolean;
  applied: { templateId: string; title: string; sgdbGameName: string; exactMatch: boolean }[];
  /** Jogos sem resultado ou sem capa em retrato (não são buscados de novo sozinhos). */
  notFound: { templateId: string; title: string }[];
  /** Erro que interrompeu a busca (chave recusada, sem internet…). */
  error: string | null;
}

export interface CoverGameDTO {
  id: number;
  name: string;
  year: number | null;
  verified: boolean;
}

export interface CoverOptionDTO {
  gridId: number;
  width: number;
  height: number;
  score: number;
  upvotes: number;
  downvotes: number;
  author: string | null;
  style: string | null;
  url: string;
  /** Miniatura baixada pelo processo main, como data: URL (null se não deu para baixar). */
  thumbData: string | null;
}

export interface CoverChoiceInput {
  templateId: string;
  gameId: number;
  gameName: string;
  gridId: number;
}
