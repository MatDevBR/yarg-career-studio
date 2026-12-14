/**
 * Prompts de arte no estilo das capas de jogos de ritmo (edições de banda de Rock Band / Guitar Hero).
 * O "brief" vem da campanha (título, descrição, capítulos, artistas) e, se houver, do dossiê da banda.
 * Regras fixas: sem logos oficiais, sem copiar capas, integrantes reais só estilizados (sem rosto fiel).
 */
import { normalizeForSearch } from '../library/normalize.ts';
import type { DossierContent } from './dossier.ts';
import { tx } from '../i18n.ts';

/** Fração mínima de músicas de um mesmo artista para tratar a campanha como "edição da banda". */
export const ARTIST_FOCUS_SHARE = 0.7;

export interface ArtProjectInfo {
  name: string | null;
  title: string | null;
  description: string | null;
  tiers: { name: string; isBonus: boolean; songs: { artist: string | null; genre?: string | null }[] }[];
}

export interface ArtEra {
  name: string;
  mood: string;
  palette: string[];
  imagery: string[];
}

export type ArtFocus = { kind: 'artist'; artist: string } | { kind: 'mix'; artists: string[]; artistCount: number };

export interface ArtBrief {
  title: string;
  description: string;
  focus: ArtFocus;
  chapters: string[];
  genres: string[];
  eras: ArtEra[];
}

export interface ArtConcept {
  label: string;
  prompt: string;
}

const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/**
 * Agrupa por nome normalizado e ordena por frequência. A grafia exibida é a variante com maiúsculas mais
 * frequente (charts diferentes escrevem "twenty one pilots" / "Twenty One Pilots").
 */
function ranked(values: (string | null | undefined)[]): { name: string; count: number }[] {
  const m = new Map<string, { count: number; variants: Map<string, number> }>();
  for (const v of values) {
    const k = normalizeForSearch(v);
    if (!k) continue;
    const cur = m.get(k) ?? { count: 0, variants: new Map<string, number>() };
    cur.count++;
    const name = v!.trim();
    cur.variants.set(name, (cur.variants.get(name) ?? 0) + 1);
    m.set(k, cur);
  }
  const score = (name: string, n: number) => (name !== name.toLowerCase() ? 1e6 : 0) + n;
  return [...m.values()]
    .map((g) => ({ name: [...g.variants].sort((a, b) => score(b[0], b[1]) - score(a[0], a[1]))[0]![0], count: g.count }))
    .sort((a, b) => b.count - a.count);
}

/** Monta o brief a partir da campanha; o dossiê só entra quando o foco é uma banda. */
export function artBriefOf(info: ArtProjectInfo, dossierFor: (artist: string) => DossierContent | null = () => null): ArtBrief {
  const songs = info.tiers.flatMap((t) => t.songs);
  const artists = ranked(songs.map((s) => s.artist));
  const top = artists[0];
  const focus: ArtFocus =
    top && songs.length > 0 && top.count / songs.length >= ARTIST_FOCUS_SHARE
      ? { kind: 'artist', artist: top.name }
      : { kind: 'mix', artists: artists.slice(0, 6).map((a) => a.name), artistCount: artists.length };
  const dossier = focus.kind === 'artist' ? dossierFor(focus.artist) : null;
  return {
    title: clip(info.name || info.title || 'Untitled campaign', 120),
    description: clip(info.description, 300),
    focus,
    chapters: info.tiers.filter((t) => !t.isBonus && t.name.trim()).slice(0, 10).map((t) => clip(t.name, 80)),
    genres: ranked(songs.map((s) => s.genre)).slice(0, 3).map((g) => g.name),
    eras: (dossier?.eras ?? []).slice(0, 6).map((e) => ({
      name: clip(e.name, 60),
      mood: clip(e.mood, 80),
      palette: e.palette.slice(0, 4).map((p) => clip(p, 30)),
      imagery: e.imagery.slice(0, 4).map((p) => clip(p, 40)),
    })),
  };
}

/** Sem pontuação final, para encaixar o texto do usuário no meio de uma frase. */
const bare = (s: string) => s.replace(/[\s.!?…;:,]+$/u, '');

function erasLine(b: ArtBrief): string {
  if (b.eras.length > 0) {
    return b.eras
      .map((e) => {
        const bits = [e.mood && `mood ${e.mood}`, e.palette.length && `colors ${e.palette.join(', ')}`, e.imagery.length && `symbols ${e.imagery.join(', ')}`].filter(Boolean);
        return bits.length ? `${e.name} (${bits.join('; ')})` : e.name;
      })
      .join(' | ');
  }
  return b.chapters.join(' | ');
}

