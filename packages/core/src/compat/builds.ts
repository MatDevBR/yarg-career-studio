/**
 * Perfis de compatibilidade por build do YARG.
 *
 * Cada valor aqui foi lido do código-fonte oficial no commit indicado (ver docs/DISCOVERY.md).
 * NÃO adicionar valores por suposição. Build desconhecida → usar o perfil mais próximo e avisar.
 */

export interface CareerFormatProfile {
  id: string;
  /** Rótulo exibido (ex.: "Nightly b4472"). */
  label: string;
  yargCommit: string;
  yargCoreCommit: string;
  presetType: 'Career';
  presetVersion: number;
  enums: {
    CompletionMode: readonly string[];
    UnlockType: readonly string[];
    CompletionBonus: readonly string[];
    VenueSize: readonly string[];
    Identifier: readonly string[];
  };
  /** Ordem de serialização observada (export real + classe C#), usada ao criar objetos novos. */
  rootKeyOrder: readonly string[];
  tierKeyOrder: readonly string[];
  songKeyOrder: readonly string[];
  songTupleKeyOrder: readonly string[];
  /** Campos serializados cujo efeito in-game NÃO foi demonstrado (gera aviso se usados). */
  unverifiedTierFields: readonly string[];
}

export const B4472: CareerFormatProfile = {
  id: 'nightly-b4472',
  label: 'YARG Nightly b4472 (6eeb988a)',
  yargCommit: '6eeb988a58fa815ee35b2fa282892e23628e9bfa',
  yargCoreCommit: '0ddc66675b13b7abe514ab0e8c966407390d971f',
  presetType: 'Career',
  presetVersion: 1,
  enums: {
    // Assets/Script/Career/CareerTier.cs, CareerSong.cs — [JsonConverter(typeof(StringEnumConverter))]
    CompletionMode: ['SingleSong', 'FullTierPlaylist', 'FullCareerPlaylist'],
    UnlockType: ['StarCount', 'CompletionCount'],
    CompletionBonus: ['None', 'Image', 'Sound', 'Video'],
    VenueSize: ['NotSpecified', 'Starter', 'Small', 'Medium', 'Large', 'Epic'],
    Identifier: ['SongId', 'SongHash', 'ShortName', 'SongTuple'],
  },
  rootKeyOrder: ['Title', 'Description', 'BackgroundImageName', 'Source', 'Version', 'Name', 'Id', 'Type', 'Tiers'],
  tierKeyOrder: [
    'Name',
    'Id',
    'Description',
    'Songs',
    'CustomUnlockText',
    'BackgroundImage',
    'CompletionBonusText',
    'CompletionBonus',
    'MediaFilename',
    'VenueSize',
    'VenueHint',
    'UnlockType',
    'UnlockCriteria',
    'CompletionMode',
    'IsBonus',
  ],
  songKeyOrder: ['Id', 'SongId', 'SongHash', 'ShortName', 'SongTuple', 'Identifier', 'Description'],
  songTupleKeyOrder: ['Artist', 'Title', 'Source', 'Charter'],
  unverifiedTierFields: ['BackgroundImage', 'MediaFilename', 'VenueHint'],
};

export const KNOWN_PROFILES: readonly CareerFormatProfile[] = [B4472];
export const DEFAULT_PROFILE = B4472;

/** Hash "zero" usado pelo editor quando a música não é identificada por hash. Não é identificação real. */
export const ZERO_SONG_HASH = '0000000000000000000000000000000000000000';

/** Estrelas regulares nominais por música (gold stars e bônus não são pressupostos). */
export const NOMINAL_STARS_PER_SONG = 5;
