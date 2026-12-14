/**
 * RhythmVerse: só "abrir no navegador + copiar a busca".
 *
 * Verificado em dez/2026: não há API pública (a página "about" diz que ela virá, com tokens), o robots.txt
 * proíbe tudo e os arquivos ficam em hosts de terceiros. Por isso o app não consulta o site: abre a página
 * de músicas (formato Clone Hero, que o YARG lê) e copia "Artista - Título" para o usuário colar na busca.
 * Nenhum parâmetro de busca por URL foi confirmado, então nenhum é inventado.
 */
import { stripRichTextTags, type ChartWant } from '@ycs/core';

export const RHYTHMVERSE_SONGS_PAGE = 'https://rhythmverse.co/songfiles/game/ch';

export interface LinkOut {
  url: string;
  /** Texto para a área de transferência. */
  copyText: string;
}

export function rhythmVerseLink(want: Pick<ChartWant, 'title' | 'artist'>): LinkOut {
  const clean = (s: string) => stripRichTextTags(s).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  const artist = clean(want.artist);
  const title = clean(want.title);
  return { url: RHYTHMVERSE_SONGS_PAGE, copyText: artist ? `${artist} - ${title}` : title };
}
