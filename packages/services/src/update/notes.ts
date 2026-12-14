/**
 * Notas da versão como TEXTO PURO. O feed pode trazer HTML (GitHub) ou markdown (latest.yml);
 * a interface nunca renderiza HTML vindo da rede — tudo vira texto aqui, no processo principal.
 */
import { compareSemver, isValidSemver } from './semver.ts';

const MAX_NOTES = 20_000;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k.startsWith('#x')) return safeChar(parseInt(k.slice(2), 16), m);
    if (k.startsWith('#') && k !== '#39') return safeChar(parseInt(k.slice(1), 10), m);
    return ENTITIES[k] ?? m;
  });
}

function safeChar(code: number, fallback: string): string {
  if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return fallback;
  return String.fromCodePoint(code);
}

/** HTML/markdown → texto: quebras de bloco viram linhas, itens de lista viram "• ". */
export function notesToText(input: string): string {
  let s = String(input ?? '');
  if (/<[a-z!/][^>]*>/i.test(s)) {
    s = s
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/(p|div|h[1-6]|ul|ol|pre|blockquote)>/gi, '\n')
      .replace(/<h[1-6][^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, '');
    s = decodeEntities(s);
  }
  s = s
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s.length > MAX_NOTES ? s.slice(0, MAX_NOTES) + '\n…' : s;
}

/** releaseNotes do electron-updater: string ou lista { version, note } (changelog completo). */
export function releaseNotesText(notes: unknown, currentVersion: string): string {
  if (typeof notes === 'string') return notesToText(notes);
  if (!Array.isArray(notes)) return '';
  const items = notes
    .filter((n): n is { version: string; note: unknown } => !!n && typeof n === 'object' && typeof (n as { version?: unknown }).version === 'string')
    .filter((n) => !isValidSemver(n.version) || !isValidSemver(currentVersion) || compareSemver(n.version, currentVersion) > 0)
    .map((n) => `${n.version}\n${notesToText(typeof n.note === 'string' ? n.note : '')}`);
  return notesToText(items.join('\n\n'));
}
