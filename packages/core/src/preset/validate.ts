/**
 * Validação estrutural e semântica de um preset de carreira contra um perfil de build.
 * Nunca "corrige" valores: apenas relata. Erros bloqueiam exportação por padrão.
 */
import { DEFAULT_PROFILE, ZERO_SONG_HASH, type CareerFormatProfile } from '../compat/builds.ts';
import { analyzeProgression, LOW_MARGIN_RATIO } from '../career/progression.ts';
import { isJsonObject, type JsonObject } from '../json/jsonText.ts';
import { songDisplayName, songsOf, str, tiersOf } from './doc.ts';
import { EMPTY_GUID, isGuid } from './ids.ts';
import { extensionOf, sniffMedia, SUPPORTED_IMAGE_EXTENSIONS } from './media.ts';
import { readPackageMedia, type PresetPackage } from './package.ts';
import { tx } from '../i18n.ts';

export type Severity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: Severity;
  code: string;
  message: string;
  /** Caminho legível, ex.: "Tiers[2].Songs[0].SongTuple.Source". */
  path?: string;
  tierId?: string;
  songEntryId?: string;
}

export interface ValidationReport {
  profile: string;
  issues: ValidationIssue[];
  errorCount: number;
  warningCount: number;
  ok: boolean;
}

/** Identidade de referência de uma entrada (para detectar duplicatas e casar com bibliotecas). */
export function songReferenceKey(song: JsonObject): string | null {
  const ident = str(song, 'Identifier');
  switch (ident) {
    case 'SongTuple': {
      const t = song['SongTuple'];
      if (!isJsonObject(t)) return null;
      return `tuple:${t['Artist']}\u0000${t['Title']}\u0000${String(t['Source'] ?? '').toLowerCase()}\u0000${t['Charter']}`;
    }
    case 'ShortName':
      return typeof song['ShortName'] === 'string' ? `short:${song['ShortName']}` : null;
    case 'SongHash':
      return typeof song['SongHash'] === 'string' ? `hash:${song['SongHash'].toUpperCase()}` : null;
    case 'SongId':
      return typeof song['SongId'] === 'string' ? `id:${song['SongId'].toLowerCase()}` : null;
    default:
      return null;
  }
}

