/**
 * Correspondência entre o que a campanha precisa (`ChartWant`) e charts encontradas online.
 *
 * Regras:
 *  - Filtro duro de instrumento: uma chart SEM a trilha-alvo nunca é sugerida (vai para `excluded`).
 *    Quando a API não permite saber (ex.: Pro Keys, harmonias, bateria de 5 peças para 4), o suporte
 *    fica `unknown` e a confiança nunca passa de média.
 *  - Título que não bate nem pela normalização solta também vai para `excluded`.
 *  - Confiança alta = título e artista exatos, instrumento confirmado e nenhuma versão diferente.
 *    Só ela pode vir pré-selecionada; média e baixa exigem confirmação manual.
 *  - Origem (jogo original) só é sinalizada nos motivos; nunca soma pontos (versões tiradas de jogos não são promovidas).
 */
import { tx } from '../i18n.ts';
import { artistKey, looseKey, titleKey } from '../catalog/match.ts';
import { normalizeForSearch } from '../library/normalize.ts';
import type { TargetInstrument } from '../catalog/template.ts';
import type { ChartWant, MatchConfidence, RankResult, RankedChart, RemoteChart, SourceDifficulty, SourceInstrument, TrackSupport } from './types.ts';

/** Trilha da fonte que conta para cada instrumento-alvo (dificuldades). */
const TRACK_OF: Partial<Record<TargetInstrument, SourceInstrument>> = {
  guitar: 'guitar',
  bass: 'bass',
  rhythm: 'rhythm',
  keys: 'keys',
  drums: 'drums',
  'pro-drums': 'drums',
  'five-lane-drums': 'drums',
};

/** A chart tem a trilha do instrumento-alvo? Com o motivo quando não é um "sim" simples. */
export function instrumentSupport(c: RemoteChart, target: TargetInstrument): { support: TrackSupport; reason: string | null } {
  const has = (i: SourceInstrument) => (c.tracks[i]?.length ?? 0) > 0;
  const anyTrack = Object.values(c.tracks).some((l) => (l?.length ?? 0) > 0);
  const no = (pt: string, en: string) => ({ support: 'no' as const, reason: tx(pt, en) });
  const unknown = (pt: string, en: string) => ({ support: 'unknown' as const, reason: tx(pt, en) });
  const yes = { support: 'yes' as const, reason: null };
  switch (target) {
    case 'any':
      return anyTrack || c.hasVocals === true ? yes : no('nenhuma trilha com notas', 'no track with notes');
    case 'guitar':
      return has('guitar') ? yes : no('sem guitarra (5 trastes)', 'no guitar (5-fret)');
    case 'bass':
      return has('bass') ? yes : no('sem baixo', 'no bass');
    case 'rhythm':
      return has('rhythm') ? yes : no('sem guitarra rítmica', 'no rhythm guitar');
    case 'keys':
      return has('keys') ? yes : no('sem teclado', 'no keys');
    case 'drums':
      if (!has('drums')) return no('sem bateria', 'no drums');
      if (c.drumType === 'fourLane' || c.drumType === 'fourLanePro') return yes;
      if (c.drumType === 'fiveLane') return unknown('bateria de 5 peças; a conversão para 4 peças não foi confirmada', '5-lane drums; conversion to 4-lane not confirmed');
      return unknown('tipo de bateria não informado', 'drum type not reported');
    case 'pro-drums':
      if (!has('drums')) return no('sem bateria', 'no drums');
      if (c.drumType === 'fourLanePro') return yes;
      if (c.drumType === 'fourLane') return unknown('bateria sem marcações de Pro Drums (pratos)', 'drums without Pro Drums (cymbal) markers');
      return unknown('não foi possível confirmar Pro Drums', 'Pro Drums could not be confirmed');
    case 'five-lane-drums':
      if (!has('drums')) return no('sem bateria', 'no drums');
      if (c.drumType === 'fiveLane') return yes;
      return unknown('bateria de 4 peças; a conversão para 5 peças não foi confirmada', '4-lane drums; conversion to 5-lane not confirmed');
    case 'vocals':
      if (c.hasVocals === true) return yes;
      if (c.hasVocals === false) return no('sem vocal', 'no vocals');
      return unknown('vocal não informado', 'vocals not reported');
    case 'harmonies':
      if (c.hasVocals === false) return no('sem vocal', 'no vocals');
      return unknown('a fonte não informa harmonias', 'the source does not report harmonies');
    case 'pro-keys':
      return unknown('a fonte não informa Pro Keys', 'the source does not report Pro Keys');
  }
}

