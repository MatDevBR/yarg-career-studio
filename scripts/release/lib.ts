/** Funções puras dos scripts de release (testadas em version.test.ts). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '..', '..');

/** package.json do repositório: raiz + workspaces. A raiz é a fonte da versão. */
export const PACKAGE_FILES = ['package.json', 'packages/core/package.json', 'packages/host/package.json', 'packages/services/package.json', 'packages/cli/package.json', 'apps/desktop/package.json'];

export function readVersions(root = ROOT): Record<string, string> {
  return Object.fromEntries(PACKAGE_FILES.map((f) => [f, JSON.parse(readFileSync(join(root, f), 'utf8')).version as string]));
}

/**
 * Seção do CHANGELOG de uma versão: o texto entre "## [versão]" e o próximo "## [".
 * Retorna null se a versão não tiver seção.
 */
export function changelogSection(changelog: string, version: string): string | null {
  const lines = changelog.replace(/\r\n?/g, '\n').split('\n');
  const head = new RegExp(`^##\\s*\\[${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s*\[/.test(l));
  const body = (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
  return body || null;
}

export interface LatestYmlExe {
  url: string;
  sha512: string;
}

/** Lê o instalador (.exe) do latest.yml gerado pelo electron-builder (formato fixo, sem dependência de YAML). */
export function latestYmlExe(yml: string): LatestYmlExe | null {
  const text = yml.replace(/\r\n?/g, '\n');
  const m = /^\s*-\s*url:\s*['"]?([^'"\n]+\.exe)['"]?\s*\n\s*sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?/m.exec(text);
  return m ? { url: m[1]!.trim(), sha512: m[2]! } : null;
}

export function latestYmlVersion(yml: string): string | null {
  return /^version:\s*['"]?([^'"\n]+)['"]?\s*$/m.exec(yml.replace(/\r\n?/g, '\n'))?.[1]?.trim() ?? null;
}

/**
 * Acrescenta ao latest.yml a assinatura e as notas (texto). Campos já existentes com esses nomes
 * são substituídos. As notas viram um bloco literal YAML ("|-"), indentado — qualquer texto é seguro.
 */
export function withSignatureAndNotes(yml: string, signature: string, notes: string | null): string {
  const lines = yml.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const out: string[] = [];
  let skipping = false;
  for (const l of lines) {
    if (/^(ycsSignature|releaseNotes):/.test(l)) {
      skipping = true;
      continue;
    }
    if (skipping && /^\s/.test(l)) continue;
    skipping = false;
    out.push(l);
  }
  out.push(`ycsSignature: ${signature}`);
  if (notes) out.push('releaseNotes: |-', ...notes.replace(/\r\n?/g, '\n').split('\n').map((l) => (l ? `  ${l}` : '')));
  return out.join('\n') + '\n';
}