export function validatePreset(
  pkg: PresetPackage,
  profile: CareerFormatProfile = DEFAULT_PROFILE,
): ValidationReport {
  const raw = pkg.doc.raw;
  const issues: ValidationIssue[] = [];
  const add = (severity: Severity, code: string, message: string, extra: Partial<ValidationIssue> = {}) =>
    issues.push({ severity, code, message, ...extra });

  // ---------------------------------------------------------------- raiz
  if (raw['Type'] !== profile.presetType) {
    add('error', 'root.type', tx(`Type deve ser "${profile.presetType}" (encontrado: ${JSON.stringify(raw['Type'] ?? null)}).`, `Type must be "${profile.presetType}" (found: ${JSON.stringify(raw['Type'] ?? null)}).`), { path: 'Type' });
  }
  const version = raw['Version'];
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    add('error', 'root.version', tx('Version deve ser um inteiro.', 'Version must be an integer.'), { path: 'Version' });
  } else if (version !== profile.presetVersion) {
    add('warning', 'root.version-unknown', tx(`Version ${version} difere da conhecida (${profile.presetVersion}) para ${profile.label}.`, `Version ${version} differs from the known one (${profile.presetVersion}) for ${profile.label}.`), { path: 'Version' });
  }
  checkGuid(raw['Id'], 'Id', 'root.id', add);
  if (!nonEmpty(raw['Name'])) add('error', 'root.name', tx('Name é obrigatório (o YARG usa no nome do arquivo instalado).', 'Name is required (YARG uses it in the installed file name).'), { path: 'Name' });
  if (!nonEmpty(raw['Title'])) add('info', 'root.title', tx('Title vazio (o editor do YARG também grava null).', 'Title is empty (the YARG editor also saves null).'), { path: 'Title' });
  if (raw['Source'] !== undefined && raw['Source'] !== null && typeof raw['Source'] !== 'string') {
    add('error', 'root.source', tx('Source do preset deve ser texto (não confundir com SongTuple.Source).', 'The preset Source must be text (not to be confused with SongTuple.Source).'), { path: 'Source' });
  }
  for (const key of Object.keys(raw)) {
    if (!profile.rootKeyOrder.includes(key)) add('info', 'field.unknown', tx(`Campo desconhecido preservado: ${key}.`, `Unknown field preserved: ${key}.`), { path: key });
  }
  checkMediaRef(pkg, raw['BackgroundImageName'], 'BackgroundImageName', add);

  // ---------------------------------------------------------------- tiers
  const tiersValue = raw['Tiers'];
  if (!Array.isArray(tiersValue) || tiersValue.length === 0) {
    add('error', 'root.tiers', tx('Tiers deve ser uma lista com pelo menos um capítulo.', 'Tiers must be a list with at least one chapter.'), { path: 'Tiers' });
  }
  const seenIds = new Map<string, string>();
  const rootId = raw['Id'];
  if (typeof rootId === 'string') seenIds.set(rootId.toLowerCase(), 'Id');
  const seenRefs = new Map<string, string>();
  let usesCompletionCount = false;

  (Array.isArray(tiersValue) ? tiersValue : []).forEach((tierValue, ti) => {
    const tp = `Tiers[${ti}]`;
    if (!isJsonObject(tierValue)) {
      add('error', 'tier.not-object', tx(`${tp} não é um objeto.`, `${tp} is not an object.`), { path: tp });
      return;
    }
    const tier = tierValue;
    const tierId = str(tier, 'Id') ?? undefined;
    const tctx = { tierId };
    checkGuid(tier['Id'], `${tp}.Id`, 'tier.id', add, tctx);
    checkUnique(tier['Id'], `${tp}.Id`, seenIds, add, tctx);
    if (!nonEmpty(tier['Name'])) add('error', 'tier.name', tx(`${tp}: Name vazio.`, `${tp}: Name is empty.`), { path: `${tp}.Name`, ...tctx });

    for (const [field, allowed] of [
      ['CompletionMode', profile.enums.CompletionMode],
      ['UnlockType', profile.enums.UnlockType],
      ['CompletionBonus', profile.enums.CompletionBonus],
      ['VenueSize', profile.enums.VenueSize],
    ] as const) {
      const v = tier[field];
      if (typeof v !== 'string' || !allowed.includes(v)) {
        add('error', 'enum.unknown', tx(`${tp}.${field} = ${JSON.stringify(v ?? null)} não existe em ${profile.label} (válidos: ${allowed.join(', ')}).`, `${tp}.${field} = ${JSON.stringify(v ?? null)} does not exist in ${profile.label} (valid: ${allowed.join(', ')}).`), {
          path: `${tp}.${field}`,
          ...tctx,
        });
      }
    }
    const crit = tier['UnlockCriteria'];
    if (typeof crit !== 'number' || !Number.isInteger(crit) || crit < 0) {
      add('error', 'tier.criteria', tx(`${tp}.UnlockCriteria deve ser inteiro ≥ 0.`, `${tp}.UnlockCriteria must be an integer ≥ 0.`), { path: `${tp}.UnlockCriteria`, ...tctx });
    }
    if (typeof tier['IsBonus'] !== 'boolean') add('error', 'tier.isbonus', tx(`${tp}.IsBonus deve ser booleano.`, `${tp}.IsBonus must be a boolean.`), { path: `${tp}.IsBonus`, ...tctx });
    if (tier['UnlockType'] === 'CompletionCount') usesCompletionCount = true;
    if (typeof tier['CompletionMode'] === 'string' && tier['CompletionMode'] !== 'SingleSong') {
      add('warning', 'unverified.completion-mode', tx(`${tp}.CompletionMode = ${tier['CompletionMode']}: comportamento sequencial não validado in-game (piloto usa SingleSong).`, `${tp}.CompletionMode = ${tier['CompletionMode']}: sequential behavior not validated in-game (the pilot uses SingleSong).`), { path: `${tp}.CompletionMode`, ...tctx });
    }
    if (typeof tier['CompletionBonus'] === 'string' && tier['CompletionBonus'] !== 'None') {
      add('warning', 'unverified.completion-bonus', tx(`${tp}.CompletionBonus = ${tier['CompletionBonus']}: recompensa de mídia não demonstrada na build observada.`, `${tp}.CompletionBonus = ${tier['CompletionBonus']}: media reward not demonstrated in the observed build.`), { path: `${tp}.CompletionBonus`, ...tctx });
    }
    for (const f of profile.unverifiedTierFields) {
      if (tier[f] !== null && tier[f] !== undefined) {
        add('warning', 'unverified.field', tx(`${tp}.${f} preenchido: efeito in-game não demonstrado.`, `${tp}.${f} is set: in-game effect not demonstrated.`), { path: `${tp}.${f}`, ...tctx });
      }
    }
    if (tier['MediaFilename'] !== null && tier['MediaFilename'] !== undefined) checkMediaRef(pkg, tier['MediaFilename'], `${tp}.MediaFilename`, add, false);
    for (const key of Object.keys(tier)) {
      if (!profile.tierKeyOrder.includes(key)) add('info', 'field.unknown', tx(`Campo desconhecido preservado: ${tp}.${key}.`, `Unknown field preserved: ${tp}.${key}.`), { path: `${tp}.${key}`, ...tctx });
    }

    const songsValue = tier['Songs'];
    if (!Array.isArray(songsValue)) {
      add('error', 'tier.songs', tx(`${tp}.Songs deve ser uma lista.`, `${tp}.Songs must be a list.`), { path: `${tp}.Songs`, ...tctx });
      return;
    }
    if (songsValue.length === 0) add('warning', 'tier.empty', tx(`${tp} (${str(tier, 'Name') ?? ''}) não tem músicas.`, `${tp} (${str(tier, 'Name') ?? ''}) has no songs.`), { path: `${tp}.Songs`, ...tctx });

    songsValue.forEach((songValue, si) => {
      const sp = `${tp}.Songs[${si}]`;
      if (!isJsonObject(songValue)) {
        add('error', 'song.not-object', tx(`${sp} não é um objeto.`, `${sp} is not an object.`), { path: sp, ...tctx });
        return;
      }
      const song = songValue;
      const sctx = { tierId, songEntryId: str(song, 'Id') ?? undefined };
      const label = songDisplayName(song);
      checkGuid(song['Id'], `${sp}.Id`, 'song.id', add, sctx);
      checkUnique(song['Id'], `${sp}.Id`, seenIds, add, sctx);
      validateSongIdentity(song, sp, label, profile, add, sctx);

      const hash = song['SongHash'];
      if (hash !== null && hash !== undefined && (typeof hash !== 'string' || !/^[0-9A-Fa-f]{40}$/.test(hash))) {
        add('error', 'song.hash-format', tx(`${sp}.SongHash deve ter 40 dígitos hexadecimais ou ser null.`, `${sp}.SongHash must have 40 hexadecimal digits or be null.`), { path: `${sp}.SongHash`, ...sctx });
      }
      if (!nonEmpty(song['Description'])) add('info', 'song.no-description', tx(`${sp}: sem Description (texto de fallback).`, `${sp}: no Description (fallback text).`), { path: `${sp}.Description`, ...sctx });
      for (const key of Object.keys(song)) {
        if (!profile.songKeyOrder.includes(key)) add('info', 'field.unknown', tx(`Campo desconhecido preservado: ${sp}.${key}.`, `Unknown field preserved: ${sp}.${key}.`), { path: `${sp}.${key}`, ...sctx });
      }
      const refKey = songReferenceKey(song);
      if (refKey) {
        const prev = seenRefs.get(refKey);
        if (prev) add('warning', 'song.duplicate-reference', tx(`"${label}" aparece mais de uma vez (${prev} e ${sp}). Permitido se for intencional.`, `"${label}" appears more than once (${prev} and ${sp}). Allowed if intentional.`), { path: sp, ...sctx });
        else seenRefs.set(refKey, sp);
      }
    });
  });

  // ---------------------------------------------------------------- progressão
  const prog = analyzeProgression(raw);
  for (const t of prog.tiers) {
    const ctx = { path: `Tiers[${t.index}].UnlockCriteria`, tierId: t.tierId ?? undefined };
    if (t.criteria === null) continue;
    if (t.unlockStep === null) {
      add('error', 'progression.unreachable', tx(`"${t.name}" exige ${t.criteria} ${unitLabel(t.unlockType)}, mais do que é possível obter nos capítulos alcançáveis.`, `"${t.name}" requires ${t.criteria} ${unitLabel(t.unlockType)}, more than can be earned in the reachable chapters.`), ctx);
    } else if (t.requiredRatio !== null && t.requiredRatio >= 1 && t.criteria > 0) {
      add('warning', 'progression.requires-all', tx(`"${t.name}" exige 100% de ${unitLabel(t.unlockType)} disponíveis (${t.criteria}/${t.availableAtUnlock}).`, `"${t.name}" requires 100% of the available ${unitLabel(t.unlockType)} (${t.criteria}/${t.availableAtUnlock}).`), ctx);
    } else if (t.requiredRatio !== null && t.requiredRatio > LOW_MARGIN_RATIO) {
      add('warning', 'progression.low-margin', tx(`"${t.name}" tem pouca margem: ${t.criteria}/${t.availableAtUnlock} ${unitLabel(t.unlockType)}.`, `"${t.name}" has little margin: ${t.criteria}/${t.availableAtUnlock} ${unitLabel(t.unlockType)}.`), ctx);
    }
  }
  if (usesCompletionCount) {
    add('warning', 'unverified.completion-count', tx('UnlockType CompletionCount: semântica de contagem ainda não verificada in-game.', 'UnlockType CompletionCount: counting semantics not yet verified in-game.'));
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return { profile: profile.id, issues, errorCount, warningCount, ok: errorCount === 0 };
}

