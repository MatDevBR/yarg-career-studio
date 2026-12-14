/**
 * Templates de carreira de jogos (Game Careers): estrutura pesquisada de um jogo de ritmo
 * (tiers, ordem, encores, bônus, regras de desbloqueio), sem músicas, charts nem imagens.
 *
 * Um template é só dados (JSON em `catalog/games/`). Adicionar um jogo = adicionar um arquivo:
 * nada no código depende de um jogo específico. O formato é versionado (`formatVersion`) e o
 * campo `kind` já separa recriações de jogos de campanhas da comunidade (compartilhamento futuro).
 *
 * Regras de fidelidade: o que não foi confirmado em fonte vai para `unverified`; o que o YARG não
 * reproduz vai para `adaptations`. Nunca preencher lacunas com suposições.
 */
import { DEFAULT_PROFILE, NOMINAL_STARS_PER_SONG } from '../compat/builds.ts';
import { tx } from '../i18n.ts';

export const TEMPLATE_FORMAT = 'ycs-game-career';
export const TEMPLATE_FORMAT_VERSION = 1;

export interface LocalText {
  pt: string;
  en: string;
}

/** Instrumentos-alvo que o usuário escolhe para conferir compatibilidade das charts. */
export const TARGET_INSTRUMENTS = ['any', 'guitar', 'bass', 'rhythm', 'drums', 'pro-drums', 'five-lane-drums', 'keys', 'pro-keys', 'vocals', 'harmonies'] as const;
export type TargetInstrument = (typeof TARGET_INSTRUMENTS)[number];

export const SONG_ROLES = ['song', 'encore', 'battle', 'bonus'] as const;
export type SongRole = (typeof SONG_ROLES)[number];

export const CAREER_STRUCTURES = ['original', 'reconstructed', 'adapted'] as const;
/**
 * original: tiers e ordem documentados em fonte.
 * reconstructed: agrupamento documentado (ex.: local de cada música), ordem dos capítulos deduzida da história.
 * adapted: estrutura criada pelo Career Studio (o jogo não tem carreira tradicional ou ela não está documentada).
 */
export type CareerStructure = (typeof CAREER_STRUCTURES)[number];

/**
 * Requisito ORIGINAL de um tier, relativo à estrutura do jogo. O compilador converte para o
 * formato do YARG (UnlockCriteria cumulativo na carreira) depois de remover as músicas ausentes.
 */
export type TierRequirement =
  | { kind: 'start' }
  /** Concluir N músicas (ou todas) do tier principal anterior. Só em carreiras por músicas. */
  | { kind: 'previous-tier'; complete: 'all' | number }
  /** Concluir todas as músicas de todos os tiers principais (ex.: liberado ao terminar a carreira). */
  | { kind: 'all-main' }
  /** Média de estrelas por música principal anterior (0 < x ≤ 5). Só em carreiras por estrelas. */
  | { kind: 'stars-per-song'; value: number }
  /** Total de estrelas documentado no jogo, válido para `outOfSongs` músicas principais anteriores. */
  | { kind: 'stars'; value: number; outOfSongs: number };

export interface TemplateSong {
  id: string;
  title: string;
  artist: string;
  /** Versão relevante (ex.: "Live", "cover", "re-recording"). Só informativo. */
  version: string | null;
  /** Artista original quando o jogo usa cover/regravação: charts dele contam como PROVÁVEIS. */
  originalArtist: string | null;
  year: number | null;
  /** Nomes alternativos aceitos como correspondência exata. */
  aliases: { titles: string[]; artists: string[] };
  role: SongRole;
  required: boolean;
  note: LocalText | null;
}

export interface TemplateTier {
  id: string;
  /** Nome original do tier/capítulo (não traduzido). */
  name: string;
  venue: string | null;
  venueSize: string;
  isBonus: boolean;
  requirement: TierRequirement;
  note: LocalText | null;
  songs: TemplateSong[];
}

export interface TemplateCareer {
  id: string;
  label: LocalText;
  /** Instrumento da carreira original; null = qualquer instrumento / banda. */
  instrument: TargetInstrument | null;
  platforms: string[];
  /** Como o jogo libera os tiers: concluindo músicas ou acumulando estrelas. */
  unlock: 'songs' | 'stars';
  structure: CareerStructure;
  note: LocalText | null;
  tiers: TemplateTier[];
}

