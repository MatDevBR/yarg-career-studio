/**
 * Resultado do scanner de pastas de músicas e sua conversão em referências.
 * A identidade (Artist/Title/Source/Charter) é calculada pelas MESMAS regras do YARG.Core
 * (docs/DISCOVERY.md §10); a proveniência fica marcada como "local-scan".
 */
import type { ConfirmedReference } from '../resolver/resolver.ts';
import type { ScannedMetadata } from './ini.ts';
import { stripRichTextTags } from './richtext.ts';

export * from './text.ts';
export * from './ini.ts';
export * from './dta.ts';
export * from './stfs.ts';
export * from './sng.ts';
export * from './richtext.ts';

export type ScanFormat = 'ini' | 'sng' | 'con' | 'con-extracted';

export interface ScannedSong extends ScannedMetadata {
  format: ScanFormat;
  /** Arquivo de origem (song.ini, .sng, CON ou songs.dta). */
  path: string;
  nodeName?: string;
}

export interface ScanError {
  path: string;
  message: string;
}

export interface ScanResult {
  roots: string[];
  scannedAt: string;
  songs: ScannedSong[];
  errors: ScanError[];
  stats: { ini: number; sng: number; con: number; conExtracted: number; uncertain: number };
}

/** Converte músicas escaneadas em referências (ignora as marcadas como incertas). */
export function scanToReferences(songs: readonly ScannedSong[]): ConfirmedReference[] {
  return songs
    .filter((s) => !s.uncertain)
    .map((s) => {
      const ref: ConfirmedReference = {
        identity: { Identifier: 'SongTuple', SongTuple: { Artist: s.artist, Title: s.name, Source: s.source, Charter: s.charter } },
        description: s.name,
        provenance: { kind: 'local-scan', file: s.path, note: s.format },
      };
      // O songs.json traz os textos sem tags; o jogo compara COM as tags (cores já convertidas).
      const exp = { artist: stripRichTextTags(s.artist), title: stripRichTextTags(s.name), charter: stripRichTextTags(s.charter) };
      if (exp.artist !== s.artist || exp.title !== s.name || exp.charter !== s.charter) ref.exportMatch = exp;
      return ref;
    });
}

export interface ScanAgreement {
  /** Referências confirmadas (no jogo) cuja música foi encontrada no scan com a mesma Source. */
  agree: number;
  /** Encontradas no scan com Source diferente da confirmada. */
  disagree: { title: string; confirmed: string; scanned: string; path: string }[];
  /** Referências confirmadas sem música correspondente no scan. */
  missing: string[];
}

/** Mede se o scanner reproduz as Sources já confirmadas no jogo (validação empírica da regra). */
export function compareScanWithConfirmed(scan: readonly ScannedSong[], confirmed: readonly ConfirmedReference[]): ScanAgreement {
  const out: ScanAgreement = { agree: 0, disagree: [], missing: [] };
  for (const ref of confirmed) {
    if (ref.identity.Identifier !== 'SongTuple') continue;
    const t = ref.identity.SongTuple;
    const hits = scan.filter((s) => s.artist === t.Artist && s.name === t.Title && s.charter === t.Charter);
    if (hits.length === 0) {
      out.missing.push(t.Title);
      continue;
    }
    const same = hits.find((s) => s.source.toLowerCase() === t.Source.toLowerCase());
    if (same) out.agree++;
    else out.disagree.push({ title: t.Title, confirmed: t.Source, scanned: hits[0]!.source, path: hits[0]!.path });
  }
  return out;
}
