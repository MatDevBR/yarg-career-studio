/**
 * Diff semântico entre duas versões de campanha, pareando tiers e músicas por Id.
 * Usado na tela de revisão e para provar que uma edição não tocou em nada além do pedido.
 */
import { isJsonObject, type JsonObject, type JsonValue } from '../json/jsonText.ts';
import { songDisplayName, songsOf, str, tiersOf } from './doc.ts';
import { tx } from '../i18n.ts';

export type ChangeKind = 'changed' | 'added' | 'removed' | 'moved';

export interface PresetChange {
  kind: ChangeKind;
  /** Caminho por Id: "Tiers[<id>].Songs[<id>].SongTuple.Source". */
  path: string;
  label: string;
  before?: JsonValue;
  after?: JsonValue;
}

function same(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  return JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) ===
    JSON.stringify(b, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
}

function diffFields(
  a: JsonObject,
  b: JsonObject,
  base: string,
  label: string,
  skip: ReadonlySet<string>,
  out: PresetChange[],
): void {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (skip.has(k)) continue;
    const av = a[k];
    const bv = b[k];
    if (isJsonObject(av) && isJsonObject(bv)) {
      diffFields(av, bv, `${base}.${k}`, label, new Set(), out);
      continue;
    }
    if (!same(av, bv)) {
      const change: PresetChange = { kind: av === undefined ? 'added' : bv === undefined ? 'removed' : 'changed', path: `${base}.${k}`, label };
      if (av !== undefined) change.before = av;
      if (bv !== undefined) change.after = bv;
      out.push(change);
    }
  }
}

export function diffPresets(a: JsonObject, b: JsonObject): PresetChange[] {
  const out: PresetChange[] = [];
  diffFields(a, b, '', 'Campanha', new Set(['Tiers']), out);
  out.forEach((c) => (c.path = c.path.replace(/^\./, '')));

  const ta = tiersOf(a);
  const tb = tiersOf(b);
  const tbById = new Map(tb.map((t, i) => [String(t['Id']), { t, i }]));
  const taIds = new Set(ta.map((t) => String(t['Id'])));

  ta.forEach((tierA) => {
    const id = String(tierA['Id']);
    const name = str(tierA, 'Name') ?? id;
    const match = tbById.get(id);
    if (!match) {
      out.push({ kind: 'removed', path: `Tiers[${id}]`, label: name, before: tierA });
      return;
    }
    diffFields(tierA, match.t, `Tiers[${id}]`, name, new Set(['Songs']), out);
  });
  const commonTiers = ta.map((t) => String(t['Id'])).filter((id) => tbById.has(id));
  const commonTiersB = tb.map((t) => String(t['Id'])).filter((id) => taIds.has(id));
  if (commonTiers.join() !== commonTiersB.join()) {
    out.push({ kind: 'moved', path: 'Tiers', label: tx('Ordem dos capítulos', 'Chapter order'), before: commonTiers, after: commonTiersB });
  }
  tb.forEach((tierB) => {
    const id = String(tierB['Id']);
    if (!taIds.has(id)) out.push({ kind: 'added', path: `Tiers[${id}]`, label: str(tierB, 'Name') ?? id, after: tierB });
  });

  // Músicas pareadas por Id em toda a campanha (detecta movimento entre capítulos).
  const songsA = new Map<string, { song: JsonObject; tierId: string; index: number }>();
  const songsB = new Map<string, { song: JsonObject; tierId: string; index: number }>();
  for (const [tiers, map] of [[ta, songsA], [tb, songsB]] as const) {
    for (const t of tiers) songsOf(t).forEach((s, index) => map.set(String(s['Id']), { song: s, tierId: String(t['Id']), index }));
  }
  for (const [id, sa] of songsA) {
    const label = songDisplayName(sa.song);
    const sb = songsB.get(id);
    if (!sb) {
      out.push({ kind: 'removed', path: `Tiers[${sa.tierId}].Songs[${id}]`, label, before: sa.song });
      continue;
    }
    if (sb.tierId !== sa.tierId) {
      out.push({ kind: 'moved', path: `Songs[${id}]`, label, before: sa.tierId, after: sb.tierId });
    }
    diffFields(sa.song, sb.song, `Tiers[${sb.tierId}].Songs[${id}]`, label, new Set(), out);
  }
  for (const [id, sb] of songsB) {
    if (!songsA.has(id)) out.push({ kind: 'added', path: `Tiers[${sb.tierId}].Songs[${id}]`, label: songDisplayName(sb.song), after: sb.song });
  }
  // Reordenação dentro do mesmo capítulo: compara a ordem relativa das músicas em comum.
  for (const tierB of tb) {
    const tierId = String(tierB['Id']);
    const tierA = ta.find((t) => String(t['Id']) === tierId);
    if (!tierA) continue;
    const idsB = songsOf(tierB).map((s) => String(s['Id']));
    const common = new Set(songsOf(tierA).map((s) => String(s['Id'])).filter((id) => idsB.includes(id)));
    const orderA = songsOf(tierA).map((s) => String(s['Id'])).filter((id) => common.has(id));
    const orderB = idsB.filter((id) => common.has(id));
    if (orderA.join() !== orderB.join()) {
      out.push({ kind: 'moved', path: `Tiers[${tierId}].Songs`, label: str(tierB, 'Name') ?? tierId, before: orderA, after: orderB });
    }
  }
  return out;
}
