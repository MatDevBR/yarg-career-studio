/** DTOs do modo IA trocados com a interface. Nenhum contém chaves de API. */
import type { ArtistSummary, BandDossier, CampaignPlan, ContextDepth, ContextMode, CostEstimate, PlanIssue, PriceEntry, ResolutionState } from '@ycs/core';
import type { ImageProviderId, ProviderId, TextProviderId } from './providers/types.ts';

export type { ArtistSummary, BandDossier, CampaignPlan, ContextDepth, ContextMode, CostEstimate, PlanIssue, PriceEntry };

export interface KeyStatus {
  provider: ProviderId;
  label: string;
  configured: boolean;
  /** "••••abcd" — nunca a chave. */
  hint: string | null;
}

export interface AiSettings {
  formatVersion: 1;
  text: { provider: TextProviderId | null; models: Partial<Record<TextProviderId, string>> };
  image: { provider: ImageProviderId | null; models: Partial<Record<ImageProviderId, string>>; size: string };
  contextMode: ContextDepth;
  /** Autorização do usuário para pesquisa web (desligada até ele permitir). */
  allowWebSearch: boolean;
  webSearchMaxUses: { smart: number; deep: number };
  language: string;
  /** Limite por execução em USD (null = sem limite). Só se aplica quando o preço é conhecido. */
  maxUsdPerRun: number | null;
  /** Preços informados pelo usuário (prioridade sobre os embutidos). */
  prices: PriceEntry[];
}

export interface AiStatusDTO {
  secureStorage: boolean;
  keys: KeyStatus[];
  settings: AiSettings;
  ready: { text: boolean; image: boolean; webSearch: boolean };
  builtinPrices: PriceEntry[];
}

export interface TestKeyResult {
  ok: boolean;
  models: string[];
  error: string | null;
}

export interface DossierSummary {
  artistKey: string;
  artist: string;
  mode: ContextMode;
  updatedAt: string;
  eras: number;
  sources: number;
  uncertain: number;
  userEdited: boolean;
}

export interface ArtistChartDTO {
  ref: string;
  chartKey: string;
  title: string;
  artist: string;
  album: string | null;
  year: string | null;
  lengthSec: number | null;
  charter: string | null;
  playlist: string | null;
  state: ResolutionState;
  reasons: string[];
  isCollab: boolean;
  drumsExpert: 'yes' | 'no' | 'unknown';
  duplicateOf: string | null;
  selected: boolean;
}

export interface EstimateDTO {
  estimate: CostEstimate;
  /** O limite do usuário seria ultrapassado (só quando o preço é conhecido). */
  overBudget: boolean;
  maxUsd: number | null;
  /** O que será enviado (para o usuário conferir). */
  sends: string[];
  notes: string[];
}

export interface PlanInput {
  artist: string;
  chartKeys: string[];
  /** Usar o dossiê salvo do artista (se existir). */
  useDossier: boolean;
  chapters: 'auto' | number;
  encore: boolean;
  instructions: string;
}

export interface PlanChartDTO {
  ref: string;
  title: string;
  album: string | null;
  year: string | null;
}

export interface PlanDraftDTO {
  draftId: string;
  artist: string;
  plan: CampaignPlan;
  charts: PlanChartDTO[];
  issues: PlanIssue[];
  /** Requisitos calculados para a dificuldade escolhida (prévia). */
  usage: UsageDTO;
}

export interface UsageDTO {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  webSearches: number;
  images: number;
  usd: number | null;
}

export interface ArtOptionDTO {
  name: string;
  url: string;
  label: string;
  createdAt: string;
}

export interface AiProgressEvent {
  jobId: string;
  stage: string;
  message: string;
}

export interface AiUsageEntry extends UsageDTO {
  at: string;
  kind: 'test' | 'dossier-research' | 'dossier-structure' | 'plan' | 'image';
  ok: boolean;
  error: string | null;
}
