/** Monta o `ChartWant` a partir das fontes que já existem no app. */
import { stripRichTextTags } from '../scan/richtext.ts';
import type { GameTemplate, TargetInstrument, TemplateSong } from '../catalog/template.ts';
import type { ChartWant } from './types.ts';

/** Música de um template do Game Careers. */
export function wantFromTemplateSong(song: TemplateSong, instrument: TargetInstrument, originHints?: ChartWant['originHints']): ChartWant {
  return {
    title: song.title,
    artist: song.artist,
    aliases: { titles: [...song.aliases.titles], artists: [...song.aliases.artists] },
    originalArtist: song.originalArtist,
    version: song.version,
    year: song.year,
    instrument,
    ...(originHints ? { originHints } : {}),
  };
}

/** Música de uma campanha personalizada ou importada (SongTuple do preset). */
export function wantFromTuple(tuple: { Artist: string; Title: string }, instrument: TargetInstrument): ChartWant {
  return { title: stripRichTextTags(tuple.Title), artist: stripRichTextTags(tuple.Artist), instrument };
}

/** Texto de busca para o provedor: título e artista principal, sem marcadores entre parênteses. */
export function searchText(want: ChartWant): string {
  const title = want.title.replace(/[([{][^)\]}]*[)\]}]/g, ' ');
  return `${title} ${want.artist}`.replace(/\s+/g, ' ').trim();
}

/**
 * Ícones de origem do Encore confirmados para cada jogo (campos icon + packName vistos juntos em
 * respostas reais, dez/2026). O sources.clonehero.net/icons.json só lista nomes de arquivo, sem dizer o
 * jogo; por isso nenhum outro ícone é deduzido do nome. Os demais jogos dependem do packName.
 */
export const VERIFIED_ORIGIN_ICONS: Readonly<Record<string, readonly string[]>> = {
  'gh3-legends-of-rock': ['gh3'],
  'gh-smash-hits': ['ghsh'],
  'guitar-hero-live': ['ghl'],
};

/** Dicas de origem de um jogo: o título (comparado ao packName, sem pontuação) e os ícones confirmados. */
export function originHintsFor(template: Pick<GameTemplate, 'id' | 'game'>): NonNullable<ChartWant['originHints']> {
  return { icons: [...(VERIFIED_ORIGIN_ICONS[template.id] ?? [])], packNames: [template.game.title] };
}
