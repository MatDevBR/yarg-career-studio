/**
 * Template + escolhas do usuário → plano verificável → preset (pelas operações normais do editor).
 *
 * O template guarda os requisitos ORIGINAIS de forma relativa ("conclua 4 músicas do tier anterior",
 * "média de 3 estrelas"). Aqui eles são recalculados sobre as músicas que realmente entram e
 * convertidos para o formato do YARG (UnlockCriteria cumulativo na carreira). A campanha só é
 * criada se todos os capítulos forem alcançáveis (analyzeProgression) — nunca sai uma carreira
 * impossível de concluir.
 */
import { NOMINAL_STARS_PER_SONG } from '../compat/builds.ts';
import { addSong, addTier, newCampaign, type SongIdentity } from '../career/ops.ts';
import { analyzeProgression } from '../career/progression.ts';
import type { CareerPresetDoc } from '../preset/doc.ts';
import { getLocale, tx } from '../i18n.ts';
import type { ResolutionState } from '../resolver/resolver.ts';
import type { InstrumentFit, SongMatch } from './match.ts';
import { careerSongs, dlcPackOf, dlcSongs, dlcTemplateTiers, localText, type GameTemplate, type TargetInstrument, type TemplateCareer, type TemplateDlc, type TemplateSong, type TemplateTier } from './template.ts';

/**
 * Estrelas por música exigida quando uma regra por músicas vira regra por estrelas (desbloqueio
 * por estrelas numa carreira por músicas, DLC "depois da carreira" numa carreira por estrelas).
 * Mesma média dos templates por estrelas (Beatles, LEGO).
 */
export const STARS_PER_REQUIRED_SONG = 3;

/** Quando os capítulos de DLC ficam liberados. */
export type DlcUnlock = 'start' | 'after-main';

/**
 * Como os capítulos liberam. 'game' = como no template; 'stars' = carreiras por músicas passam a
 * pedir STARS_PER_REQUIRED_SONG estrelas por música que o jogo exigia (as por estrelas não mudam).
 */
export type UnlockMode = 'game' | 'stars';

export interface DlcOptions {
  /** Pacotes escolhidos (ids de `template.dlc.packs`). Vazio = sem DLC. */
  packIds: ReadonlySet<string>;
  unlock: DlcUnlock;
}

export type CreationMode = 'faithful' | 'adapted';

export interface SongChoice {
  chartKey: string;
  title: string;
  artist: string;
  identity: SongIdentity | null;
  fit: InstrumentFit;
  /** exact/probable = correspondência confirmada da própria música; substitute = outra música. */
  kind: 'exact' | 'probable' | 'substitute';
  /** Estado da identificação na biblioteca (ambiguous = charts duplicadas: o YARG usaria a primeira). */
  state?: ResolutionState;
}

/** Texto do desbloqueio por músicas concluídas (vai para CustomUnlockText do preset). */
function completeText(need: number, avail: number, tierName: string): string {
  if (need === 1 && avail === 1) return tx(`Conclua a música de "${tierName}".`, `Complete the song of "${tierName}".`);
  if (need === avail) return tx(`Conclua as ${need} músicas de "${tierName}".`, `Complete all ${need} songs of "${tierName}".`);
  if (need === 1) return tx(`Conclua 1 música de "${tierName}".`, `Complete 1 song of "${tierName}".`);
  return tx(`Conclua ${need} músicas de "${tierName}".`, `Complete ${need} songs of "${tierName}".`);
}

function starsText(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? tx('Junte 1 estrela.', 'Earn 1 star.') : tx(`Junte ${n} estrelas.`, `Earn ${n} stars.`);
}