export function targetDifficulties(c: RemoteChart, target: TargetInstrument): SourceDifficulty[] {
  const t = TRACK_OF[target];
  return t ? [...(c.tracks[t] ?? [])] : [];
}

/** Marcadores de versão e o rótulo exibido. */
const MARKERS: { key: string; re: RegExp; label: string }[] = [
  { key: 'live', re: /\blive\b|\bao vivo\b/i, label: 'Live' },
  { key: 'remaster', re: /\bremaster(ed)?\b/i, label: 'Remaster' },
  { key: 'cover', re: /\bcover\b/i, label: 'Cover' },
  { key: 'extended', re: /\bextended\b/i, label: 'Extended' },
  { key: '2x', re: /\b2\s*x\b/i, label: '2x' },
  { key: 'convert', re: /\bconver(t|sion)\b/i, label: 'Convert' },
  { key: 'original', re: /\boriginal (version|mix|recording)\b/i, label: 'Original Version' },
  { key: 'rerecording', re: /\b(re-?recorded|re-?recording|\d{4} recording)\b/i, label: 'Re-recording' },
  { key: 'demo', re: /\bdemo\b/i, label: 'Demo' },
  { key: 'acoustic', re: /\b(acoustic|unplugged)\b/i, label: 'Acoustic' },
  { key: 'remix', re: /\bremix\b|\bmix\)/i, label: 'Remix' },
  { key: 'edit', re: /\bedit\b/i, label: 'Edit' },
  { key: 'instrumental', re: /\binstrumental\b/i, label: 'Instrumental' },
  { key: 'fullband', re: /\bfull band\b/i, label: 'Full Band' },
];
/** Marcadores que só descrevem a chart (não mudam a gravação): penalidade pequena. */
const SOFT = new Set(['2x', 'convert', 'fullband']);

/** Marcadores entre parênteses/colchetes ou depois de " - " no título. */
export function versionMarkers(text: string | null | undefined): string[] {
  if (!text) return [];
  const parts = [...text.matchAll(/[([{]([^)\]}]*)[)\]}]/g)].map((m) => m[1] ?? '');
  const dash = text.match(/\s[-–—]\s(.+)$/);
  if (dash?.[1]) parts.push(dash[1]);
  const found = new Set<string>();
  for (const p of parts) for (const m of MARKERS) if (m.re.test(p)) found.add(m.key);
  return [...found];
}

/** Marcadores pedidos pela campanha: o campo version inteiro e o que estiver no título. */
function wantMarkers(want: ChartWant): Set<string> {
  const out = new Set(versionMarkers(want.title));
  if (want.version) for (const m of MARKERS) if (m.re.test(want.version)) out.add(m.key);
  return out;
}

const markerLabel = (k: string) => MARKERS.find((m) => m.key === k)?.label ?? k;

export function originMatches(c: RemoteChart, hints: ChartWant['originHints']): boolean {
  if (!hints) return false;
  const icon = c.origin.icon?.toLowerCase();
  if (icon && hints.icons.some((i) => i.toLowerCase() === icon)) return true;
  const pack = normalizeForSearch(c.origin.packName);
  return !!pack && hints.packNames.some((p) => normalizeForSearch(p) === pack);
}

/** Texto curto da origem declarada, para exibir em qualquer resultado. */
export function originLabel(c: RemoteChart): string | null {
  const { icon, packName } = c.origin;
  if (packName && icon) return `${packName} (${icon})`;
  return packName ?? icon ?? null;
}

const CONF_RANK: Record<MatchConfidence, number> = { high: 2, medium: 1, low: 0 };

