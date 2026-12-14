/**
 * Valida templates do Game Careers sem abrir o app:
 *   npm run catalog:check                      → todos os arquivos de catalog/games
 *   npm run catalog:check -- caminho/a.json …  → só os arquivos indicados (ex.: um template seu)
 *
 * Para cada arquivo: valida o formato (as mesmas regras do app) e, para cada carreira, monta a
 * campanha com uma biblioteca fictícia que tem todas as músicas, conferindo que todos os tiers
 * podem ser liberados no YARG. Jogos com DLC também são montados com todos os pacotes, nas duas
 * regras de desbloqueio. Não usa rede nem a biblioteca real.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { analyzeProgression } from '../packages/core/src/career/progression.ts';
import { buildCampaignFromGameCareer, planGameCareer, type SongChoice } from '../packages/core/src/catalog/build.ts';
import { dlcTemplateTiers, parseGameTemplate } from '../packages/core/src/catalog/template.ts';

const ROOT = resolve(import.meta.dirname, '..');
const CATALOG = join(ROOT, 'catalog', 'games');

function jsonFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? jsonFiles(join(dir, d.name)) : d.name.endsWith('.json') ? [join(dir, d.name)] : []));
}

const args = process.argv.slice(2);
const files = args.length ? args.flatMap((a) => (statSync(a).isDirectory() ? jsonFiles(resolve(a)) : [resolve(a)])) : jsonFiles(CATALOG);
let failed = 0;
const ids = new Map<string, string>();

for (const file of files) {
  const name = relative(ROOT, file) || file;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    failed++;
    console.log(`✗ ${name}\n    JSON inválido: ${err instanceof Error ? err.message : String(err)}`);
    continue;
  }
  const { template, issues } = parseGameTemplate(raw);
  if (!template) {
    failed++;
    console.log(`✗ ${name}`);
    for (const i of issues) console.log(`    ${i.path}: ${i.message}`);
    continue;
  }
  const problems: string[] = [];
  if (ids.has(template.id)) problems.push(`id "${template.id}" repetido (também em ${ids.get(template.id)})`);
  ids.set(template.id, name);
  if (/\.(png|jpe?g|webp|gif|mp3|ogg|opus|mid|chart|sng)\b|data:image|base64/i.test(JSON.stringify(raw))) problems.push('o template parece referenciar arquivos de mídia (templates não incluem músicas, charts nem imagens)');

  const summary: string[] = [];
  for (const career of template.careers) {
    const choices = new Map<string, SongChoice | null>();
    for (const t of [...career.tiers, ...dlcTemplateTiers(template.dlc)]) {
      for (const s of t.songs) {
        choices.set(s.id, {
          chartKey: `check:${s.id}`,
          title: s.title,
          artist: s.artist,
          identity: { Identifier: 'SongTuple', SongTuple: { Artist: s.artist, Title: s.title, Source: 'catalog-check', Charter: 'catalog-check' } },
          fit: 'yes',
          kind: 'exact',
        });
      }
    }
    try {
      const plan = planGameCareer({ template, careerId: career.id, instrument: 'any', mode: 'faithful', choices });
      if (plan.blockers.length) throw new Error(plan.blockers.map((b) => b.message).join('; '));
      const doc = buildCampaignFromGameCareer(plan);
      if (!analyzeProgression(doc.raw).allReachable) throw new Error('há tiers que não podem ser liberados');
      if (template.dlc) {
        const packIds = new Set(template.dlc.packs.map((p) => p.id));
        for (const unlock of ['start', 'after-main'] as const) {
          const withDlc = planGameCareer({ template, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds, unlock } });
          if (withDlc.blockers.length) throw new Error(`DLC (${unlock}): ${withDlc.blockers.map((b) => b.message).join('; ')}`);
          const dlcDoc = buildCampaignFromGameCareer(withDlc);
          if (!analyzeProgression(dlcDoc.raw).allReachable) throw new Error(`DLC (${unlock}): há tiers que não podem ser liberados`);
        }
      }
      const songs = career.tiers.reduce((n, t) => n + t.songs.length, 0);
      const required = career.tiers.reduce((n, t) => n + t.songs.filter((s) => s.required).length, 0);
      summary.push(`${career.id}: ${career.tiers.length} tiers, ${songs} músicas (${required} obrigatórias), ${career.unlock}, ${career.structure}`);
    } catch (err) {
      problems.push(`carreira ${career.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (template.dlc) {
    const chapters = dlcTemplateTiers(template.dlc);
    summary.push(`DLC: ${template.dlc.packs.length} pacotes, ${chapters.reduce((n, t) => n + t.songs.length, 0)} músicas em ${chapters.length} capítulo(s) (${chapters.map((t) => t.name).join(', ')})`);
  }
  if (problems.length) {
    failed++;
    console.log(`✗ ${name}`);
    for (const p of problems) console.log(`    ${p}`);
    continue;
  }
  console.log(`✓ ${name} — ${template.game.title} (rev. ${template.revision}; ${template.sources.length} fonte(s); ${template.unverified.length} lacuna(s) documentada(s))`);
  for (const s of summary) console.log(`    ${s}`);
}

console.log(`\n${files.length - failed}/${files.length} template(s) válido(s).`);
process.exit(failed ? 1 : 0);