type Add = (severity: Severity, code: string, message: string, extra?: Partial<ValidationIssue>) => void;

function unitLabel(unlockType: string | null): string {
  return unlockType === 'CompletionCount' ? tx('conclusões', 'completions') : tx('estrelas', 'stars');
}

function nonEmpty(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0;
}

function checkGuid(v: unknown, path: string, code: string, add: Add, ctx: Partial<ValidationIssue> = {}) {
  if (!isGuid(v)) add('error', code, tx(`${path} deve ser um GUID (encontrado: ${JSON.stringify(v ?? null)}).`, `${path} must be a GUID (found: ${JSON.stringify(v ?? null)}).`), { path, ...ctx });
  else if (v === EMPTY_GUID) add('error', code, tx(`${path} é o GUID vazio: o progresso não pode ser rastreado.`, `${path} is the empty GUID: progress cannot be tracked.`), { path, ...ctx });
}

function checkUnique(v: unknown, path: string, seen: Map<string, string>, add: Add, ctx: Partial<ValidationIssue> = {}) {
  if (typeof v !== 'string') return;
  const key = v.toLowerCase();
  const prev = seen.get(key);
  if (prev) add('error', 'id.duplicate', tx(`${path} repete o Id de ${prev}. IDs não podem ser reutilizados na mesma campanha.`, `${path} repeats the Id of ${prev}. IDs cannot be reused in the same campaign.`), { path, ...ctx });
  else seen.set(key, path);
}

