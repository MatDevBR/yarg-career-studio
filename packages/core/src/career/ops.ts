/**
 * Operações de edição de campanha. Regras:
 *  - IDs existentes (campanha, tiers, músicas) NUNCA mudam em edições; o save do YARG
 *    referencia CareerId, TierId e CareerSongId (scores.db @ 6eeb988a).
 *  - Só os campos pedidos são tocados; campos desconhecidos e a ordem de chaves são mantidos.
 *  - Criar cópia com IDs novos é uma operação explícita (`duplicateAsNewCampaign`).
 */
import { DEFAULT_PROFILE, ZERO_SONG_HASH } from '../compat/builds.ts';
import { isJsonObject, type JsonObject, type JsonValue } from '../json/jsonText.ts';
import { docFromRaw, editDoc, findSong, findTier, songsOf, str, tiersOf, type CareerPresetDoc } from '../preset/doc.ts';
import {
  editorSongIdForHash,
  editorSongIdForShortName,
  editorSongIdForTuple,
  newGuid,
  type SongTupleValue,
} from '../preset/ids.ts';
import { tx } from '../i18n.ts';

export class CareerEditError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'CareerEditError';
  }
}

export type SongIdentity =
  | { Identifier: 'SongTuple'; SongTuple: SongTupleValue }
  | { Identifier: 'ShortName'; ShortName: string }
  | { Identifier: 'SongHash'; SongHash: string }
  | { Identifier: 'SongId'; SongId: string };

export type CampaignFields = Partial<Record<'Title' | 'Name' | 'Description' | 'Source' | 'BackgroundImageName', string | null>>;

export type TierFields = Partial<{
  Name: string;
  Description: string | null;
  CustomUnlockText: string | null;
  CompletionBonusText: string | null;
  CompletionBonus: string;
  VenueSize: string;
  UnlockType: string;
  UnlockCriteria: number;
  CompletionMode: string;
  IsBonus: boolean;
  BackgroundImage: string | null;
  MediaFilename: string | null;
  VenueHint: string | null;
}>;

const PROTECTED_TIER_KEYS = new Set(['Id', 'Songs']);

function requireTier(raw: JsonObject, tierId: string): { tier: JsonObject; index: number } {
  const found = findTier(raw, tierId);
  if (!found) throw new CareerEditError(tx(`Capítulo não encontrado: ${tierId}`, `Chapter not found: ${tierId}`), 'edit.tier-not-found');
  return found;
}

function tierSongs(tier: JsonObject): JsonValue[] {
  const songs = tier['Songs'];
  if (!Array.isArray(songs)) throw new CareerEditError(tx('Capítulo sem lista Songs.', 'Chapter without a Songs list.'), 'edit.tier-songs');
  return songs;
}

function tiersArray(raw: JsonObject): JsonValue[] {
  const t = raw['Tiers'];
  if (!Array.isArray(t)) throw new CareerEditError(tx('Preset sem lista Tiers.', 'Preset without a Tiers list.'), 'edit.no-tiers');
  return t;
}

function allIds(raw: JsonObject): Set<string> {
  const ids = new Set<string>();
  if (typeof raw['Id'] === 'string') ids.add(raw['Id'].toLowerCase());
  for (const t of tiersOf(raw)) {
    if (typeof t['Id'] === 'string') ids.add(t['Id'].toLowerCase());
    for (const s of songsOf(t)) if (typeof s['Id'] === 'string') ids.add(s['Id'].toLowerCase());
  }
  return ids;
}

/** Id do editor do YARG para a identidade; se colidir (música repetida), GUID aleatório. */
export function entryIdFor(identity: SongIdentity, taken: ReadonlySet<string>): string {
  let id: string;
  switch (identity.Identifier) {
    case 'SongTuple':
      id = editorSongIdForTuple(identity.SongTuple);
      break;
    case 'ShortName':
      id = editorSongIdForShortName(identity.ShortName);
      break;
    case 'SongHash':
      id = editorSongIdForHash(identity.SongHash);
      break;
    case 'SongId':
      id = identity.SongId.toLowerCase();
      break;
  }
  while (taken.has(id.toLowerCase())) id = newGuid();
  return id;
}

function tupleObject(tuple: SongTupleValue, previous?: JsonValue): JsonObject {
  // Mantém chaves extras/ordem da tupla anterior, atualizando só os 4 campos conhecidos.
  const out: JsonObject = isJsonObject(previous) ? { ...previous } : {};
  for (const k of DEFAULT_PROFILE.songTupleKeyOrder) out[k] = tuple[k as keyof SongTupleValue];
  return out;
}

