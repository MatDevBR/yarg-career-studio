/**
 * Análise de progressão (alcançabilidade dos requisitos de desbloqueio).
 *
 * Modelo nominal: 5 estrelas regulares por música (gold stars/bônus NÃO são pressupostos) e
 * 1 conclusão por música para CompletionCount (semântica exata ainda não verificada in-game).
 * Requisitos são cumulativos: desbloquear um tier não implica ter concluído os anteriores.
 */
import { NOMINAL_STARS_PER_SONG } from '../compat/builds.ts';
import type { JsonObject } from '../json/jsonText.ts';
import { songsOf, str, tiersOf } from '../preset/doc.ts';
import { tx } from '../i18n.ts';

export interface TierProgression {
  index: number;
  tierId: string | null;
  name: string;
  unlockType: string | null;
  criteria: number | null;
  songCount: number;
  isBonus: boolean;
  /** Passo do ponto fixo em que o tier desbloqueia (0 = desde o início); null = inalcançável. */
  unlockStep: number | null;
  /** Unidades (estrelas ou conclusões) disponíveis nos tiers já desbloqueados quando este desbloqueia. */
  availableAtUnlock: number | null;
  /** criteria / availableAtUnlock (0 quando criteria = 0). */
  requiredRatio: number | null;
}

export interface ProgressionReport {
  tiers: TierProgression[];
  totalSongs: number;
  totalNominalStars: number;
  allReachable: boolean;
}

export const LOW_MARGIN_RATIO = 0.9;

function unitsPerSong(unlockType: string | null): number {
  return unlockType === 'CompletionCount' ? 1 : NOMINAL_STARS_PER_SONG;
}

export function analyzeProgression(raw: JsonObject): ProgressionReport {
  const tiers = tiersOf(raw);
  const info: TierProgression[] = tiers.map((t, index) => {
    const c = t['UnlockCriteria'];
    return {
      index,
      tierId: str(t, 'Id'),
      name: str(t, 'Name') ?? `Tier ${index + 1}`,
      unlockType: str(t, 'UnlockType'),
      criteria: typeof c === 'number' && Number.isInteger(c) ? c : null,
      songCount: songsOf(t).length,
      isBonus: t['IsBonus'] === true,
      unlockStep: null,
      availableAtUnlock: null,
      requiredRatio: null,
    };
  });

  // Ponto fixo: desbloqueia todo tier cujo requisito cabe no total disponível nos tiers já abertos.
  const unlocked = new Set<number>();
  let step = 0;
  for (;;) {
    let songsUnlocked = 0;
    for (const i of unlocked) songsUnlocked += info[i]!.songCount;
    const newly: number[] = [];
    for (const t of info) {
      if (unlocked.has(t.index) || t.criteria === null || t.criteria < 0) continue;
      const available = songsUnlocked * unitsPerSong(t.unlockType);
      if (t.criteria <= available) {
        t.unlockStep = step;
        t.availableAtUnlock = available;
        t.requiredRatio = t.criteria === 0 ? 0 : t.criteria / available;
        newly.push(t.index);
      }
    }
    if (newly.length === 0) break;
    newly.forEach((i) => unlocked.add(i));
    step++;
  }

  const totalSongs = info.reduce((n, t) => n + t.songCount, 0);
  return {
    tiers: info,
    totalSongs,
    totalNominalStars: totalSongs * NOMINAL_STARS_PER_SONG,
    allReachable: info.every((t) => t.unlockStep !== null),
  };
}

export interface CriteriaSuggestion {
  index: number;
  tierId: string | null;
  current: number | null;
  suggested: number;
}

/**
 * Sugere requisitos de estrelas: média de `starsPerSong` estrelas em cada música dos capítulos
 * ANTERIORES (na ordem da lista). Só sugere — quem aplica é o usuário. O primeiro capítulo fica 0.
 * Exige 0 < starsPerSong <= 5 para que o requisito seja sempre alcançável nominalmente.
 */
export function suggestUnlockCriteria(raw: JsonObject, starsPerSong: number): CriteriaSuggestion[] {
  if (!(starsPerSong > 0 && starsPerSong <= NOMINAL_STARS_PER_SONG)) {
    throw new RangeError(tx(`Média de estrelas deve estar entre 0 e ${NOMINAL_STARS_PER_SONG}.`, `Average stars must be between 0 and ${NOMINAL_STARS_PER_SONG}.`));
  }
  let songsBefore = 0;
  return tiersOf(raw).map((t, index) => {
    const c = t['UnlockCriteria'];
    const suggested = index === 0 ? 0 : Math.min(Math.round(starsPerSong * songsBefore), songsBefore * NOMINAL_STARS_PER_SONG);
    songsBefore += songsOf(t).length;
    return { index, tierId: str(t, 'Id'), current: typeof c === 'number' ? c : null, suggested };
  });
}
