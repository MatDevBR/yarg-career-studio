/**
 * Plano de campanha proposto pela IA → validação determinística → preset.
 *
 * A IA decide agrupamento, ordem, textos e prompts de arte. NÃO decide: identidade das músicas
 * (vem do resolver), IDs (novos, gerados aqui), requisitos de desbloqueio (calculados por
 * suggestUnlockCriteria) nem campos sem efeito verificado no jogo.
 */
import { DEFAULT_PROFILE } from '../compat/builds.ts';
import { addSong, addTier, newCampaign, setTierFields, type SongIdentity } from '../career/ops.ts';
import { suggestUnlockCriteria } from '../career/progression.ts';
import type { CareerPresetDoc } from '../preset/doc.ts';
import { tx } from '../i18n.ts';

/** Palcos que a IA pode escolher (enum b4472 sem NotSpecified). */
export const PLAN_VENUES = DEFAULT_PROFILE.enums.VenueSize.filter((v) => v !== 'NotSpecified');

export interface PlanTier {
  name: string;
  description: string;
  unlockText: string;
  completionText: string;
  venueSize: string;
  isBonus: boolean;
  songs: string[];
  rationale: string;
}

export interface ArtPrompt {
  label: string;
  prompt: string;
}

export interface CampaignPlan {
  title: string;
  description: string;
  tiers: PlanTier[];
  artPrompts: ArtPrompt[];
}

const str = { type: 'string' } as const;
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

export const CAMPAIGN_PLAN_SCHEMA = obj({
  title: str,
  description: str,
  tiers: {
    type: 'array',
    items: obj({
      name: str,
      description: str,
      unlockText: str,
      completionText: str,
      venueSize: { type: 'string', enum: [...PLAN_VENUES] },
      isBonus: { type: 'boolean' },
      songs: { type: 'array', items: str },
      rationale: str,
    }),
  },
  artPrompts: { type: 'array', items: obj({ label: str, prompt: str }) },
});

export interface PlanIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  path?: string;
}

export const PLAN_LIMITS = { title: 80, description: 500, tierName: 80, tierText: 400, artPrompt: 1500, maxTiers: 20 };

const t = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Normaliza estrutura vinda da IA (sem corrigir conteúdo: problemas viram issues). */
export function normalizePlan(input: unknown): CampaignPlan {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error(tx('Plano inválido: esperado um objeto.', 'Invalid plan: expected an object.'));
  const o = input as Record<string, unknown>;
  return {
    title: t(o['title']),
    description: t(o['description']),
    tiers: (Array.isArray(o['tiers']) ? o['tiers'] : []).map((raw) => {
      const x = (raw ?? {}) as Record<string, unknown>;
      return {
        name: t(x['name']),
        description: t(x['description']),
        unlockText: t(x['unlockText']),
        completionText: t(x['completionText']),
        venueSize: t(x['venueSize']),
        isBonus: x['isBonus'] === true,
        songs: Array.isArray(x['songs']) ? x['songs'].map((r) => t(r)) : [],
        rationale: t(x['rationale']),
      };
    }),
    artPrompts: (Array.isArray(o['artPrompts']) ? o['artPrompts'] : []).map((raw) => {
      const x = (raw ?? {}) as Record<string, unknown>;
      return { label: t(x['label']), prompt: t(x['prompt']) };
    }),
  };
}

/**
 * Valida o plano contra as charts candidatas. Erros bloqueiam a criação; avisos só informam.
 * `candidates` = refs selecionadas pelo usuário (com identidade resolvida).
 */