export interface PlanInput {
  template: GameTemplate;
  careerId: string;
  instrument: TargetInstrument;
  mode: CreationMode;
  /** songId → chart escolhida (ou null quando não há/ não foi escolhida). */
  choices: ReadonlyMap<string, SongChoice | null>;
  /** Músicas que o usuário decidiu deixar de fora (modo adaptado; no fiel só as opcionais). */
  skip?: ReadonlySet<string>;
  name?: string;
  /** DLCs como capítulos à parte (um por ano). Omitido = sem DLC. */
  dlc?: DlcOptions;
  /** Regra de desbloqueio. Omitido = 'game' (como no template). */
  unlock?: UnlockMode;
}

export type OmitReason = 'missing' | 'needs-identity' | 'incompatible' | 'skipped' | 'duplicate';

export interface OmittedSong {
  tierId: string;
  tierName: string;
  song: TemplateSong;
  reason: OmitReason;
}

export interface PlannedSong {
  song: TemplateSong;
  /** Nome do pacote, quando a música vem de DLC. */
  dlcPack?: string;
  choice: SongChoice & { identity: SongIdentity };
}

export interface PlannedTier {
  tier: TemplateTier;
  songs: PlannedSong[];
  unlockType: 'StarCount' | 'CompletionCount';
  criteria: number;
  unlockText: string | null;
  /** Capítulo de DLC (um por ano), fora da progressão principal. */
  isDlc?: boolean;
}

export interface GamePlanIssue {
  code: string;
  message: string;
  songId?: string;
}

export interface GameCareerPlan {
  template: GameTemplate;
  career: TemplateCareer;
  instrument: TargetInstrument;
  mode: CreationMode;
  name: string;
  tiers: PlannedTier[];
  omitted: OmittedSong[];
  removedTiers: string[];
  /** Ajustes feitos nesta criação (requisitos reduzidos, substituições…), já no idioma atual. */
  changes: string[];
  /** Impedem a criação. */
  blockers: GamePlanIssue[];
  /** Não impedem (ex.: compatibilidade com o instrumento não informada). */
  warnings: GamePlanIssue[];
  /** Músicas de DLC escolhidas que não entraram (não bloqueiam nem contam como omitidas do original). */
  dlcOmitted: OmittedSong[];
  /** Resumo da DLC incluída; null quando nenhuma foi escolhida. */
  dlc: { unlock: DlcUnlock; packs: number; songs: number; included: number; chapters: number } | null;
  /** Regra efetiva: 'stars' só quando uma carreira por músicas foi convertida. */
  unlockMode: UnlockMode;
}

export function careerOf(template: GameTemplate, careerId: string): TemplateCareer {
  const c = template.careers.find((x) => x.id === careerId);
  if (!c) throw new Error(tx(`Carreira não encontrada no template: ${careerId}`, `Career not found in the template: ${careerId}`));
  return c;
}

const REASON_TEXT = (): Record<OmitReason, string> => ({
  missing: tx('não está na biblioteca', 'not in the library'),
  'needs-identity': tx('chart sem identificação (Source) — identifique na Biblioteca', 'chart not identified (Source) — identify it in the Library'),
  incompatible: tx('a chart não tem o instrumento escolhido', 'the chart lacks the chosen instrument'),
  skipped: tx('ignorada por você', 'skipped by you'),
  duplicate: tx('a mesma chart já foi usada em outra música', 'the same chart is already used by another song'),
});

export function omitReasonText(reason: OmitReason): string {
  return REASON_TEXT()[reason];
}

const INSTRUMENT_LABEL = (): Record<TargetInstrument, string> => ({
  any: tx('qualquer instrumento', 'any instrument'),
  guitar: tx('Guitarra', 'Guitar'),
  bass: tx('Baixo', 'Bass'),
  rhythm: tx('Guitarra rítmica', 'Rhythm guitar'),
  drums: tx('Bateria', 'Drums'),
  'pro-drums': 'Pro Drums',
  'five-lane-drums': tx('Bateria 5 lanes', '5-lane drums'),
  keys: tx('Teclado', 'Keys'),
  'pro-keys': 'Pro Keys',
  vocals: tx('Vocais', 'Vocals'),
  harmonies: tx('Harmonias', 'Harmonies'),
});