export function rankCharts(want: ChartWant, charts: readonly RemoteChart[]): RankResult {
  const titles = [want.title, ...(want.aliases?.titles ?? [])];
  const artists = [want.artist, ...(want.aliases?.artists ?? [])];
  const tKeys = new Set(titles.map(titleKey));
  const tLoose = new Set(titles.map(looseKey));
  const aKeys = new Set(artists.map(artistKey));
  const aLoose = new Set(artists.map(looseKey));
  const origKey = want.originalArtist ? looseKey(want.originalArtist) : null;
  const wanted = wantMarkers(want);

  const ranked: RankedChart[] = [];
  const excluded: RankResult['excluded'] = [];

  for (const c of charts) {
    const reasons: string[] = [];
    let score = 0;

    // Título: "Música (Live)" conta como exato quando a campanha pede justamente a versão Live.
    const markers = versionMarkers(c.title);
    const looseHit = tLoose.has(looseKey(c.title));
    const titleExact = tKeys.has(titleKey(c.title)) || (looseHit && markers.length > 0 && markers.every((m) => wanted.has(m)));
    const titleLoose = !titleExact && looseHit;
    if (!titleExact && !titleLoose) {
      excluded.push({ chart: c, reason: tx(`título diferente: "${c.title}"`, `different title: "${c.title}"`) });
      continue;
    }
    score += titleExact ? 40 : 25;
    if (titleLoose) reasons.push(tx(`título com variação: "${c.title}"`, `title variant: "${c.title}"`));

    // Instrumento (filtro duro)
    const sup = instrumentSupport(c, want.instrument);
    if (sup.support === 'no') {
      excluded.push({ chart: c, reason: sup.reason ?? tx('sem o instrumento', 'missing the instrument') });
      continue;
    }
    if (sup.support === 'yes') score += 15;
    else if (sup.reason) reasons.push(sup.reason);

    // Artista
    const ak = artistKey(c.artist);
    const al = looseKey(c.artist);
    let artist: 'exact' | 'similar' | 'original' | 'none' = 'none';
    if (aKeys.has(ak)) artist = 'exact';
    else if (aLoose.has(al) || [...aLoose].some((a) => a.length >= 3 && al.length >= 3 && (al.includes(a) || a.includes(al)))) artist = 'similar';
    else if (origKey && (origKey === al || (origKey.length >= 3 && al.includes(origKey)))) artist = 'original';
    score += { exact: 30, similar: 20, original: 12, none: 0 }[artist];
    if (artist === 'similar') reasons.push(tx(`artista escrito diferente: "${c.artist}"`, `artist written differently: "${c.artist}"`));
    if (artist === 'original') reasons.push(tx(`artista original (${c.artist}); a campanha usa outra gravação`, `original artist (${c.artist}); the campaign uses another recording`));
    if (artist === 'none') reasons.push(tx(`outro artista: "${c.artist}"`, `different artist: "${c.artist}"`));

    // Versões
    let markersOk = true;
    for (const m of markers) {
      if (wanted.has(m)) {
        score += 5;
        continue;
      }
      if (SOFT.has(m)) {
        score -= 3;
        reasons.push(tx(`chart marcada como ${markerLabel(m)}`, `chart marked ${markerLabel(m)}`));
      } else {
        score -= 15;
        markersOk = false;
        reasons.push(tx(`versão diferente: ${markerLabel(m)}`, `different version: ${markerLabel(m)}`));
      }
    }
    for (const m of wanted) {
      if (!markers.includes(m)) {
        score -= 8;
        markersOk = false;
        reasons.push(tx(`a campanha pede a versão ${markerLabel(m)}`, `the campaign asks for the ${markerLabel(m)} version`));
      }
    }

    // Álbum e ano (desempate)
    if (want.album && c.album && normalizeForSearch(want.album) === normalizeForSearch(c.album)) score += 4;
    if (want.year && c.year === want.year) score += 3;

    // Origem
    const originMatch = originMatches(c, want.originHints);
    if (originMatch) {
      reasons.push(tx(`versão do jogo original (${originLabel(c)})`, `original game version (${originLabel(c)})`));
    }

    // Dificuldades disponíveis
    const difficulties = targetDifficulties(c, want.instrument);
    score += want.instrument === 'any' ? Math.min(4, Object.keys(c.tracks).length) : difficulties.length;
    if (sup.support === 'yes' && TRACK_OF[want.instrument] && difficulties.length === 1 && difficulties[0] === 'expert') {
      reasons.push(tx('só Expert', 'Expert only'));
    }

    let confidence: MatchConfidence;
    if (titleExact && artist === 'exact' && sup.support === 'yes' && markersOk) confidence = 'high';
    else if (artist !== 'none' && markersOk) confidence = 'medium';
    else if (artist !== 'none' && titleExact) confidence = 'medium';
    else confidence = 'low';

    ranked.push({ chart: c, score, confidence, support: sup.support, difficulties, markers, originMatch, reasons });
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      CONF_RANK[b.confidence] - CONF_RANK[a.confidence] ||
      b.difficulties.length - a.difficulties.length ||
      (b.chart.modifiedTime ?? '').localeCompare(a.chart.modifiedTime ?? '') ||
      b.chart.chartId - a.chart.chartId,
  );
  return { ranked, excluded };
}

/** Melhor sugestão para pré-seleção: só a de confiança alta no topo. */
export function preselect(result: RankResult): RankedChart | null {
  const top = result.ranked[0];
  return top && top.confidence === 'high' ? top : null;
}
