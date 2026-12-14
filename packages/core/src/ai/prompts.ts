/**
 * Prompts do modo IA. Versionados: mudar o texto exige subir PROMPT_VERSION (o dossiê registra a versão).
 * Guia de estilo escrito para o app (não copia campanhas privadas do usuário).
 */
import type { ContextDepth, DossierSource } from './dossier.ts';
import { getLocale } from '../i18n.ts';
import { PLAN_VENUES } from './plan.ts';

export const PROMPT_VERSION = '2026-12-12.3';

/** Os prompts saem inteiros no idioma do app (o usuário em inglês copia um prompt todo em inglês). */
const isEn = () => getLocale() === 'en';

export interface PromptPair {
  system: string;
  user: string;
}

export interface LibraryFacts {
  artist: string;
  albums: { album: string; year: string | null; songs: number }[];
  songTitles: string[];
}

const HONESTY_PT = `Regras de honestidade:
- Não invente fatos, datas, álbuns, integrantes ou acontecimentos. Se não tiver certeza, diga que é incerto ou deixe em branco.
- Prefira menos informação correta a mais informação duvidosa.
- A lista de músicas da biblioteca do usuário é a verdade sobre quais charts existem; não sugira músicas fora dela.`;

const HONESTY_EN = `Honesty rules:
- Do not invent facts, dates, albums, members or events. If you are not sure, say it is uncertain or leave it blank.
- Prefer less correct information over more doubtful information.
- The song list from the user's library is the truth about which charts exist; do not suggest songs outside it.`;

export function honestyRules(): string {
  return isEn() ? HONESTY_EN : HONESTY_PT;
}

export function factsBlock(f: LibraryFacts): string {
  const albums = f.albums.map((a) => `- ${a.album}${a.year ? ` (${a.year})` : ''}: ${a.songs} chart(s)`).join('\n');
  if (isEn()) return `Artist: ${f.artist}\nAlbums in the user's library (from the charts' metadata; may contain errors):\n${albums || '- (no album in the metadata)'}\nSongs: ${f.songTitles.join('; ')}`;
  return `Artista: ${f.artist}\nÁlbuns presentes na biblioteca do usuário (segundo os metadados das charts; podem conter erros):\n${albums || '- (sem álbum nos metadados)'}\nMúsicas: ${f.songTitles.join('; ')}`;
}

/** Etapa (a): pesquisa em texto livre. Com web, o provedor anexa as fontes; o modelo não deve inventar URLs. */
export function researchPrompt(mode: ContextDepth, facts: LibraryFacts, gaps: string[], language: string): PromptPair {
  if (isEn()) {
    const scope =
      mode === 'deep'
        ? `Do a complete research on the band: discography (studio albums and years), eras and how the sound evolved, the visual aesthetic of each era (colors, imagery, outfits, covers), recurring lyrical themes and relevant historical events (formation, lineup changes, milestones).`
        : `Research ONLY these gaps in the current context:\n${gaps.map((g) => `- ${g}`).join('\n')}`;
    return {
      system: `You are a music researcher preparing factual context for a rhythm game campaign designer.\n${HONESTY_EN}\nWrite in ${language}. Do not write URLs in the text; sources are recorded automatically by the search tool.`,
      user: `${factsBlock(facts)}\n\n${scope}\n\nAnswer in running text organized in short topics. Clearly state what is uncertain.`,
    };
  }
  const scope =
    mode === 'deep'
      ? `Faça uma pesquisa completa sobre a banda: discografia (álbuns de estúdio e anos), eras e como a sonoridade evoluiu, estética visual de cada era (cores, imagens, figurinos, capas), temas recorrentes nas letras e acontecimentos históricos relevantes (formação, mudanças de integrantes, marcos).`
      : `Pesquise SOMENTE estas lacunas do contexto atual:\n${gaps.map((g) => `- ${g}`).join('\n')}`;
  return {
    system: `Você é um pesquisador musical que prepara contexto factual para um designer de campanhas de jogo de ritmo.\n${HONESTY_PT}\nEscreva em ${language}. Não escreva URLs no texto; as fontes são registradas automaticamente pela ferramenta de busca.`,
    user: `${factsBlock(facts)}\n\n${scope}\n\nResponda em texto corrido organizado por tópicos curtos. Indique claramente o que é incerto.`,
  };
}

