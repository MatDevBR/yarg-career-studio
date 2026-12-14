/**
 * Versionamento semântico (MAJOR.MINOR.PATCH[-pré-release]) — só o necessário para o app:
 * validar, comparar e saber o canal (alpha/beta/rc/estável). Segue as regras de precedência
 * do semver 2.0 (pré-release < release; identificadores numéricos comparados como números).
 */
export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: (string | number)[];
}

const RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-.]+)?$/;

export function parseSemver(v: string): SemVer | null {
  const m = RE.exec(String(v ?? '').trim());
  if (!m) return null;
  const prerelease = m[4] ? m[4].split('.').map((p) => (/^(0|[1-9]\d*)$/.test(p) ? Number(p) : p)) : [];
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease };
}

export function isValidSemver(v: string): boolean {
  return parseSemver(v) !== null;
}

/** <0 se a < b, 0 se iguais, >0 se a > b. Versões inválidas lançam erro. */
export function compareSemver(a: string, b: string): number {
  const x = parseSemver(a);
  const y = parseSemver(b);
  if (!x || !y) throw new Error(`Versão inválida: ${!x ? a : b}`);
  for (const k of ['major', 'minor', 'patch'] as const) if (x[k] !== y[k]) return x[k] - y[k];
  if (!x.prerelease.length || !y.prerelease.length) return y.prerelease.length - x.prerelease.length;
  for (let i = 0; i < Math.max(x.prerelease.length, y.prerelease.length); i++) {
    const p = x.prerelease[i];
    const q = y.prerelease[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === 'number' && typeof q === 'number') return p - q;
    if (typeof p === 'number') return -1;
    if (typeof q === 'number') return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export type ReleaseChannel = 'alpha' | 'beta' | 'rc' | 'stable';

export function channelOf(v: string): ReleaseChannel {
  const tag = String(parseSemver(v)?.prerelease[0] ?? '').toLowerCase();
  if (!tag) return 'stable';
  if (tag.startsWith('alpha')) return 'alpha';
  if (tag.startsWith('beta')) return 'beta';
  return 'rc';
}