export function instrumentLabel(i: TargetInstrument): string {
  return INSTRUMENT_LABEL()[i];
}

/** Nome padrão da campanha: jogo (+ carreira, se houver várias) (+ instrumento, se for outro). */
export function defaultCampaignName(template: GameTemplate, career: TemplateCareer, instrument: TargetInstrument): string {
  const parts = [template.game.title];
  if (template.careers.length > 1) parts.push(localText(career.label, getLocale()));
  if (instrument !== 'any' && instrument !== career.instrument) parts.push(instrumentLabel(instrument));
  return parts.join(' — ');
}

/** Decide o que entra, o que fica de fora e calcula os requisitos. Não lança por conteúdo. */
export function planGameCareer(input: PlanInput): GameCareerPlan {
  const { template, mode, instrument } = input;
  const career = careerOf(template, input.careerId);
  const skip = input.skip ?? new Set<string>();
  const blockers: GamePlanIssue[] = [];
  const warnings: GamePlanIssue[] = [];
  const omitted: OmittedSong[] = [];
  const changes: string[] = [];
  const usedCharts = new Map<string, string>();

  // DLC: capítulos sintéticos (bônus), um por ano, depois de todos os tiers do jogo.
  const dlcPick = input.dlc && template.dlc && input.dlc.packIds.size > 0 ? input.dlc : null;
  const packOf = dlcPackOf(template.dlc);
  const dlcTiers: TemplateTier[] = dlcPick ? dlcTemplateTiers(template.dlc, dlcPick.packIds) : [];
  const dlcOmitted: OmittedSong[] = [];
  const dlcTierIds = new Set(dlcTiers.map((t) => t.id));

  const kept = [...career.tiers, ...dlcTiers].map((tier) => {
    const isDlc = dlcTierIds.has(tier.id);
    const songs: PlannedSong[] = [];
    for (const song of tier.songs) {
      const choice = input.choices.get(song.id) ?? null;
      let reason: OmitReason | null = null;
      if (skip.has(song.id)) reason = 'skipped';
      else if (!choice) reason = 'missing';
      else if (!choice.identity) reason = 'needs-identity';
      else if (instrument !== 'any' && choice.fit === 'no') reason = 'incompatible';
      else if (usedCharts.has(choice.chartKey)) reason = 'duplicate';

      if (reason === null && choice?.identity) {
        usedCharts.set(choice.chartKey, song.id);
        songs.push({ song, choice: { ...choice, identity: choice.identity }, ...(isDlc ? { dlcPack: packOf.get(song.id)?.name ?? '' } : {}) });
        if (choice.kind === 'substitute') changes.push(tx(`"${song.title}" substituída por "${choice.title}" (${choice.artist}).`, `"${song.title}" replaced by "${choice.title}" (${choice.artist}).`));
        if (choice.state === 'ambiguous') {
          warnings.push({
            code: 'game.ambiguous',
            songId: song.id,
            message: tx(
              `"${song.title}": a biblioteca tem charts duplicadas com o mesmo Artista/Título/Charter; o YARG usaria a primeira que encontrar. A campanha fica com uma pendência para resolver na Revisão.`,
              `"${song.title}": the library has duplicate charts with the same Artist/Title/Charter; YARG would use the first one it finds. The campaign will have one pending item to resolve in Review.`,
            ),
          });
        }
        if (instrument !== 'any' && choice.fit === 'unknown') {
          warnings.push({ code: 'game.fit-unknown', songId: song.id, message: tx(`"${song.title}": a biblioteca não informa os instrumentos desta chart.`, `"${song.title}": the library does not list this chart's instruments.`) });
        }
        continue;
      }
      const r = reason ?? 'missing';
      // DLC ausente não é "música do original que ficou de fora": é um extra que não entrou.
      if (isDlc) {
        dlcOmitted.push({ tierId: tier.id, tierName: tier.name, song, reason: r });
        continue;
      }
      omitted.push({ tierId: tier.id, tierName: tier.name, song, reason: r });
      if (mode === 'faithful' && song.required) {
        blockers.push({
          code: `game.${r}`,
          songId: song.id,
          message: tx(`"${song.title}" (${song.artist}), em "${tier.name}": ${omitReasonText(r)}.`, `"${song.title}" (${song.artist}), in "${tier.name}": ${omitReasonText(r)}.`),
        });
      }
    }
    return { tier, songs };
  });

  const removedTiers = kept.filter((k) => k.songs.length === 0 && !dlcTierIds.has(k.tier.id)).map((k) => k.tier.name);
  const present = kept.filter((k) => k.songs.length > 0);
  if (!present.some((k) => !k.tier.isBonus)) {
    blockers.push({ code: 'game.empty', message: tx('Nenhuma música principal disponível: não há campanha para criar.', 'No main songs available: there is no campaign to create.') });
  }
  for (const name of removedTiers) changes.push(tx(`Capítulo "${name}" removido: ficou sem músicas.`, `Chapter "${name}" removed: it has no songs left.`));
  const omittedCount = omitted.length;
  if (mode === 'adapted' && omittedCount > 0) changes.push(tx(`${omittedCount} música(s) do jogo original ficaram de fora.`, `${omittedCount} song(s) from the original game were left out.`));

  // ---------------------------------------------------------------- requisitos
  // Carreira por músicas com desbloqueio por estrelas: o requisito é calculado em conclusões
  // (como no jogo) e multiplicado por STARS_PER_REQUIRED_SONG — "4 de 5" vira 12 estrelas.
  // Só converte quando há algo a converter (Green Day: todos os capítulos começam liberados).
  const hasRequirement = career.tiers.some((x) => x.requirement.kind === 'previous-tier' || x.requirement.kind === 'all-main') || dlcPick?.unlock === 'after-main';
  const toStars = career.unlock === 'songs' && input.unlock === 'stars' && hasRequirement;
  const effective: 'songs' | 'stars' = toStars ? 'stars' : career.unlock;
  const unlockType = effective === 'songs' ? 'CompletionCount' : 'StarCount';
  const fromCompletions = (n: number): { criteria: number; text: string | null } =>
    toStars ? { criteria: n * STARS_PER_REQUIRED_SONG, text: starsText(n * STARS_PER_REQUIRED_SONG) } : { criteria: n, text: null };
  if (toStars) {
    changes.push(tx(
      `Desbloqueio por estrelas: ${STARS_PER_REQUIRED_SONG} estrelas por música exigida (no jogo original, os capítulos liberam por músicas concluídas).`,
      `Unlock by stars: ${STARS_PER_REQUIRED_SONG} stars per required song (in the original game, chapters unlock by completed songs).`,
    ));
  }
  const mainPresent = present.filter((k) => !k.tier.isBonus).reduce((n, k) => n + k.songs.length, 0);
  const tiers: PlannedTier[] = [];
  let prevMain: PlannedTier | null = null;
  /** Requisito do último tier principal em conclusões (mesmo quando convertido para estrelas). */
  let prevCompletions = 0;
  let mainBefore = 0;
  let firstMain = true;
  for (const { tier, songs } of present) {
    const req = tier.requirement;
    let criteria = 0;
    let completions = 0;
    let unlockText: string | null = null;
    const isFirstMain = !tier.isBonus && firstMain;
    if (isFirstMain && req.kind !== 'start') {
      changes.push(tx(`"${tier.name}" passa a começar liberado: os capítulos anteriores ficaram sem músicas.`, `"${tier.name}" now starts unlocked: the earlier chapters have no songs left.`));
    } else if (req.kind === 'previous-tier' && prevMain) {
      const avail = prevMain.songs.length;
      const wanted = req.complete === 'all' ? avail : req.complete;
      const need = Math.min(wanted, avail);
      if (req.complete !== 'all' && need < req.complete) {
        changes.push(tx(`"${tier.name}": exigia ${req.complete} músicas de "${prevMain.tier.name}", que agora tem ${avail}; o requisito passou para ${need}.`, `"${tier.name}": required ${req.complete} songs from "${prevMain.tier.name}", which now has ${avail}; the requirement is now ${need}.`));
      }
      completions = prevCompletions + need;
      const s = fromCompletions(completions);
      criteria = s.criteria;
      unlockText = s.text ?? completeText(need, avail, prevMain.tier.name);
    } else if (req.kind === 'all-main') {
      completions = mainPresent;
      const s = fromCompletions(completions);
      criteria = s.criteria;
      unlockText = s.text ?? tx('Conclua todas as músicas da carreira.', 'Complete every song of the career.');
    } else if (req.kind === 'stars-per-song') {
      criteria = Math.min(Math.round(req.value * mainBefore), mainBefore * NOMINAL_STARS_PER_SONG);
      unlockText = starsText(criteria);
    } else if (req.kind === 'stars') {
      const scaled = mainBefore === req.outOfSongs ? req.value : Math.floor((req.value * mainBefore) / req.outOfSongs);
      criteria = Math.min(scaled, mainBefore * NOMINAL_STARS_PER_SONG);
      if (criteria !== req.value) changes.push(tx(`"${tier.name}": exigia ${req.value} estrelas; com as músicas disponíveis, passou para ${criteria}.`, `"${tier.name}": required ${req.value} stars; with the available songs it is now ${criteria}.`));
      unlockText = starsText(criteria);
    }
    if (dlcTierIds.has(tier.id)) {
      tiers.push(dlcTier(tier, songs, effective, dlcPick?.unlock ?? 'start', mainPresent));
      continue;
    }
    const planned: PlannedTier = { tier, songs, unlockType, criteria, unlockText };
    tiers.push(planned);
    if (!tier.isBonus) {
      prevMain = planned;
      prevCompletions = completions;
      mainBefore += songs.length;
      firstMain = false;
    }
  }

  let dlc: GameCareerPlan['dlc'] = null;
  if (dlcPick) {
    const total = dlcTiers.reduce((n, t) => n + t.songs.length, 0);
    const dlcPlanned = tiers.filter((t) => t.isDlc);
    const included = dlcPlanned.reduce((n, t) => n + t.songs.length, 0);
    dlc = { unlock: dlcPick.unlock, packs: dlcPick.packIds.size, songs: total, included, chapters: dlcPlanned.length };
    changes.push(tx(`DLC: ${included} de ${total} música(s) dos pacotes escolhidos estão na biblioteca e entram em ${dlcPlanned.length} capítulo(s) à parte.`, `DLC: ${included} of ${total} song(s) from the chosen packs are in the library and go into ${dlcPlanned.length} separate chapter(s).`));
    if (dlcPick.unlock === 'after-main' && career.unlock === 'stars' && included > 0) {
      changes.push(tx(
        `DLC liberada depois da carreira: como esta carreira é por estrelas, a regra adaptada é juntar ${STARS_PER_REQUIRED_SONG} estrelas por música principal.`,
        `DLC unlocked after the career: as this career uses stars, the adapted rule is to earn ${STARS_PER_REQUIRED_SONG} stars per main song.`,
      ));
    }
  }

  return {
    template,
    career,
    instrument,
    mode,
    dlc,
    dlcOmitted,
    unlockMode: toStars ? 'stars' : 'game',
    name: input.name?.trim() || defaultCampaignName(template, career, instrument),
    tiers,
    omitted,
    removedTiers,
    changes,
    blockers,
    warnings,
  };
}