export interface TemplateAdaptation {
  id: string;
  original: LocalText;
  adapted: LocalText;
}

export interface TemplateSource {
  url: string;
  title: string;
  accessed: string;
}

/** Pacote de DLC como a fonte registra (nome do pacote ou single e data de lançamento). */
export interface TemplateDlcPack {
  id: string;
  name: string;
  /** Data de lançamento na fonte: AAAA-MM-DD ou AAAA-MM. */
  released: string;
  songs: TemplateSong[];
}

/**
 * Músicas baixáveis do jogo (opcional). Viram capítulos à parte, um por ano de lançamento, só se o
 * usuário escolher. Nunca contam para o % principal nem bloqueiam o modo Fiel.
 */
export interface TemplateDlc {
  platforms: string[];
  note: LocalText | null;
  packs: TemplateDlcPack[];
}

export interface GameTemplate {
  format: typeof TEMPLATE_FORMAT;
  formatVersion: number;
  kind: 'game-recreation' | 'community';
  id: string;
  revision: number;
  unofficial: boolean;
  game: {
    title: string;
    shortTitle: string;
    franchise: string;
    year: number;
    developer: string;
    platforms: string[];
    platformReference: string;
    description: LocalText;
  };
  art: { accent: string; coverHint: string | null };
  careers: TemplateCareer[];
  adaptations: TemplateAdaptation[];
  unverified: LocalText[];
  sources: TemplateSource[];
  /** DLCs documentadas do jogo; null quando o template não traz (ou a fonte não documenta). */
  dlc: TemplateDlc | null;
  /** Campos desconhecidos da raiz (versões futuras do formato), preservados. */
  extra: Record<string, unknown>;
}

export interface TemplateIssue {
  path: string;
  message: string;
}

export interface TemplateParseResult {
  template: GameTemplate | null;
  issues: TemplateIssue[];
}