/** 3 conceitos iniciais (editáveis) quando a IA não escreveu nenhum, ou fora do assistente. */
export function defaultArtConcepts(b: ArtBrief): ArtConcept[] {
  if (b.focus.kind === 'artist') {
    const a = b.focus.artist;
    return [
      { label: tx('Capa da banda', 'Band cover'), prompt: `${a} performing together on a huge stage, mid-song and full of energy, each member with their instrument, styled after the band's most iconic era; dramatic rim lights and smoke, the composition of a band-edition game cover.` },
      { label: 'Eras', prompt: `A bold montage of ${a}'s eras flowing from one side to the other, each era shown through its colors and visual symbols${b.eras.length ? ` (${b.eras.map((e) => e.name).join(', ')})` : b.chapters.length ? ` (${b.chapters.slice(0, 6).join(', ')})` : ''}, unified by stage lighting.` },
      { label: tx('Turnê final', 'Final tour'), prompt: `The final show of ${a}'s world tour seen from the crowd: a monumental arena stage, giant light rig and screens with the band's visual motifs, the band small and heroic at center under a wall of light.` },
    ];
  }
  const theme = bare(b.description) || b.title;
  return [
    { label: tx('Capa do jogo', 'Game cover'), prompt: `A fictional rock band performing at the climax of a show, embodying the spirit of "${b.title}": ${theme}. Heroic poses, instruments up, dramatic lights — the classic cover shot of a rhythm game.` },
    { label: tx('Tema do título', 'Title theme'), prompt: `Iconic key art built from the theme of "${b.title}"${b.description ? ` (${bare(b.description)})` : ''}: a striking central symbol, guitars and drums woven into the scene, stage lights cutting through haze.` },
    { label: tx('Palco lendário', 'Legendary stage'), prompt: `A legendary concert venue at night packed with fans, a giant stage with pyrotechnics and lasers, the feeling of reaching the top in "${b.title}".` },
  ];
}

export interface FinalizeArtOptions {
  includeTitle?: boolean;
}

/** Prompt final enviado ao gerador (ou copiado para o chatbot): estilo de capa + foco da campanha + conceito + regras fixas. */
export function finalizeArtPrompt(prompt: string, brief: ArtBrief | null = null, options: FinalizeArtOptions = {}): string {
  const lines: string[] = [];
  lines.push(brief ? `Cover art for a fan-made rhythm game career campaign titled "${brief.title}".` : 'Cover art for a fan-made rhythm game career campaign.');
  const games = brief?.focus.kind === 'mix' ? 'the main Guitar Hero and Rock Band games' : 'the band editions of Guitar Hero and Rock Band';
  lines.push(
    `Style: the cover and key art of 2000s–2010s rhythm games such as ${games} — bold illustrated look (painted / inked, high detail), dramatic stage lighting, high energy, instruments prominent, strong silhouettes and a heroic composition.`,
  );
  if (brief?.focus.kind === 'artist') {
    const a = brief.focus.artist;
    lines.push(`Make it feel as if it were the official band edition for ${a}: use the band's visual identity${brief.eras.length || brief.chapters.length ? ` across its eras — ${erasLine(brief)}` : ''}.`);
    lines.push(`If band members appear, draw them as stylized illustrated figures defined by lineup, instruments, outfits and the era's look; faces stylized, in shadow or turned away — not a faithful likeness of real people.`);
  } else if (brief) {
    const ctx = [brief.description && `Theme: ${bare(brief.description)}`, brief.chapters.length && `Chapters: ${brief.chapters.join(' | ')}`, brief.genres.length && `Genres: ${brief.genres.join(', ')}`].filter(Boolean);
    lines.push(`This is a hypothetical game, not about a single band: build the visual theme from the title${ctx.length ? ` and this content — ${ctx.join('. ')}` : ''}. Any band shown is fictional.`);
  }
  const concept = prompt.trim();
  if (concept) lines.push(`Concept: ${concept}`);
  const text =
    options.includeTitle && brief
      ? `render the title "${brief.title}" exactly once, as bold cover-logo typography in the lower third; no other text, no watermarks`
      : 'no text, no letters, no logos, no watermarks';
  lines.push(
    `Requirements: wide 16:9 image used as a video game career menu background; keep the upper area darker and uncluttered because the game overlays its own title and description there (and darkens the image); ${text}; do not copy the official Rock Band, Guitar Hero or band logos; do not reproduce any existing album or game cover; original artwork.`,
  );
  return lines.join('\n\n');
}
