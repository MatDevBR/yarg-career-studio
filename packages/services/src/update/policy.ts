/** Regras de oferta de atualização (puras, testáveis): pular, adiar e instalação pendente. */
import { compareSemver, isValidSemver } from './semver.ts';

export interface UpdatePrefs {
  /** Verificar ao abrir o app (padrão: sim). */
  checkOnStartup: boolean;
  /** Versão que o usuário pediu para pular (só a verificação automática respeita). */
  skippedVersion: string | null;
  /** Gravado antes de rodar o instalador; se a versão não mudou na próxima abertura, a instalação falhou. */
  pendingInstall: { version: string; from: string; at: string } | null;
}

export const DEFAULT_UPDATE_PREFS: UpdatePrefs = { checkOnStartup: true, skippedVersion: null, pendingInstall: null };

/** Leitura tolerante: campos ausentes ou inválidos voltam ao padrão. */
export function normalizeUpdatePrefs(raw: unknown): UpdatePrefs {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const p = o['pendingInstall'] as Record<string, unknown> | null | undefined;
  return {
    checkOnStartup: typeof o['checkOnStartup'] === 'boolean' ? o['checkOnStartup'] : true,
    skippedVersion: typeof o['skippedVersion'] === 'string' && isValidSemver(o['skippedVersion']) ? o['skippedVersion'] : null,
    pendingInstall:
      p && typeof p === 'object' && typeof p['version'] === 'string' && typeof p['from'] === 'string' && typeof p['at'] === 'string'
        ? { version: p['version'], from: p['from'], at: p['at'] }
        : null,
  };
}

/** Há versão mais nova, e ela não foi pulada (a verificação manual ignora o "pular"). */
export function shouldOfferUpdate(current: string, available: string, prefs: UpdatePrefs, manual: boolean): boolean {
  if (!isValidSemver(current) || !isValidSemver(available)) return false;
  if (compareSemver(available, current) <= 0) return false;
  if (!manual && prefs.skippedVersion === available) return false;
  return true;
}

export type PendingInstallOutcome = 'none' | 'installed' | 'failed';

/** Na abertura: a instalação pendente terminou (versão atual ≥ alvo) ou falhou? */
export function pendingInstallOutcome(current: string, prefs: UpdatePrefs): PendingInstallOutcome {
  const p = prefs.pendingInstall;
  if (!p || !isValidSemver(p.version) || !isValidSemver(current)) return 'none';
  return compareSemver(current, p.version) >= 0 ? 'installed' : 'failed';
}