export function validatePlan(plan: CampaignPlan, candidates: ReadonlySet<string>): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const err = (code: string, message: string, path?: string) => issues.push({ severity: 'error', code, message, ...(path ? { path } : {}) });
  const warn = (code: string, message: string, path?: string) => issues.push({ severity: 'warning', code, message, ...(path ? { path } : {}) });

  if (!plan.title) err('plan.title', tx('A campanha precisa de um título.', 'The campaign needs a title.'), 'title');
  else if (plan.title.length > PLAN_LIMITS.title) warn('plan.title-long', tx(`Título com mais de ${PLAN_LIMITS.title} caracteres.`, `Title longer than ${PLAN_LIMITS.title} characters.`), 'title');
  if (plan.description.length > PLAN_LIMITS.description) warn('plan.text-long', tx('Descrição da campanha muito longa.', 'Campaign description too long.'), 'description');
  if (plan.tiers.length === 0) err('plan.no-tiers', tx('O plano não tem capítulos.', 'The plan has no chapters.'));
  if (plan.tiers.length > PLAN_LIMITS.maxTiers) err('plan.too-many-tiers', tx(`Mais de ${PLAN_LIMITS.maxTiers} capítulos.`, `More than ${PLAN_LIMITS.maxTiers} chapters.`));

  const seen = new Map<string, number>();
  let bonusSeen = false;
  plan.tiers.forEach((tier, i) => {
    const p = `tiers[${i}]`;
    if (!tier.name) err('plan.tier-name', tx(`Capítulo ${i + 1} sem nome.`, `Chapter ${i + 1} has no name.`), `${p}.name`);
    else if (tier.name.length > PLAN_LIMITS.tierName) warn('plan.text-long', tx(`Nome do capítulo ${i + 1} muito longo.`, `Name of chapter ${i + 1} too long.`), `${p}.name`);
    for (const k of ['description', 'unlockText', 'completionText'] as const) {
      if (tier[k].length > PLAN_LIMITS.tierText) warn('plan.text-long', tx(`Texto "${k}" do capítulo ${i + 1} muito longo.`, `Text "${k}" of chapter ${i + 1} too long.`), `${p}.${k}`);
    }
    if (!PLAN_VENUES.includes(tier.venueSize)) err('plan.venue', tx(`Palco "${tier.venueSize}" não existe na versão do YARG suportada.`, `Venue "${tier.venueSize}" does not exist in the supported YARG version.`), `${p}.venueSize`);
    if (tier.songs.length === 0) err('plan.tier-empty', tx(`Capítulo ${i + 1} ("${tier.name}") sem músicas.`, `Chapter ${i + 1} ("${tier.name}") has no songs.`), `${p}.songs`);
    if (tier.isBonus) bonusSeen = true;
    else if (bonusSeen) warn('plan.bonus-order', tx(`Capítulo ${i + 1} vem depois de um capítulo bônus.`, `Chapter ${i + 1} comes after a bonus chapter.`), `${p}.isBonus`);
    tier.songs.forEach((ref, j) => {
      if (!candidates.has(ref)) err('plan.song-unknown', tx(`Música "${ref}" no capítulo ${i + 1} não está entre as charts selecionadas.`, `Song "${ref}" in chapter ${i + 1} is not among the selected charts.`), `${p}.songs[${j}]`);
      const prev = seen.get(ref);
      if (prev !== undefined) err('plan.song-duplicate', tx(`Música "${ref}" aparece mais de uma vez (capítulos ${prev + 1} e ${i + 1}).`, `Song "${ref}" appears more than once (chapters ${prev + 1} and ${i + 1}).`), `${p}.songs[${j}]`);
      else seen.set(ref, i);
    });
  });
  const missing = [...candidates].filter((r) => !seen.has(r));
  if (missing.length > 0) warn('plan.songs-left-out', tx(`${missing.length} música(s) selecionada(s) ficaram fora da campanha: ${missing.join(', ')}.`, `${missing.length} selected song(s) were left out of the campaign: ${missing.join(', ')}.`));
  if (plan.artPrompts.filter((a) => a.prompt).length < 3) warn('plan.art-prompts', tx('O plano deveria trazer 3 propostas de arte.', 'The plan should include 3 art proposals.'));
  for (const [k, a] of plan.artPrompts.entries()) {
    if (a.prompt.length > PLAN_LIMITS.artPrompt) warn('plan.text-long', tx(`Prompt de arte ${k + 1} muito longo.`, `Art prompt ${k + 1} too long.`), `artPrompts[${k}]`);
  }
  return issues;
}

export interface BuildPlanChart {
  identity: SongIdentity;
  title: string;
}

export interface BuildPlanOptions {
  /** Média de estrelas por música anterior exigida para desbloquear (0 < x ≤ 5). */
  starsPerSong: number;
  /** Source do preset (identificador do autor; não é SongTuple.Source). */
  presetSource?: string;
}

/** Constrói o preset com as operações normais do editor (IDs novos, ordem de campos da b4472). */
export function buildCampaignFromPlan(plan: CampaignPlan, charts: ReadonlyMap<string, BuildPlanChart>, options: BuildPlanOptions): CareerPresetDoc {
  const blocking = validatePlan(plan, new Set(charts.keys())).filter((i) => i.severity === 'error');
  if (blocking.length > 0) throw new Error(tx(`Plano inválido: ${blocking.map((b) => b.message).join(' ')}`, `Invalid plan: ${blocking.map((b) => b.message).join(' ')}`));
  let doc = newCampaign({
    name: plan.title,
    title: plan.title,
    description: plan.description,
    ...(options.presetSource ? { source: options.presetSource } : {}),
  });
  plan.tiers.forEach((tier, index) => {
    const added = addTier(doc, {
      Name: tier.name,
      Description: tier.description,
      // O primeiro capítulo já começa liberado: texto de desbloqueio não se aplica.
      CustomUnlockText: index === 0 ? null : tier.unlockText || null,
      CompletionBonusText: tier.completionText || null,
      VenueSize: tier.venueSize,
      IsBonus: tier.isBonus,
    });
    doc = added.doc;
    for (const ref of tier.songs) {
      const c = charts.get(ref)!;
      doc = addSong(doc, added.tierId, c.identity, { description: c.title }).doc;
    }
  });
  for (const s of suggestUnlockCriteria(doc.raw, options.starsPerSong)) {
    if (s.tierId) doc = setTierFields(doc, s.tierId, { UnlockCriteria: s.suggested });
  }
  return doc;
}