export const FRANCHISES: readonly { id: string; label: string }[] = [
  { id: 'guitar-hero', label: 'Guitar Hero' },
  { id: 'rock-band', label: 'Rock Band' },
  { id: 'other', label: 'Other' },
];

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DLC_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;
const ROOT_KEYS = new Set(['format', 'formatVersion', 'kind', 'id', 'revision', 'unofficial', 'game', 'art', 'careers', 'adaptations', 'unverified', 'sources', 'dlc', '$schema']);
const VENUES = DEFAULT_PROFILE.enums.VenueSize;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Valida e normaliza um template. Nunca lança: problemas viram issues e o template fica null. */
export function parseGameTemplate(input: unknown): TemplateParseResult {
  const issues: TemplateIssue[] = [];
  const bad = (path: string, message: string) => {
    issues.push({ path, message });
  };

  const text = (o: Obj, key: string, path: string, opts: { optional?: boolean; max?: number } = {}): string => {
    const v = o[key];
    if (v === undefined || v === null) {
      if (!opts.optional) bad(`${path}.${key}`, tx('campo obrigatório ausente', 'required field missing'));
      return '';
    }
    if (typeof v !== 'string' || (!opts.optional && v.trim() === '')) {
      bad(`${path}.${key}`, tx('deve ser um texto não vazio', 'must be a non-empty string'));
      return '';
    }
    if (v.length > (opts.max ?? 300)) bad(`${path}.${key}`, tx('texto longo demais', 'text too long'));
    return v.trim();
  };
  const optText = (o: Obj, key: string, path: string, max?: number): string | null => {
    const v = text(o, key, path, { optional: true, ...(max ? { max } : {}) });
    return v === '' ? null : v;
  };
  const local = (v: unknown, path: string, required: boolean): LocalText | null => {
    if (v === undefined || v === null) {
      if (required) bad(path, tx('texto PT/EN obrigatório', 'PT/EN text required'));
      return null;
    }
    if (!isObj(v) || typeof v['pt'] !== 'string' || typeof v['en'] !== 'string' || !v['pt'].trim() || !v['en'].trim()) {
      bad(path, tx('esperado { "pt": "...", "en": "..." }', 'expected { "pt": "...", "en": "..." }'));
      return null;
    }
    if (v['pt'].length > 1500 || v['en'].length > 1500) bad(path, tx('texto longo demais', 'text too long'));
    return { pt: v['pt'].trim(), en: v['en'].trim() };
  };
  const id = (o: Obj, path: string, seen?: Set<string>): string => {
    const v = o['id'];
    if (typeof v !== 'string' || !ID_RE.test(v)) {
      bad(`${path}.id`, tx('id inválido (use minúsculas, números e hífen)', 'invalid id (use lowercase letters, digits and hyphens)'));
      return '';
    }
    if (seen) {
      if (seen.has(v)) bad(`${path}.id`, tx(`id repetido: ${v}`, `duplicate id: ${v}`));
      seen.add(v);
    }
    return v;
  };
  const strings = (v: unknown, path: string): string[] => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x.trim())) {
      bad(path, tx('esperada uma lista de textos', 'expected a list of strings'));
      return [];
    }
    return (v as string[]).map((x) => x.trim());
  };
  const int = (v: unknown, path: string, min: number, max: number): number => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
      bad(path, tx(`deve ser um inteiro entre ${min} e ${max}`, `must be an integer between ${min} and ${max}`));
      return min;
    }
    return v;
  };

  const song = (sr: unknown, sp: string, songIds: Set<string>, isBonus: boolean): TemplateSong => {
    const s = isObj(sr) ? sr : (bad(sp, tx('esperado um objeto', 'expected an object')), {});
    const role = (SONG_ROLES as readonly string[]).includes(s['role'] as string) ? (s['role'] as SongRole) : s['role'] === undefined ? 'song' : (bad(`${sp}.role`, tx('use song, encore, battle ou bonus', 'use song, encore, battle or bonus')), 'song' as const);
    const al = isObj(s['aliases']) ? s['aliases'] : {};
    const year = s['year'] === undefined || s['year'] === null ? null : int(s['year'], `${sp}.year`, 1900, 2100);
    return {
      id: id(s, sp, songIds),
      title: text(s, 'title', sp, { max: 200 }),
      artist: text(s, 'artist', sp, { max: 200 }),
      version: optText(s, 'version', sp, 120),
      originalArtist: optText(s, 'originalArtist', sp, 200),
      year,
      aliases: { titles: strings(al['titles'], `${sp}.aliases.titles`), artists: strings(al['artists'], `${sp}.aliases.artists`) },
      role,
      required: s['required'] === undefined ? !isBonus && role !== 'bonus' : s['required'] === true,
      note: local(s['note'], `${sp}.note`, false),
    };
  };

  if (!isObj(input)) return { template: null, issues: [{ path: '$', message: tx('o template deve ser um objeto JSON', 'the template must be a JSON object') }] };
  const o = input;
  if (o['format'] !== TEMPLATE_FORMAT) bad('format', tx(`esperado "${TEMPLATE_FORMAT}"`, `expected "${TEMPLATE_FORMAT}"`));
  const formatVersion = o['formatVersion'];
  if (formatVersion !== TEMPLATE_FORMAT_VERSION) {
    bad('formatVersion', typeof formatVersion === 'number' && formatVersion > TEMPLATE_FORMAT_VERSION
      ? tx(`feito para uma versão mais nova do Career Studio (formato ${formatVersion})`, `made for a newer Career Studio (format ${formatVersion})`)
      : tx(`esperado ${TEMPLATE_FORMAT_VERSION}`, `expected ${TEMPLATE_FORMAT_VERSION}`));
  }
  const kind = o['kind'] === undefined ? 'game-recreation' : o['kind'];
  if (kind !== 'game-recreation' && kind !== 'community') bad('kind', tx('use "game-recreation" ou "community"', 'use "game-recreation" or "community"'));
  const templateId = id(o, '$');
  const revision = int(o['revision'], 'revision', 1, 100000);
  if (o['unofficial'] !== true) bad('unofficial', tx('recriações são sempre não oficiais: use true', 'recreations are always unofficial: use true'));

  const g = isObj(o['game']) ? o['game'] : (bad('game', tx('campo obrigatório ausente', 'required field missing')), {});
  const game = {
    title: text(g, 'title', 'game', { max: 120 }),
    shortTitle: optText(g, 'shortTitle', 'game', 24) ?? '',
    franchise: text(g, 'franchise', 'game', { max: 40 }),
    year: int(g['year'], 'game.year', 1970, 2100),
    developer: text(g, 'developer', 'game', { max: 120 }),
    platforms: strings(g['platforms'], 'game.platforms'),
    platformReference: text(g, 'platformReference', 'game', { max: 300 }),
    description: local(g['description'], 'game.description', true) ?? { pt: '', en: '' },
  };
  if (!game.shortTitle) game.shortTitle = game.title.slice(0, 24);
  if (game.franchise && !ID_RE.test(game.franchise)) bad('game.franchise', tx('use um id (ex.: guitar-hero, rock-band, other)', 'use an id (e.g. guitar-hero, rock-band, other)'));

  const a = isObj(o['art']) ? o['art'] : {};
  const accent = typeof a['accent'] === 'string' && /^#[0-9a-fA-F]{6}$/.test(a['accent']) ? a['accent'] : '#7c5cff';
  if (a['accent'] !== undefined && accent !== a['accent']) bad('art.accent', tx('use uma cor #RRGGBB', 'use a #RRGGBB color'));
  const art = { accent, coverHint: optText(a, 'coverHint', 'art', 300) };
  // Templates nunca carregam imagens: capas vêm do usuário (ou de um provedor futuro).
  for (const k of Object.keys(a)) if (!['accent', 'coverHint'].includes(k)) bad(`art.${k}`, tx('campo não suportado (templates não incluem imagens)', 'unsupported field (templates do not include images)'));

  const careerIds = new Set<string>();
  const careersRaw = Array.isArray(o['careers']) ? o['careers'] : (bad('careers', tx('lista obrigatória', 'list required')), []);
  if (careersRaw.length === 0) bad('careers', tx('o template precisa de pelo menos uma carreira', 'the template needs at least one career'));
  const careers: TemplateCareer[] = careersRaw.map((cr, ci) => {
    const cp = `careers[${ci}]`;
    const c = isObj(cr) ? cr : (bad(cp, tx('esperado um objeto', 'expected an object')), {});
    const unlock = c['unlock'] === 'songs' || c['unlock'] === 'stars' ? c['unlock'] : (bad(`${cp}.unlock`, tx('use "songs" ou "stars"', 'use "songs" or "stars"')), 'songs' as const);
    const structure = (CAREER_STRUCTURES as readonly string[]).includes(c['structure'] as string) ? (c['structure'] as CareerStructure) : (bad(`${cp}.structure`, tx('use original, reconstructed ou adapted', 'use original, reconstructed or adapted')), 'adapted' as const);
    const instrument = c['instrument'] === null || c['instrument'] === undefined ? null : (TARGET_INSTRUMENTS as readonly string[]).includes(c['instrument'] as string) ? (c['instrument'] as TargetInstrument) : (bad(`${cp}.instrument`, tx('instrumento desconhecido', 'unknown instrument')), null);
    const tierIds = new Set<string>();
    const songIds = new Set<string>();
    const tiersRaw = Array.isArray(c['tiers']) ? c['tiers'] : (bad(`${cp}.tiers`, tx('lista obrigatória', 'list required')), []);
    if (tiersRaw.length === 0) bad(`${cp}.tiers`, tx('a carreira precisa de tiers', 'the career needs tiers'));
    let mainSeen = 0;
    const tiers: TemplateTier[] = tiersRaw.map((tr, ti) => {
      const tp = `${cp}.tiers[${ti}]`;
      const t = isObj(tr) ? tr : (bad(tp, tx('esperado um objeto', 'expected an object')), {});
      const isBonus = t['isBonus'] === true;
      const venueSize = typeof t['venueSize'] === 'string' ? t['venueSize'] : 'NotSpecified';
      if (!VENUES.includes(venueSize)) bad(`${tp}.venueSize`, tx(`palco inexistente na versão do YARG suportada: ${venueSize}`, `venue size not in the supported YARG version: ${venueSize}`));
      const requirement = parseRequirement(t['requirement'], `${tp}.requirement`, unlock, isBonus, mainSeen, bad);
      if (!isBonus) mainSeen++;
      const songsRaw = Array.isArray(t['songs']) ? t['songs'] : (bad(`${tp}.songs`, tx('lista obrigatória', 'list required')), []);
      if (songsRaw.length === 0) bad(`${tp}.songs`, tx('tier sem músicas', 'tier has no songs'));
      const songs: TemplateSong[] = songsRaw.map((sr, si) => song(sr, `${tp}.songs[${si}]`, songIds, isBonus));
      return {
        id: id(t, tp, tierIds),
        name: text(t, 'name', tp, { max: 80 }),
        venue: optText(t, 'venue', tp, 120),
        venueSize,
        isBonus,
        requirement,
        note: local(t['note'], `${tp}.note`, false),
        songs,
      };
    });
    if (mainSeen === 0 && tiers.length > 0) bad(`${cp}.tiers`, tx('a carreira precisa de pelo menos um tier principal (não bônus)', 'the career needs at least one main (non-bonus) tier'));
    const first = tiers.find((t) => !t.isBonus);
    if (first && first.requirement.kind !== 'start') bad(`${cp}.tiers`, tx('o primeiro tier principal deve começar liberado ("start")', 'the first main tier must start unlocked ("start")'));
    return {
      id: id(c, cp, careerIds),
      label: local(c['label'], `${cp}.label`, true) ?? { pt: '', en: '' },
      instrument,
      platforms: strings(c['platforms'], `${cp}.platforms`),
      unlock,
      structure,
      note: local(c['note'], `${cp}.note`, false),
      tiers,
    };
  });

  const adaptations: TemplateAdaptation[] = (Array.isArray(o['adaptations']) ? o['adaptations'] : []).map((x, i) => {
    const p = `adaptations[${i}]`;
    const ad = isObj(x) ? x : (bad(p, tx('esperado um objeto', 'expected an object')), {});
    return { id: id(ad, p), original: local(ad['original'], `${p}.original`, true) ?? { pt: '', en: '' }, adapted: local(ad['adapted'], `${p}.adapted`, true) ?? { pt: '', en: '' } };
  });
  const unverified = (Array.isArray(o['unverified']) ? o['unverified'] : []).map((x, i) => local(x, `unverified[${i}]`, true) ?? { pt: '', en: '' });
  const sourcesRaw = Array.isArray(o['sources']) ? o['sources'] : [];
  if (sourcesRaw.length === 0) bad('sources', tx('informe as fontes usadas na pesquisa', 'list the sources used in the research'));
  const sources: TemplateSource[] = sourcesRaw.map((x, i) => {
    const p = `sources[${i}]`;
    const so = isObj(x) ? x : (bad(p, tx('esperado um objeto', 'expected an object')), {});
    const url = text(so, 'url', p, { max: 500 });
    if (url && !/^https:\/\//.test(url)) bad(`${p}.url`, tx('use um endereço https://', 'use an https:// address'));
    const accessed = text(so, 'accessed', p, { max: 10 });
    if (accessed && !/^\d{4}-\d{2}-\d{2}$/.test(accessed)) bad(`${p}.accessed`, tx('use AAAA-MM-DD', 'use YYYY-MM-DD'));
    return { url, title: text(so, 'title', p, { max: 300 }), accessed };
  });

  const parseDlc = (): TemplateDlc | null => {
    const v = o['dlc'];
    if (v === undefined || v === null) return null;
    if (!isObj(v)) {
      bad('dlc', tx('esperado um objeto', 'expected an object'));
      return null;
    }
    // Ids das músicas de DLC não podem repetir os do disco: as escolhas são guardadas por id.
    const discIds = new Set(careers.flatMap((c) => c.tiers.flatMap((t) => t.songs.map((x) => x.id))));
    const packIds = new Set<string>();
    const songIds = new Set<string>();
    const packsRaw = Array.isArray(v['packs']) ? v['packs'] : (bad('dlc.packs', tx('lista obrigatória', 'list required')), []);
    if (packsRaw.length === 0) bad('dlc.packs', tx('informe pelo menos um pacote', 'list at least one pack'));
    const packs = packsRaw.map((pr, pi): TemplateDlcPack => {
      const pp = `dlc.packs[${pi}]`;
      const p = isObj(pr) ? pr : (bad(pp, tx('esperado um objeto', 'expected an object')), {});
      const released = text(p, 'released', pp, { max: 10 });
      if (released && !DLC_DATE_RE.test(released)) bad(`${pp}.released`, tx('use AAAA-MM-DD ou AAAA-MM', 'use YYYY-MM-DD or YYYY-MM'));
      const songsRaw = Array.isArray(p['songs']) ? p['songs'] : (bad(`${pp}.songs`, tx('lista obrigatória', 'list required')), []);
      if (songsRaw.length === 0) bad(`${pp}.songs`, tx('pacote sem músicas', 'pack has no songs'));
      const songs = songsRaw.map((sr, si) => {
        const sp = `${pp}.songs[${si}]`;
        const x = song(sr, sp, songIds, true);
        if (x.id && discIds.has(x.id)) bad(`${sp}.id`, tx(`id já usado numa música do disco: ${x.id}`, `id already used by an on-disc song: ${x.id}`));
        return { ...x, role: 'bonus' as const, required: false };
      });
      return { id: id(p, pp, packIds), name: text(p, 'name', pp, { max: 160 }), released, songs };
    });
    return { platforms: strings(v['platforms'], 'dlc.platforms'), note: local(v['note'], 'dlc.note', false), packs };
  };
  const dlc = parseDlc();

  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (!ROOT_KEYS.has(k)) extra[k] = v;

  if (issues.length > 0) return { template: null, issues };
  return {
    template: {
      format: TEMPLATE_FORMAT,
      formatVersion: TEMPLATE_FORMAT_VERSION,
      kind: kind as GameTemplate['kind'],
      id: templateId,
      revision,
      unofficial: true,
      game,
      art,
      careers,
      adaptations,
      unverified,
      sources,
      dlc,
      extra,
    },
    issues,
  };
}

