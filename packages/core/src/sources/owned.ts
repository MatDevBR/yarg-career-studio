/**
 * Uma chart encontrada online já está com o usuário?
 *  - installed: o Career Studio já instalou esta chart (mesmo provedor + chartId, ou mesmo md5);
 *  - same-chart: a biblioteca tem artista, título e charter iguais (comparação normalizada, sem rich text);
 *  - other-version: a biblioteca tem a mesma música (artista e título) com outro charter.
 * É só uma indicação para a interface: a identidade exata (SongTuple) continua vindo do scan do arquivo.
 */
import { stripRichTextTags } from '../scan/richtext.ts';
import { artistKey, titleKey } from '../catalog/match.ts';
import { normalizeForSearch } from '../library/normalize.ts';
import type { ChartProviderId, RemoteChart } from './types.ts';

export type Ownership = 'installed' | 'same-chart' | 'other-version';

export interface OwnedSong {
  name: string;
  artist: string;
  charter: string | null;
}

export interface InstalledChartRef {
  provider: ChartProviderId;
  chartId: number;
  md5: string;
}

const clean = (s: string | null | undefined) => stripRichTextTags(s ?? '');
const songKey = (artist: string, title: string) => `${artistKey(clean(artist))}\u0000${titleKey(clean(title))}`;
const charterKey = (c: string | null | undefined) => normalizeForSearch(clean(c));

export class OwnedIndex {
  private readonly bySong = new Map<string, Set<string>>();
  private readonly installedIds = new Set<string>();
  private readonly installedMd5 = new Set<string>();

  constructor(library: readonly OwnedSong[], installed: readonly InstalledChartRef[] = []) {
    for (const s of library) {
      const k = songKey(s.artist, s.name);
      const set = this.bySong.get(k) ?? new Set<string>();
      set.add(charterKey(s.charter));
      this.bySong.set(k, set);
    }
    for (const i of installed) {
      this.installedIds.add(`${i.provider}:${i.chartId}`);
      this.installedMd5.add(i.md5.toLowerCase());
    }
  }

  of(c: RemoteChart): Ownership | null {
    if (this.installedIds.has(`${c.provider}:${c.chartId}`) || this.installedMd5.has(c.md5.toLowerCase())) return 'installed';
    const charters = this.bySong.get(songKey(c.artist, c.title));
    if (!charters) return null;
    return charters.has(charterKey(c.charter)) ? 'same-chart' : 'other-version';
  }
}