/** Etapa (b): estruturação em JSON (sem ferramentas). */
export function structureDossierPrompt(facts: LibraryFacts, notes: string | null, sources: readonly DossierSource[], language: string, previous: unknown | null): PromptPair {
  if (isEn()) {
    const srcListEn = sources.length > 0 ? sources.map((s) => `${s.id}: ${s.title}`).join('\n') : '(none — no web research)';
    return {
      system: `You organize a band's context as JSON to create a career campaign in a rhythm game, where each era of the band becomes a chapter.\n${HONESTY_EN}
Fields:
- eras: career phases in chronological order, with albums, years, summary, mood, color palette, visual imagery/symbols and themes. Include the eras of the albums present in the library.
- confidence: "confirmed" only for what you are sure about (or what is in the research notes with a source); "uncertain" when likely; "unknown" when you don't know.
- sourceIds: use only ids from the provided source list (e.g. "S1"). Never create ids or URLs. Leave empty if there is no source.
- discography: known studio albums, with the name of the matching era.
- Use empty strings when you don't know. Write in ${language}.`,
      user: `${factsBlock(facts)}

Available sources:
${srcListEn}

${notes ? `Research notes:\n${notes}\n` : 'No research notes: use only your own knowledge and mark confidence carefully.\n'}${previous ? `\nPrevious context (update and correct it, keeping what was already right):\n${JSON.stringify(previous)}\n` : ''}`,
    };
  }
  const srcList = sources.length > 0 ? sources.map((s) => `${s.id}: ${s.title}`).join('\n') : '(nenhuma — sem pesquisa web)';
  return {
    system: `Você organiza o contexto de uma banda em JSON para criar uma campanha de carreira num jogo de ritmo, em que cada era da banda vira um capítulo.\n${HONESTY_PT}
Campos:
- eras: fases da carreira em ordem cronológica, com álbuns, anos, resumo, clima (mood), paleta de cores, imagens/símbolos visuais e temas. Inclua as eras dos álbuns presentes na biblioteca.
- confidence: "confirmed" só para o que você tem certeza (ou que está nas notas de pesquisa com fonte); "uncertain" quando provável; "unknown" quando não sabe.
- sourceIds: use apenas ids da lista de fontes fornecida (ex.: "S1"). Nunca crie ids nem URLs. Deixe vazio se não houver fonte.
- discography: álbuns de estúdio conhecidos, com o nome da era correspondente.
- Use strings vazias quando não souber. Escreva em ${language}.`,
    user: `${factsBlock(facts)}

Fontes disponíveis:
${srcList}

${notes ? `Notas de pesquisa:\n${notes}\n` : 'Sem notas de pesquisa: use apenas seu conhecimento e marque a confiança com cuidado.\n'}${previous ? `\nContexto anterior (atualize e corrija, mantendo o que já estava certo):\n${JSON.stringify(previous)}\n` : ''}`,
  };
}

export interface PlanOptions {
  chapters: 'auto' | number;
  encore: boolean;
  language: string;
  instructions: string;
}

/** Plano completo da campanha (JSON). */
export function planPrompt(artist: string, dossier: unknown | null, charts: readonly Record<string, string | number>[], options: PlanOptions): PromptPair {
  if (isEn()) return planPromptEn(artist, dossier, charts, options);
  const chapters =
    options.chapters === 'auto'
      ? 'Escolha a quantidade de capítulos (normalmente uma por era/álbum relevante; junte eras com poucas músicas).'
      : `Use exatamente ${options.chapters} capítulos${options.encore ? ' além do encore' : ''}.`;
  return {
    system: `Você é designer de campanhas de carreira para um jogo de ritmo (estilo Rock Band). Monte a melhor campanha possível com as charts que o jogador TEM, contando a trajetória da banda.
${HONESTY_PT}
Estrutura e estilo:
- Cada capítulo representa uma era/álbum da banda, em ordem cronológica, como uma turnê que cresce.
- Nomes de capítulo no formato "<Era/Álbum> — <subtítulo evocativo>".
- description: 1–2 frases que situam a era (clima, cores, o que muda na banda) e convidam a tocar.
- unlockText: 1 frase curta anunciando a chegada da nova era (mostrada quando o capítulo é liberado).
- completionText: 1 frase curta de encerramento que aponta para o próximo capítulo.
- O título da campanha segue "Rock Band: <Artista>" salvo instrução contrária; a descrição resume a jornada em 1–2 frases.
- Palcos (venueSize) crescem ao longo da campanha: ${PLAN_VENUES.join(' < ')}. O primeiro capítulo costuma ser Starter e o final Epic.
- Dentro de cada capítulo, ordene as músicas como um setlist: abra forte, varie a energia, deixe a mais marcante por último.
- ${options.encore ? 'Termine com um capítulo bônus (isBonus=true) de encore com 1–3 músicas especiais (singles fora das eras principais, colaborações, ao vivo).' : 'Não crie capítulo bônus.'}
- Use todas as músicas fornecidas, cada uma exatamente uma vez, referenciadas pelo campo "ref" (ex.: "s3"). Não invente refs.
- Uma música cujo álbum não pertence claramente a uma era pode ir para o capítulo mais coerente ou para o encore; explique em rationale.
- rationale: 1 frase explicando a escolha do capítulo (para o usuário revisar; não aparece no jogo).
- artPrompts: exatamente 3 conceitos de capa diferentes (label curto + prompt em inglês para um gerador de imagens), como se a campanha fosse uma edição de banda de Rock Band/Guitar Hero de verdade: (1) a banda tocando num palco grandioso, em figuras ilustradas com rostos estilizados ou na sombra (sem rosto fiel de pessoas reais); (2) os símbolos, cores e estética das eras da campanha; (3) a turnê final ou o maior palco da carreira. Descreva só o conceito (cena, cores, símbolos da banda, clima, composição). Não escreva regras de formato, texto ou logos: o app acrescenta o estilo e as restrições (sem logos oficiais, sem copiar capas).
- Escreva todos os textos (exceto os prompts de arte) em ${options.language}.`,
    user: `Artista: ${artist}
${chapters}
${options.instructions ? `Instruções do jogador: ${options.instructions}\n` : ''}
Contexto da banda:
${dossier ? JSON.stringify(dossier) : '(sem contexto salvo — use seu conhecimento com cautela e não invente)'}

Charts disponíveis (${charts.length}):
${charts.map((c) => JSON.stringify(c)).join('\n')}`,
  };
}