/** Capítulo de DLC: liberado desde o início ou só depois de toda a carreira principal. */
function dlcTier(tier: TemplateTier, songs: PlannedSong[], effective: 'songs' | 'stars', unlock: DlcUnlock, mainPresent: number): PlannedTier {
  const unlockType = effective === 'songs' ? 'CompletionCount' : 'StarCount';
  if (unlock === 'start') return { tier, songs, unlockType, criteria: 0, unlockText: null, isDlc: true };
  if (effective === 'songs') {
    return { tier, songs, unlockType, criteria: mainPresent, unlockText: tx('Conclua todas as músicas da carreira.', 'Complete every song of the career.'), isDlc: true };
  }
  const criteria = Math.min(STARS_PER_REQUIRED_SONG * mainPresent, NOMINAL_STARS_PER_SONG * mainPresent);
  return { tier, songs, unlockType, criteria, unlockText: starsText(criteria), isDlc: true };
}

function roleSuffix(song: TemplateSong): string | null {
  switch (song.role) {
    case 'encore':
      return 'Encore';
    case 'battle':
      return tx('Batalha (adaptada: tocada como música normal)', 'Battle (adapted: played as a normal song)');
    case 'bonus':
      return tx('Bônus', 'Bonus');
    default:
      return null;
  }
}

