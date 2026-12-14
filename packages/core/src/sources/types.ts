/**
 * Tipos da busca de charts em fontes online (puro, sem rede).
 *
 * Um provedor devolve `RemoteChart`s normalizados; o ranking compara cada um com um `ChartWant`
 * (o que a campanha precisa). Nada aqui decide downloads: a escolha final é sempre do usuário.
 */
import type { TargetInstrument } from '../catalog/template.ts';

/** Instrumentos da API do Chorus Encore v1 (documentação oficial, campo `instrument`). */
export const SOURCE_INSTRUMENTS = ['guitar', 'guitarcoop', 'rhythm', 'bass', 'drums', 'keys', 'guitarghl', 'guitarcoopghl', 'rhythmghl', 'bassghl'] as const;
export type SourceInstrument = (typeof SOURCE_INSTRUMENTS)[number];

/** Dificuldades da API (campo `difficulty`). */
export const SOURCE_DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'] as const;
export type SourceDifficulty = (typeof SOURCE_DIFFICULTIES)[number];

/** Tipos de bateria (scan-chart `drumTypes`: 0 fourLane, 1 fourLanePro, 2 fiveLane). */
export type DrumKind = 'fourLane' | 'fourLanePro' | 'fiveLane';

export type ChartProviderId = 'encore';

export interface RemoteChart {
  provider: ChartProviderId;
  /** ID estável da chart no provedor (o md5 muda quando a chart é atualizada). */
  chartId: number;
  md5: string;
  chartHash: string | null;
  groupId: number | null;
  /** Texto como a API devolve (sem rich text). A SongTuple real vem do arquivo baixado. */
  title: string;
  artist: string;
  album: string | null;
  genre: string | null;
  year: number | null;
  charter: string | null;
  lengthMs: number | null;
  /** Dificuldades com notas por instrumento (de `notesData.noteCounts`). */
  tracks: Partial<Record<SourceInstrument, SourceDifficulty[]>>;
  /** Rating de dificuldade por instrumento (`diff_*` ≥ 0), só informativo. */
  intensity: Record<string, number>;
  drumType: DrumKind | null;
  hasVocals: boolean | null;
  has2xKick: boolean | null;
  hasVideo: boolean;
  /**
   * Origem declarada pela chart. `icon` e `packName` NÃO estão na documentação da API
   * ("campos não listados podem mudar sem aviso"): servem só como dica.
   */
  origin: { icon: string | null; packName: string | null };
  modifiedTime: string | null;
  downloadUrl: string;
  /** Cópia sem vídeo; só existe quando `hasVideo` é true (documentação oficial). */
  downloadNoVideoUrl: string | null;
  pageUrl: string;
  albumArtUrl: string | null;
}

/** O que a campanha precisa: uma música e o instrumento-alvo. */
export interface ChartWant {
  title: string;
  artist: string;
  aliases?: { titles: string[]; artists: string[] };
  /** Artista original quando a campanha usa cover/regravação. */
  originalArtist?: string | null;
  /** Versão pedida (ex.: "Live"). Marcadores de versão diferentes reduzem a confiança. */
  version?: string | null;
  album?: string | null;
  year?: number | null;
  instrument: TargetInstrument;
  /** Ícones/pacotes que identificam o jogo original (carreiras clássicas). */
  originHints?: { icons: string[]; packNames: string[] };
}

export type TrackSupport = 'yes' | 'no' | 'unknown';
export type MatchConfidence = 'high' | 'medium' | 'low';

export interface RankedChart {
  chart: RemoteChart;
  score: number;
  confidence: MatchConfidence;
  support: TrackSupport;
  /** Dificuldades disponíveis para o instrumento-alvo (vazio quando desconhecido). */
  difficulties: SourceDifficulty[];
  /** Marcadores de versão encontrados no título da chart ("live", "cover"...). */
  markers: string[];
  /** A chart declara vir do jogo original indicado em `originHints`. */
  originMatch: boolean;
  /** Motivos legíveis (PT/EN pelo idioma atual). */
  reasons: string[];
}

export interface RankResult {
  ranked: RankedChart[];
  /** Resultados escondidos por não terem o instrumento-alvo, com o motivo. */
  excluded: { chart: RemoteChart; reason: string }[];
}
