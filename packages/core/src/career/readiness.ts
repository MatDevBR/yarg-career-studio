/**
 * Decide se uma campanha pode ser exportada.
 *  - Erros estruturais (enum inexistente, Id duplicado, Type errado...) SEMPRE bloqueiam.
 *  - Referências não resolvidas/ambíguas bloqueiam, exceto em rascunho explícito.
 *  - Referências manuais não verificadas geram aviso.
 */
import type { EntryResolution } from '../resolver/resolver.ts';
import type { ValidationReport } from '../preset/validate.ts';
import { isPendingResolution } from '../sources/pending.ts';
import { tx } from '../i18n.ts';

export interface ExportReadiness {
  canExport: boolean;
  isDraft: boolean;
  blockers: string[];
  warnings: string[];
}

export function exportReadiness(
  report: ValidationReport,
  resolutions: readonly EntryResolution[] | null,
  options: { allowDraft?: boolean } = {},
): ExportReadiness {
  const blockers: string[] = [];
  const warnings: string[] = [];
  for (const i of report.issues) {
    if (i.severity === 'error') blockers.push(`[${i.code}] ${i.message}`);
    else if (i.severity === 'warning') warnings.push(`[${i.code}] ${i.message}`);
  }
  let pendingRefs = 0;
  for (const r of resolutions ?? []) {
    if (r.state === 'unresolved' || r.state === 'ambiguous') {
      pendingRefs++;
      const msg = `"${r.label}" (${r.state}): ${r.reasons.join(' ')}`;
      if (options.allowDraft) warnings.push(`[rascunho] ${msg}`);
      else blockers.push(msg);
    } else if (r.state === 'manual-unverified') {
      warnings.push(tx(`"${r.label}": referência manual não verificada. ${r.reasons.join(' ')}`, `"${r.label}": manual reference not verified. ${r.reasons.join(' ')}`));
    } else if (isPendingResolution(r)) {
      warnings.push(
        tx(
          `"${r.label}": baixada pelo Career Studio e ainda não vista pelo YARG. Atualize as músicas no YARG antes de jogar.`,
          `"${r.label}": downloaded by Career Studio and not yet seen by YARG. Refresh the songs in YARG before playing.`,
        ),
      );
    }
  }
  if (resolutions === null) warnings.push(tx('Referências não verificadas contra a biblioteca (nenhum songs.json carregado).', 'References not checked against the library (no songs.json loaded).'));
  return {
    canExport: blockers.length === 0,
    isDraft: Boolean(options.allowDraft) && pendingRefs > 0,
    blockers,
    warnings,
  };
}