/** Texto curto da campanha: recriação não oficial + adaptação. */
export function campaignDescription(plan: GameCareerPlan): string {
  const g = plan.template.game;
  const lines = [
    tx(`Recriação não oficial de ${g.title} (${g.year}), feita no YARG Career Studio. Sem afiliação com os detentores da marca.`, `Unofficial recreation of ${g.title} (${g.year}), made with YARG Career Studio. Not affiliated with the trademark owners.`),
  ];
  if (plan.template.careers.length > 1) lines.push(localText(plan.career.label, getLocale()));
  if (plan.dlc && plan.dlc.included > 0) lines.push(tx(`Inclui ${plan.dlc.included} música(s) de DLC em capítulos à parte.`, `Includes ${plan.dlc.included} DLC song(s) in separate chapters.`));
  if (plan.mode === 'adapted' && plan.omitted.length > 0) lines.push(tx(`Modo adaptado: ${plan.omitted.length} música(s) do original ficaram de fora.`, `Adapted mode: ${plan.omitted.length} song(s) from the original were left out.`));
  return lines.join(' ');
}

/** Constrói o preset com as operações do editor (IDs novos). Lança se o plano tiver bloqueios. */
export function buildCampaignFromGameCareer(plan: GameCareerPlan, options: { presetSource?: string } = {}): CareerPresetDoc {
  if (plan.blockers.length > 0) {
    throw new Error(tx(`Não dá para criar a campanha: ${plan.blockers.map((b) => b.message).join(' ')}`, `Cannot create the campaign: ${plan.blockers.map((b) => b.message).join(' ')}`));
  }
  let doc = newCampaign({ name: plan.name, title: plan.name, description: campaignDescription(plan), ...(options.presetSource ? { source: options.presetSource } : {}) });
  for (const t of plan.tiers) {
    const desc = t.isDlc
      ? tx('Músicas baixáveis (DLC) lançadas neste ano. Capítulo à parte da carreira original.', 'Downloadable songs (DLC) released this year. A chapter apart from the original career.')
      : [t.tier.venue, localText(t.tier.note, getLocale())].filter(Boolean).join(' — ');
    const added = addTier(doc, {
      Name: t.tier.name,
      Description: desc,
      CustomUnlockText: t.unlockText,
      VenueSize: t.tier.venueSize,
      IsBonus: t.tier.isBonus,
      UnlockType: t.unlockType,
      UnlockCriteria: t.criteria,
    });
    doc = added.doc;
    for (const s of t.songs) {
      const parts = [s.choice.title];
      const suffix = s.dlcPack !== undefined ? (s.dlcPack ? `DLC: ${s.dlcPack}` : 'DLC') : roleSuffix(s.song);
      if (suffix) parts.push(suffix);
      if (s.choice.kind === 'substitute') parts.push(tx(`no lugar de "${s.song.title}"`, `instead of "${s.song.title}"`));
      doc = addSong(doc, added.tierId, s.choice.identity, { description: parts.join(' · ') }).doc;
    }
  }
  // Garantia final: todo capítulo precisa ser alcançável.
  const report = analyzeProgression(doc.raw);
  if (!report.allReachable) {
    const bad = report.tiers.filter((t) => t.unlockStep === null).map((t) => t.name);
    throw new Error(tx(`Requisitos impossíveis em: ${bad.join(', ')}.`, `Impossible requirements in: ${bad.join(', ')}.`));
  }
  return doc;
}