function validateSongIdentity(song: JsonObject, sp: string, label: string, profile: CareerFormatProfile, add: Add, ctx: Partial<ValidationIssue>) {
  const ident = song['Identifier'];
  if (typeof ident !== 'string' || !profile.enums.Identifier.includes(ident)) {
    add('error', 'enum.unknown', tx(`${sp}.Identifier = ${JSON.stringify(ident ?? null)} não existe em ${profile.label}.`, `${sp}.Identifier = ${JSON.stringify(ident ?? null)} does not exist in ${profile.label}.`), { path: `${sp}.Identifier`, ...ctx });
    return;
  }
  switch (ident) {
    case 'SongTuple': {
      const t = song['SongTuple'];
      if (!isJsonObject(t)) {
        add('error', 'song.tuple-missing', tx(`"${label}": Identifier é SongTuple mas SongTuple está vazio.`, `"${label}": Identifier is SongTuple but SongTuple is empty.`), { path: `${sp}.SongTuple`, ...ctx });
        return;
      }
      for (const f of profile.songTupleKeyOrder) {
        const v = t[f];
        if (typeof v !== 'string' || v.length === 0) {
          add('error', 'song.tuple-incomplete', tx(`"${label}": SongTuple.${f} vazio — o YARG não resolve tuplas incompletas.`, `"${label}": SongTuple.${f} is empty — YARG does not resolve incomplete tuples.`), { path: `${sp}.SongTuple.${f}`, ...ctx });
        } else if (v !== v.trim()) {
          add('warning', 'song.tuple-whitespace', tx(`"${label}": SongTuple.${f} tem espaços nas pontas; Artist/Title/Charter são comparados exatamente.`, `"${label}": SongTuple.${f} has leading/trailing spaces; Artist/Title/Charter are compared exactly.`), { path: `${sp}.SongTuple.${f}`, ...ctx });
        }
      }
      break;
    }
    case 'ShortName': {
      const v = song['ShortName'];
      if (typeof v !== 'string' || v.length === 0) {
        add('error', 'song.shortname', tx(`"${label}": ShortName deve ser texto não vazio (valor de song_id do DTA).`, `"${label}": ShortName must be non-empty text (the DTA song_id value).`), { path: `${sp}.ShortName`, ...ctx });
      }
      break;
    }
    case 'SongHash': {
      const v = song['SongHash'];
      if (typeof v !== 'string' || v === ZERO_SONG_HASH) {
        add('error', 'song.hash-zero', tx(`"${label}": hash zero/ausente não identifica uma música.`, `"${label}": a zero/missing hash does not identify a song.`), { path: `${sp}.SongHash`, ...ctx });
      }
      break;
    }
    case 'SongId': {
      const v = song['SongId'];
      if (!isGuid(v) || v === EMPTY_GUID) add('error', 'song.songid', tx(`"${label}": SongId deve ser um GUID.`, `"${label}": SongId must be a GUID.`), { path: `${sp}.SongId`, ...ctx });
      break;
    }
  }
}