function parseRequirement(
  v: unknown,
  path: string,
  unlock: 'songs' | 'stars',
  isBonus: boolean,
  mainBefore: number,
  bad: (path: string, message: string) => void,
): TierRequirement {
  if (!isObj(v)) {
    bad(path, tx('requisito obrigatório', 'requirement required'));
    return { kind: 'start' };
  }
  const k = v['kind'];
  const needMain = () => {
    if (mainBefore === 0) bad(path, tx('não há tier principal antes deste', 'there is no main tier before this one'));
  };
  switch (k) {
    case 'start':
      return { kind: 'start' };
    case 'all-main':
      if (!isBonus) bad(path, tx('"all-main" só vale para tiers bônus', '"all-main" only applies to bonus tiers'));
      if (unlock !== 'songs') bad(path, tx('"all-main" exige carreira por músicas', '"all-main" requires a songs-based career'));
      return { kind: 'all-main' };
    case 'previous-tier': {
      if (unlock !== 'songs') bad(path, tx('"previous-tier" exige carreira por músicas', '"previous-tier" requires a songs-based career'));
      needMain();
      const c = v['complete'];
      if (c !== 'all' && !(typeof c === 'number' && Number.isInteger(c) && c >= 1 && c <= 100)) bad(`${path}.complete`, tx('use "all" ou um número de músicas', 'use "all" or a number of songs'));
      return { kind: 'previous-tier', complete: c === 'all' ? 'all' : typeof c === 'number' ? c : 'all' };
    }
    case 'stars-per-song': {
      if (unlock !== 'stars') bad(path, tx('"stars-per-song" exige carreira por estrelas', '"stars-per-song" requires a stars-based career'));
      needMain();
      const x = v['value'];
      if (!(typeof x === 'number' && x > 0 && x <= NOMINAL_STARS_PER_SONG)) bad(`${path}.value`, tx(`use um número entre 0 e ${NOMINAL_STARS_PER_SONG}`, `use a number between 0 and ${NOMINAL_STARS_PER_SONG}`));
      return { kind: 'stars-per-song', value: typeof x === 'number' ? x : 3 };
    }
    case 'stars': {
      if (unlock !== 'stars') bad(path, tx('"stars" exige carreira por estrelas', '"stars" requires a stars-based career'));
      needMain();
      const value = v['value'];
      const out = v['outOfSongs'];
      const okOut = typeof out === 'number' && Number.isInteger(out) && out >= 1;
      if (!okOut) bad(`${path}.outOfSongs`, tx('informe o número de músicas principais anteriores do jogo', 'give the number of earlier main songs in the game'));
      if (!(typeof value === 'number' && Number.isInteger(value) && value >= 0 && okOut && value <= (out as number) * NOMINAL_STARS_PER_SONG)) {
        bad(`${path}.value`, tx('total de estrelas inválido para o número de músicas', 'invalid star total for the number of songs'));
      }
      return { kind: 'stars', value: typeof value === 'number' ? value : 0, outOfSongs: okOut ? (out as number) : 1 };
    }
    default:
      bad(`${path}.kind`, tx('use start, previous-tier, all-main, stars-per-song ou stars', 'use start, previous-tier, all-main, stars-per-song or stars'));
      return { kind: 'start' };
  }
}