// ------------------------------------------------------------------ relatório da biblioteca

export interface AvailabilityTotals {
  songs: number;
  required: number;
  found: number;
  foundRequired: number;
  probable: number;
  missing: number;
  /** Encontradas obrigatórias / obrigatórias (0–100, uma casa). */
  percent: number;
}

export function availabilityTotals(career: TemplateCareer, matches: ReadonlyMap<string, SongMatch>): AvailabilityTotals {
  const all = careerSongs(career);
  let found = 0;
  let foundRequired = 0;
  let probable = 0;
  let missing = 0;
  let required = 0;
  for (const { song } of all) {
    const m = matches.get(song.id);
    if (song.required) required++;
    if (m?.status === 'found') {
      found++;
      if (song.required) foundRequired++;
    } else if (m?.status === 'probable') probable++;
    else missing++;
  }
  return { songs: all.length, required, found, foundRequired, probable, missing, percent: required === 0 ? 100 : Math.round((foundRequired / required) * 1000) / 10 };
}

/** Disponibilidade das músicas de DLC (todas opcionais): o % é encontradas / total. */
export function dlcAvailability(dlc: TemplateDlc | null, matches: ReadonlyMap<string, SongMatch>): AvailabilityTotals | null {
  if (!dlc) return null;
  let found = 0;
  let probable = 0;
  let missing = 0;
  const all = dlcSongs(dlc);
  for (const { song } of all) {
    const m = matches.get(song.id);
    if (m?.status === 'found') found++;
    else if (m?.status === 'probable') probable++;
    else missing++;
  }
  return { songs: all.length, required: 0, found, foundRequired: 0, probable, missing, percent: all.length === 0 ? 0 : Math.round((found / all.length) * 1000) / 10 };
}

