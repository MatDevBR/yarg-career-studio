// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/**
 * Decodificação de `chartsAvailable` do "Export Songs" (JSON) do YARG.
 *
 * Contrato (Assets/Script/Song/Exporters/OuvertExport.cs @ 6eeb988a):
 *   bit = instrumentId * 6 + dificuldade
 *   instrumentId: 0 FiveFretGuitar, 1 FiveFretBass, 2 FiveFretRhythm, 3 FourLaneDrums,
 *                 4 FiveLaneDrums, 5 ProDrums, 6 Keys, 7 ProKeys, 8 Vocals, 9 Harmony
 *   dificuldade (YARG.Core DifficultyMask): 0 Beginner, 1 Easy, 2 Medium, 3 Hard, 4 Expert, 5 ExpertPlus
 * Para Vocals/Harmony o byte guarda bits de sub-trilhas, não dificuldades: exibimos como
 * "presente (sub-trilhas)" sem interpretar dificuldade.
 */

export const EXPORT_INSTRUMENTS = [
  'FiveFretGuitar',
  'FiveFretBass',
  'FiveFretRhythm',
  'FourLaneDrums',
  'FiveLaneDrums',
  'ProDrums',
  'Keys',
  'ProKeys',
  'Vocals',
  'Harmony',
] as const;
export type ExportInstrument = (typeof EXPORT_INSTRUMENTS)[number];

export const DIFFICULTIES = ['Beginner', 'Easy', 'Medium', 'Hard', 'Expert', 'ExpertPlus'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

const SUBTRACK_INSTRUMENTS = new Set<ExportInstrument>(['Vocals', 'Harmony']);

export interface InstrumentAvailability {
  instrument: ExportInstrument;
  /** null quando o byte não representa dificuldades (Vocals/Harmony). */
  difficulties: Difficulty[] | null;
  rawBits: number;
}

export function decodeChartsAvailable(value: bigint | null): InstrumentAvailability[] | null {
  if (value === null) return null;
  const out: InstrumentAvailability[] = [];
  EXPORT_INSTRUMENTS.forEach((instrument, id) => {
    const bits = Number((value >> BigInt(id * 6)) & 0x3fn);
    if (bits === 0) return;
    out.push({
      instrument,
      rawBits: bits,
      difficulties: SUBTRACK_INSTRUMENTS.has(instrument) ? null : DIFFICULTIES.filter((_, d) => bits & (1 << d)),
    });
  });
  return out;
}

/**
 * Disponibilidade de uma dificuldade num instrumento.
 * 'yes'/'no' só quando o dado é interpretável; 'unknown' quando ausente ou não decodificável.
 */
export function hasDifficulty(value: bigint | null, instrument: ExportInstrument, difficulty: Difficulty): 'yes' | 'no' | 'unknown' {
  if (value === null || SUBTRACK_INSTRUMENTS.has(instrument)) return 'unknown';
  const id = EXPORT_INSTRUMENTS.indexOf(instrument);
  const bit = BigInt(id * 6 + DIFFICULTIES.indexOf(difficulty));
  return (value >> bit) & 1n ? 'yes' : 'no';
}