function planPromptEn(artist: string, dossier: unknown | null, charts: readonly Record<string, string | number>[], options: PlanOptions): PromptPair {
  const chapters =
    options.chapters === 'auto'
      ? 'Choose the number of chapters (usually one per relevant era/album; merge eras with few songs).'
      : `Use exactly ${options.chapters} chapters${options.encore ? ' plus the encore' : ''}.`;
  return {
    system: `You are a career campaign designer for a rhythm game (Rock Band style). Build the best possible campaign with the charts the player HAS, telling the story of the band.
${HONESTY_EN}
Structure and style:
- Each chapter represents an era/album of the band, in chronological order, like a tour that keeps growing.
- Chapter names in the format "<Era/Album> — <evocative subtitle>".
- description: 1–2 sentences that set the era (mood, colors, what changes in the band) and invite the player to play.
- unlockText: 1 short sentence announcing the arrival of the new era (shown when the chapter unlocks).
- completionText: 1 short closing sentence that points to the next chapter.
- The campaign title follows "Rock Band: <Artist>" unless instructed otherwise; the description sums up the journey in 1–2 sentences.
- Venues (venueSize) grow along the campaign: ${PLAN_VENUES.join(' < ')}. The first chapter is usually Starter and the last one Epic.
- Within each chapter, order the songs like a setlist: open strong, vary the energy, leave the most remarkable one for last.
- ${options.encore ? 'End with a bonus encore chapter (isBonus=true) with 1–3 special songs (singles outside the main eras, collaborations, live versions).' : 'Do not create a bonus chapter.'}
- Use every song provided, each exactly once, referenced by the "ref" field (e.g. "s3"). Do not invent refs.
- A song whose album does not clearly belong to an era can go to the most coherent chapter or to the encore; explain it in rationale.
- rationale: 1 sentence explaining the chapter choice (for the user to review; not shown in the game).
- artPrompts: exactly 3 different cover concepts (short label + an English prompt for an image generator), as if the campaign were a real Rock Band/Guitar Hero band edition: (1) the band playing on a grand stage, as illustrated figures with stylized or shadowed faces (no faithful likeness of real people); (2) the symbols, colors and aesthetics of the campaign's eras; (3) the final tour or the biggest stage of the career. Describe only the concept (scene, colors, band symbols, mood, composition). Do not write format, text or logo rules: the app adds the style and the restrictions (no official logos, no copied covers).
- Write all texts (except the art prompts) in ${options.language}.`,
    user: `Artist: ${artist}
${chapters}
${options.instructions ? `Player instructions: ${options.instructions}\n` : ''}
Band context:
${dossier ? JSON.stringify(dossier) : '(no saved context — use your knowledge carefully and do not invent)'}

Available charts (${charts.length}):
${charts.map((c) => JSON.stringify(c)).join('\n')}`,
  };
}

/** Fatos da biblioteca agregados a partir das charts selecionadas. */
export function libraryFactsOf(artist: string, charts: readonly { title: string; album: string | null; year: string | null }[]): LibraryFacts {
  const albums = new Map<string, { album: string; year: string | null; songs: number }>();
  for (const c of charts) {
    if (!c.album) continue;
    const cur = albums.get(c.album) ?? { album: c.album, year: c.year, songs: 0 };
    cur.songs++;
    albums.set(c.album, cur);
  }
  return {
    artist,
    albums: [...albums.values()].sort((a, b) => (a.year ?? '9999').localeCompare(b.year ?? '9999')),
    songTitles: [...new Set(charts.map((c) => c.title))],
  };
}