// ------------------------------------------------------------------ lista de ausentes

export interface MissingRow {
  tier: string;
  artist: string;
  title: string;
  version: string | null;
  role: string;
  required: boolean;
  reason: string;
}

const csvCell = (v: string) => (/[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Lista de músicas ausentes para procurar depois (texto legível e CSV). */
export function missingListText(gameTitle: string, rows: readonly MissingRow[], format: 'txt' | 'csv'): string {
  if (format === 'csv') {
    const head = ['tier', 'artist', 'title', 'version', 'role', 'required', 'reason'];
    return [head.join(','), ...rows.map((r) => [r.tier, r.artist, r.title, r.version ?? '', r.role, r.required ? 'yes' : 'no', r.reason].map(csvCell).join(','))].join('\r\n') + '\r\n';
  }
  const lines = [tx(`${gameTitle} — músicas que faltam (${rows.length})`, `${gameTitle} — missing songs (${rows.length})`), ''];
  let tier = '';
  for (const r of rows) {
    if (r.tier !== tier) {
      if (tier) lines.push('');
      tier = r.tier;
      lines.push(`[${tier}]`);
    }
    const extra = [r.version, r.role !== 'song' ? r.role : null, r.required ? null : tx('opcional', 'optional')].filter(Boolean).join(', ');
    lines.push(`- ${r.artist} — ${r.title}${extra ? ` (${extra})` : ''}: ${r.reason}`);
  }
  return lines.join('\r\n') + '\r\n';
}