/** Texto no idioma atual. */
export function localText(t: LocalText | null | undefined, locale: 'pt-BR' | 'en'): string {
  if (!t) return '';
  return locale === 'en' ? t.en : t.pt;
}

/** Todas as músicas de uma carreira, na ordem do jogo. */
export function careerSongs(career: TemplateCareer): { tier: TemplateTier; song: TemplateSong }[] {
  return career.tiers.flatMap((tier) => tier.songs.map((song) => ({ tier, song })));
}

/** Capítulo de DLC: todas as músicas dos pacotes escolhidos lançados num ano. */
export interface DlcChapter {
  /** Id estável do capítulo ("dlc-2008"). */
  id: string;
  year: number;
  songs: { pack: TemplateDlcPack; song: TemplateSong }[];
}

/**
 * Agrupa os pacotes escolhidos (todos, se `packIds` for omitido) em capítulos por ano de lançamento,
 * em ordem de data; na mesma data, vale a ordem da fonte.
 */
export function dlcChapters(dlc: TemplateDlc | null, packIds?: ReadonlySet<string>): DlcChapter[] {
  if (!dlc) return [];
  const packs = dlc.packs
    .map((pack, i) => ({ pack, i }))
    .filter((x) => !packIds || packIds.has(x.pack.id))
    .sort((a, b) => (a.pack.released < b.pack.released ? -1 : a.pack.released > b.pack.released ? 1 : a.i - b.i));
  const byYear = new Map<number, DlcChapter>();
  for (const { pack } of packs) {
    const year = Number(pack.released.slice(0, 4));
    let ch = byYear.get(year);
    if (!ch) byYear.set(year, (ch = { id: `dlc-${year}`, year, songs: [] }));
    for (const song of pack.songs) ch.songs.push({ pack, song });
  }
  return [...byYear.values()];
}

/**
 * Capítulos de DLC como tiers bônus (liberados; o plano aplica a regra escolhida). Servem para a
 * conferência da biblioteca e para o plano usarem exatamente a mesma montagem.
 */
export function dlcTemplateTiers(dlc: TemplateDlc | null, packIds?: ReadonlySet<string>): TemplateTier[] {
  return dlcChapters(dlc, packIds).map((ch) => ({
    id: ch.id,
    name: `DLC ${ch.year}`,
    venue: null,
    venueSize: 'NotSpecified',
    isBonus: true,
    requirement: { kind: 'start' },
    note: null,
    songs: ch.songs.map((x) => x.song),
  }));
}

/** Pacote de cada música de DLC (songId → pacote). */
export function dlcPackOf(dlc: TemplateDlc | null): Map<string, TemplateDlcPack> {
  const out = new Map<string, TemplateDlcPack>();
  for (const p of dlc?.packs ?? []) for (const x of p.songs) out.set(x.id, p);
  return out;
}

/** Todas as músicas de DLC do template, na ordem dos capítulos. */
export function dlcSongs(dlc: TemplateDlc | null): { pack: TemplateDlcPack; song: TemplateSong }[] {
  return dlcChapters(dlc).flatMap((c) => c.songs);
}