function checkMediaRef(pkg: PresetPackage, value: unknown, path: string, add: Add, isBackground = true) {
  if (value === null || value === undefined) return;
  if (typeof value !== 'string' || value.length === 0) {
    add('error', 'media.name', tx(`${path} deve ser um nome de arquivo ou null.`, `${path} must be a file name or null.`), { path });
    return;
  }
  if (value.includes('/') || value.includes('\\') || value.includes('..')) {
    add('error', 'media.name', tx(`${path} deve ser só o nome do arquivo, sem pastas.`, `${path} must be just the file name, without folders.`), { path });
    return;
  }
  if (pkg.container === 'json') {
    add('info', 'media.external', tx(`${path} = ${value}: mídia fica fora do JSON (pasta da carreira instalada); não verificada aqui.`, `${path} = ${value}: media lives outside the JSON (installed career folder); not checked here.`), { path });
    return;
  }
  const data = readPackageMedia(pkg, value);
  if (!data) {
    add('error', 'media.missing', tx(`${path} aponta para "${value}", que não está no pacote.`, `${path} points to "${value}", which is not in the package.`), { path });
    return;
  }
  if (!isBackground) return;
  const info = sniffMedia(data);
  const expected = SUPPORTED_IMAGE_EXTENSIONS[extensionOf(value)];
  if (info.kind === 'unknown') {
    add('error', 'media.format', tx(`${value} não é PNG nem JPEG.`, `${value} is neither PNG nor JPEG.`), { path });
  } else if (expected && expected !== info.kind) {
    add('warning', 'media.extension', tx(`${value} tem extensão diferente do conteúdo (${info.kind}).`, `${value} has an extension that does not match its content (${info.kind}).`), { path });
  }
}