function applyIdentity(song: JsonObject, identity: SongIdentity): void {
  song['Identifier'] = identity.Identifier;
  switch (identity.Identifier) {
    case 'SongTuple':
      song['SongTuple'] = tupleObject(identity.SongTuple, song['SongTuple']);
      break;
    case 'ShortName':
      song['ShortName'] = identity.ShortName;
      break;
    case 'SongHash':
      song['SongHash'] = identity.SongHash.toUpperCase();
      break;
    case 'SongId':
      song['SongId'] = identity.SongId;
      break;
  }
}

// ------------------------------------------------------------ campanha

export function setCampaignFields(doc: CareerPresetDoc, fields: CampaignFields): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) raw[k] = v;
  });
}

export interface NewCampaignInput {
  name: string;
  title?: string;
  description?: string;
  /** Source do preset (identificador do autor, não SongTuple.Source). */
  source?: string;
  backgroundImageName?: string | null;
}

/** Campanha vazia com Id novo, na ordem de campos da build alvo. */
export function newCampaign(input: NewCampaignInput): CareerPresetDoc {
  const raw: JsonObject = {
    Title: input.title ?? input.name,
    Description: input.description ?? '',
    BackgroundImageName: input.backgroundImageName ?? null,
    Source: input.source ?? 'career_studio',
    Version: DEFAULT_PROFILE.presetVersion,
    Name: input.name,
    Id: newGuid(),
    Type: DEFAULT_PROFILE.presetType,
    Tiers: [],
  };
  return docFromRaw(raw);
}

/**
 * Cópia intencional com IDs novos e aleatórios (campanha, tiers e músicas), sem nenhuma
 * sobreposição com a origem. Use para criar uma campanha nova a partir de outra; nunca para
 * atualizar uma campanha já jogada (o save referencia CareerId/TierId/CareerSongId).
 */
export function duplicateAsNewCampaign(doc: CareerPresetDoc, overrides: CampaignFields = {}): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    raw['Id'] = newGuid();
    for (const tier of tiersOf(raw)) {
      tier['Id'] = newGuid();
      for (const song of songsOf(tier)) song['Id'] = newGuid();
    }
    for (const [k, v] of Object.entries(overrides)) if (v !== undefined) raw[k] = v;
  });
}

// ------------------------------------------------------------ tiers

export function addTier(doc: CareerPresetDoc, fields: TierFields & { Name: string }, atIndex?: number): { doc: CareerPresetDoc; tierId: string } {
  const tierId = newGuid();
  const next = editDoc(doc, (raw) => {
    const tier: JsonObject = {
      Name: fields.Name,
      Id: tierId,
      Description: '',
      Songs: [],
      CustomUnlockText: null,
      BackgroundImage: null,
      CompletionBonusText: null,
      CompletionBonus: 'None',
      MediaFilename: null,
      VenueSize: 'NotSpecified',
      VenueHint: null,
      UnlockType: 'StarCount',
      UnlockCriteria: 0,
      CompletionMode: 'SingleSong',
      IsBonus: false,
    };
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) tier[k] = v as JsonValue;
    const tiers = tiersArray(raw);
    tiers.splice(atIndex ?? tiers.length, 0, tier);
  });
  return { doc: next, tierId };
}

export function setTierFields(doc: CareerPresetDoc, tierId: string, fields: TierFields): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const { tier } = requireTier(raw, tierId);
    for (const [k, v] of Object.entries(fields)) {
      if (PROTECTED_TIER_KEYS.has(k)) throw new CareerEditError(`Campo protegido: ${k}`, 'edit.protected');
      if (v !== undefined) tier[k] = v as JsonValue;
    }
  });
}

export function removeTier(doc: CareerPresetDoc, tierId: string): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const { index } = requireTier(raw, tierId);
    tiersArray(raw).splice(index, 1);
  });
}

export function moveTier(doc: CareerPresetDoc, tierId: string, toIndex: number): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const tiers = tiersArray(raw);
    const { index } = requireTier(raw, tierId);
    const [tier] = tiers.splice(index, 1);
    tiers.splice(Math.max(0, Math.min(toIndex, tiers.length)), 0, tier!);
  });
}

// ------------------------------------------------------------ músicas

