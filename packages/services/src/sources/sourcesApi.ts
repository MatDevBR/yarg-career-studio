/** DTOs da busca e aquisição de charts (o que a interface recebe; nada de URLs vindas do renderer). */
import type { DrumKind, MatchConfidence, Ownership, SourceDifficulty, SourceInstrument, TargetInstrument, TrackSupport } from '@ycs/core';
import type { InstallErrorKind } from './installer.ts';
import type { JobState } from './downloadQueue.ts';

export interface SourcesSettings {
  /** Desligado por padrão: nenhuma rede até o usuário ativar e aceitar o aviso. */
  enabled: boolean;
  /** Pasta onde os .sng são gravados (fora das pastas de dados do YARG). */
  destDir: string | null;
  /** Baixar a cópia sem vídeo de fundo quando o Encore oferecer (arquivo menor). */
  noVideo: boolean;
  /** Uma subpasta por campanha dentro do destino (nome do jogo ou da campanha). Ligado por padrão. */
  folderPerCampaign: boolean;
}

export interface SourcesStatusDTO extends SourcesSettings {
  /** Pastas de músicas conhecidas (configuradas no app ou lidas do settings.json do YARG). */
  songFolders: string[];
  /** Aviso sobre o destino (fora das pastas de músicas, inexistente, protegido…). */
  destWarning: string | null;
  installs: number;
  historyError: string | null;
  /** Buscas pausadas pelo limite do serviço até este instante (ms), ou null. */
  pausedUntil: number | null;
  /** Modo de captura com rede simulada. */
  fake: boolean;
}

/** De qual música a busca parte. O main monta o pedido; o renderer só manda identificadores. */
export type SongTargetInput =
  | { kind: 'template'; templateId: string; songId: string; instrument: TargetInstrument }
  | { kind: 'project'; projectId: string; entryId: string; instrument: TargetInstrument };

export interface ChartSearchInput {
  target: SongTargetInput;
  /** Texto editado pelo usuário (senão, título + artista). */
  text?: string;
  /** Ignorar o cache. */
  fresh?: boolean;
}

export interface ChartResultDTO {
  chartId: number;
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
  charter: string | null;
  lengthMs: number | null;
  hasVideo: boolean;
  /** Origem declarada (pacote/ícone), quando o Encore informa. */
  origin: string | null;
  originMatch: boolean;
  confidence: MatchConfidence;
  support: TrackSupport;
  /** Dificuldades do instrumento-alvo. */
  difficulties: SourceDifficulty[];
  instruments: SourceInstrument[];
  drumType: DrumKind | null;
  hasVocals: boolean | null;
  reasons: string[];
  owned: Ownership | null;
  /** Só a melhor de confiança alta vem pré-selecionada. */
  preselected: boolean;
  pageUrl: string;
  /** Relação com a dica da campanha compartilhada: a mesma chart, ela atualizada, ou nenhuma. */
  shared: 'exact' | 'updated' | null;
}

export interface ChartSearchDTO {
  query: string;
  want: { title: string; artist: string; instrument: TargetInstrument };
  found: number;
  results: ChartResultDTO[];
  excluded: { chartId: number; title: string; artist: string; charter: string | null; reason: string; shared: 'exact' | 'updated' | null }[];
  rhythmVerse: { url: string; copyText: string };
  /** A campanha compartilhada indicou uma chart para esta música, e se ela foi achada. */
  hint: { title: string; artist: string; charter: string | null; found: 'exact' | 'updated' | 'none' } | null;
}

export interface DownloadJobDTO {
  id: string;
  chartId: number;
  title: string;
  artist: string;
  charter: string | null;
  state: JobState;
  received: number;
  total: number | null;
  attempts: number;
  error: { kind: InstallErrorKind; message: string } | null;
  path: string | null;
}

export interface InstallDTO {
  id: string;
  chartId: number;
  title: string;
  artist: string;
  charter: string;
  path: string;
  size: number;
  installedAt: string;
  /** O songs.json ainda não tem esta chart (o YARG precisa atualizar e exportar). */
  pending: boolean;
  /** O arquivo não está mais no lugar. */
  missing: boolean;
}