export function identityOf(song: JsonObject): SongIdentity | null {
  const ident = str(song, 'Identifier');
  const t = song['SongTuple'];
  if (ident === 'SongTuple' && isJsonObject(t)) {
    const [Artist, Title, Source, Charter] = DEFAULT_PROFILE.songTupleKeyOrder.map((k) => t[k]);
    if ([Artist, Title, Source, Charter].every((v) => typeof v === 'string')) {
      return { Identifier: 'SongTuple', SongTuple: { Artist, Title, Source, Charter } as SongTupleValue };
    }
    return null;
  }
  if (ident === 'ShortName' && typeof song['ShortName'] === 'string') return { Identifier: 'ShortName', ShortName: song['ShortName'] };
  if (ident === 'SongHash' && typeof song['SongHash'] === 'string') return { Identifier: 'SongHash', SongHash: song['SongHash'] };
  if (ident === 'SongId' && typeof song['SongId'] === 'string') return { Identifier: 'SongId', SongId: song['SongId'] };
  return null;
}

export interface AddSongOptions {
  description?: string;
  index?: number;
}

export function addSong(doc: CareerPresetDoc, tierId: string, identity: SongIdentity, options: AddSongOptions = {}): { doc: CareerPresetDoc; songEntryId: string } {
  let songEntryId = '';
  const next = editDoc(doc, (raw) => {
    const { tier } = requireTier(raw, tierId);
    songEntryId = entryIdFor(identity, allIds(raw));
    const songs = tierSongs(tier);
    songs.splice(options.index ?? songs.length, 0, newSongEntry(songEntryId, identity, options.description));
  });
  return { doc: next, songEntryId };
}

/**
 * Várias músicas no fim do tier, numa edição só. `addSong` em laço clona o documento a cada música
 * (quadrático: uma carreira com mil DLCs levava segundos).
 */
export function addSongs(doc: CareerPresetDoc, tierId: string, items: readonly { identity: SongIdentity; description?: string }[]): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const { tier } = requireTier(raw, tierId);
    const taken = allIds(raw);
    const songs = tierSongs(tier);
    for (const it of items) {
      const id = entryIdFor(it.identity, taken);
      taken.add(id.toLowerCase());
      songs.push(newSongEntry(id, it.identity, it.description));
    }
  });
}

function newSongEntry(id: string, identity: SongIdentity, description: string | undefined): JsonObject {
  const song: JsonObject = {
    Id: id,
    SongId: null,
    SongHash: ZERO_SONG_HASH,
    ShortName: null,
    SongTuple: null,
    Identifier: identity.Identifier,
    Description: description ?? defaultDescription(identity),
  };
  applyIdentity(song, identity);
  return song;
}

function defaultDescription(identity: SongIdentity): string {
  return identity.Identifier === 'SongTuple' ? identity.SongTuple.Title : '';
}

/**
 * Troca a identificação de uma entrada preservando o Id (ex.: correção de Source).
 * Só Identifier e o campo do payload correspondente são alterados.
 */
export function setSongIdentity(doc: CareerPresetDoc, songEntryId: string, identity: SongIdentity): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const loc = findSong(raw, songEntryId);
    if (!loc) throw new CareerEditError(tx(`Música não encontrada: ${songEntryId}`, `Song not found: ${songEntryId}`), 'edit.song-not-found');
    applyIdentity(loc.song, identity);
  });
}

export function setSongDescription(doc: CareerPresetDoc, songEntryId: string, description: string | null): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const loc = findSong(raw, songEntryId);
    if (!loc) throw new CareerEditError(tx(`Música não encontrada: ${songEntryId}`, `Song not found: ${songEntryId}`), 'edit.song-not-found');
    loc.song['Description'] = description;
  });
}

export function removeSong(doc: CareerPresetDoc, songEntryId: string): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const loc = findSong(raw, songEntryId);
    if (!loc) throw new CareerEditError(tx(`Música não encontrada: ${songEntryId}`, `Song not found: ${songEntryId}`), 'edit.song-not-found');
    tierSongs(loc.tier).splice(loc.songIndex, 1);
  });
}

/** Move uma música (mesmo Id) para outra posição/capítulo. */
export function moveSong(doc: CareerPresetDoc, songEntryId: string, toTierId: string, toIndex: number): CareerPresetDoc {
  return editDoc(doc, (raw) => {
    const loc = findSong(raw, songEntryId);
    if (!loc) throw new CareerEditError(tx(`Música não encontrada: ${songEntryId}`, `Song not found: ${songEntryId}`), 'edit.song-not-found');
    const { tier: dest } = requireTier(raw, toTierId);
    const [song] = tierSongs(loc.tier).splice(loc.songIndex, 1);
    const destSongs = tierSongs(dest);
    destSongs.splice(Math.max(0, Math.min(toIndex, destSongs.length)), 0, song!);
  });
}
