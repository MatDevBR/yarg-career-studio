#!/usr/bin/env node
/**
 * ycs — ferramenta de linha de comando do YARG Career Studio (Fase 1: verificação/exportação).
 * Não escreve nas pastas do YARG. Uso: npm run ycs -- <comando> [opções]
 */
import { basename } from 'node:path';
import {
  analyzeProgression,
  allSongs,
  decodeChartsAvailable,
  diffPresets,
  duplicateAsNewCampaign,
  exportReadiness,
  extractReferences,
  importSongsJson,
  installedCareerFileName,
  proposeSourceFixes,
  readPresetFile,
  resolveCampaign,
  setCampaignFields,
  str,
  tiersOf,
  validatePreset,
  writePresetZip,
  type ConfirmedReference,
  type LibrarySnapshot,
  type PresetPackage,
  type ValidationIssue,
} from '@ycs/core';
import { readBytes, writeFileAtomic } from '@ycs/host';
import { createHash } from 'node:crypto';

interface Args {
  positional: string[];
  flags: Map<string, string[]>;
}

function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split('=', 2) as [string, string | undefined];
      const next = argv[i + 1];
      const value = inline ?? (next !== undefined && !next.startsWith('--') ? (i++, next) : 'true');
      flags.set(k, [...(flags.get(k) ?? []), value]);
    } else positional.push(a);
  }
  return { positional, flags };
}

const flag = (args: Args, k: string) => args.flags.get(k)?.at(-1);
const flagList = (args: Args, k: string) => (args.flags.get(k) ?? []).flatMap((v) => v.split(','));
const has = (args: Args, k: string) => args.flags.has(k);

async function loadPackage(path: string): Promise<PresetPackage> {
  return readPresetFile(await readBytes(path), basename(path));
}

async function loadRefs(paths: string[]): Promise<ConfirmedReference[]> {
  const refs: ConfirmedReference[] = [];
  for (const p of paths) {
    const bytes = await readBytes(p);
    const pkg = readPresetFile(bytes, basename(p));
    refs.push(
      ...extractReferences(pkg.doc, {
        kind: 'user-confirmed-in-game',
        file: basename(p),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        note: 'Informado via --refs; confirme que a campanha foi reconhecida no jogo.',
      }),
    );
  }
  return refs;
}

async function loadLibrary(path: string | undefined): Promise<LibrarySnapshot | null> {
  return path ? importSongsJson(await readBytes(path)) : null;
}

function printIssues(issues: ValidationIssue[], showInfo: boolean) {
  const icon = { error: '✖', warning: '⚠', info: 'ℹ' } as const;
  for (const i of issues) {
    if (i.severity === 'info' && !showInfo) continue;
    console.log(`  ${icon[i.severity]} [${i.code}] ${i.message}`);
  }
}

function summary(pkg: PresetPackage) {
  const raw = pkg.doc.raw;
  console.log(`${str(raw, 'Title') ?? '(sem título)'}`);
  console.log(`  Name: ${str(raw, 'Name')}  Id: ${str(raw, 'Id')}  Type: ${str(raw, 'Type')}  Version: ${raw['Version']}`);
  console.log(`  Arquivo instalado esperado: custom/careers/${installedCareerFileName(str(raw, 'Name') ?? '', str(raw, 'Id') ?? '')}`);
  console.log(`  Contêiner: ${pkg.container}${pkg.otherEntries.length ? `  mídias: ${pkg.otherEntries.map((e) => e.name).join(', ')}` : ''}`);
  console.log(`  Formato: EOL=${pkg.doc.format.eol === '\r\n' ? 'CRLF' : 'LF'} BOM=${pkg.doc.format.bom} canônico=${pkg.doc.format.canonical}`);
  const prog = analyzeProgression(raw);
  console.log(`  ${tiersOf(raw).length} capítulos, ${prog.totalSongs} músicas, ${prog.totalNominalStars} estrelas nominais`);
  for (const t of prog.tiers) {
    const tier = tiersOf(raw)[t.index]!;
    console.log(
      `   ${String(t.index + 1).padStart(2)}. ${t.name.padEnd(40)} ${String(t.songCount).padStart(3)} faixas  ${t.unlockType ?? '?'} ${String(t.criteria ?? '?').padStart(4)}` +
        `  ${str(tier, 'VenueSize') ?? '?'}${t.isBonus ? '  [bônus]' : ''}${t.unlockStep === null ? '  INALCANÇÁVEL' : ''}`,
    );
  }
}

async function cmdInspect(args: Args): Promise<number> {
  const pkg = await loadPackage(args.positional[0]!);
  summary(pkg);
  const report = validatePreset(pkg);
  console.log(`Validação (${report.profile}): ${report.errorCount} erro(s), ${report.warningCount} aviso(s)`);
  printIssues(report.issues, has(args, 'verbose'));
  return report.ok ? 0 : 1;
}

async function cmdResolve(args: Args): Promise<number> {
  const pkg = await loadPackage(args.positional[0]!);
  const library = await loadLibrary(flag(args, 'library'));
  const refs = await loadRefs(flagList(args, 'refs'));
  const res = resolveCampaign(pkg.doc, library, refs);
  const counts = new Map<string, number>();
  for (const r of res) {
    counts.set(r.state, (counts.get(r.state) ?? 0) + 1);
    if (r.state !== 'resolved' || has(args, 'verbose')) {
      console.log(`  [${r.state}] T${r.tierIndex + 1}.${r.songIndex + 1} ${r.label} (${r.identifier}) — ${r.reasons.join(' ')}`);
    }
  }
  console.log(`Resolução: ${[...counts].map(([k, v]) => `${k}=${v}`).join('  ')} (de ${res.length})`);
  if (refs.length) {
    const { proposals, conflicts } = proposeSourceFixes(pkg.doc, refs);
    for (const p of proposals) console.log(`  proposta: ${p.label}: Source ${p.from} → ${p.to} (${p.reference.provenance.file})`);
    for (const c of conflicts) console.log(`  conflito: ${c}`);
  }
  return res.some((r) => r.state === 'unresolved' || r.state === 'ambiguous') ? 1 : 0;
}

async function cmdLibrary(args: Args): Promise<number> {
  const lib = (await loadLibrary(args.positional[0]))!;
  const s = lib.stats;
  console.log(`Biblioteca: ${s.entries} charts, ${s.distinctArtistTitle} pares artista+título, ${s.distinctArtists} artistas, conID em ${s.withConId}`);
  console.log(`  Campos ausentes: ${Object.entries(s.missing).map(([k, v]) => `${k}=${v}`).join(' ') || 'nenhum'}`);
  console.log(`  Grupos com mais de um chart: ${s.duplicateGroups.length}`);
  const q = flag(args, 'artist');
  if (q) {
    for (const e of lib.entries.filter((x) => x.artist.toLowerCase() === q.toLowerCase())) {
      const charts = decodeChartsAvailable(e.chartsAvailable)?.map((c) => `${c.instrument}${c.difficulties ? `(${c.difficulties.map((d) => d[0]).join('')})` : ''}`).join(' ');
      console.log(`   ${e.name.padEnd(36)} ${String(e.charter).padEnd(28)} ${charts ?? '?'}`);
    }
  }
  for (const i of lib.issues) console.log(`  ⚠ ${i.message}`);
  return 0;
}

async function cmdDiff(args: Args): Promise<number> {
  const [a, b] = await Promise.all([loadPackage(args.positional[0]!), loadPackage(args.positional[1]!)]);
  const changes = diffPresets(a.doc.raw, b.doc.raw);
  for (const c of changes) {
    const fmt = (v: unknown) => (typeof v === 'object' ? '{…}' : JSON.stringify(v));
    console.log(`  ${c.kind.padEnd(7)} ${c.label} :: ${c.path}  ${c.before !== undefined ? fmt(c.before) : ''} → ${c.after !== undefined ? fmt(c.after) : ''}`);
  }
  console.log(`${changes.length} diferença(s).`);
  return 0;
}

async function cmdExport(args: Args): Promise<number> {
  const input = args.positional[0]!;
  const out = flag(args, 'out');
  if (!out || !out.toLowerCase().endsWith('.preset')) throw new Error('Informe --out <arquivo.preset>.');
  let pkg = await loadPackage(input);
  if (has(args, 'new-ids')) {
    const name = flag(args, 'name');
    pkg = { ...pkg, doc: duplicateAsNewCampaign(pkg.doc, name ? { Name: name, Title: name } : {}) };
  } else if (flag(args, 'name')) {
    pkg = { ...pkg, doc: setCampaignFields(pkg.doc, { Name: flag(args, 'name')!, Title: flag(args, 'name')! }) };
  }
  const media = new Map<string, Uint8Array>();
  const bg = flag(args, 'background');
  if (bg) {
    const name = str(pkg.doc.raw, 'BackgroundImageName') ?? 'background.png';
    media.set(name, await readBytes(bg));
    if (!str(pkg.doc.raw, 'BackgroundImageName')) pkg = { ...pkg, doc: setCampaignFields(pkg.doc, { BackgroundImageName: name }) };
  }
  // O LF do export é o formato observado no .preset real.
  pkg = { ...pkg, container: 'zip' };
  const bytes = writePresetZip(pkg, { media });
  const check = readPresetFile(bytes, 'check.preset');
  const report = validatePreset(check);
  const library = await loadLibrary(flag(args, 'library'));
  const refs = await loadRefs(flagList(args, 'refs'));
  const res = library || refs.length ? resolveCampaign(check.doc, library, refs) : null;
  const ready = exportReadiness(report, res, { allowDraft: has(args, 'draft') });
  for (const w of ready.warnings) console.log(`  ⚠ ${w}`);
  if (!ready.canExport) {
    for (const b of ready.blockers) console.log(`  ✖ ${b}`);
    console.log('Exportação bloqueada. Corrija os itens acima ou use --draft para rascunho (erros estruturais sempre bloqueiam).');
    return 1;
  }
  await writeFileAtomic(out, bytes, { overwrite: has(args, 'force') });
  console.log(`Exportado: ${out} (${bytes.length} bytes, Id ${str(check.doc.raw, 'Id')}, ${allSongs(check.doc.raw).length} músicas)${ready.isDraft ? ' [RASCUNHO]' : ''}`);
  console.log('Compatibilidade in-game só é confirmada após importar no YARG (Settings > Presets > Career Presets > Import).');
  return 0;
}

const HELP = `ycs — YARG Career Studio (Fase 1)

  inspect <arquivo.preset|.json> [--verbose]      resumo, progressão e validação
  resolve <campanha> --library songs.json [--refs a.preset,b.json] [--verbose]
  library <songs.json> [--artist "nome"]          estatísticas da biblioteca
  diff <a> <b>                                     diferenças por Id
  export <campanha> --out x.preset [--new-ids] [--name N] [--background img.png]
         [--library songs.json] [--refs ...] [--draft] [--force]

Nada é escrito nas pastas de dados do YARG.`;

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  switch (cmd) {
    case 'inspect':
    case 'validate':
      return cmdInspect(args);
    case 'resolve':
      return cmdResolve(args);
    case 'library':
      return cmdLibrary(args);
    case 'diff':
      return cmdDiff(args);
    case 'export':
      return cmdExport(args);
    default:
      console.log(HELP);
      return cmd ? 2 : 0;
  }
}

main().then(
  (code) => (process.exitCode = code),
  (err: Error) => {
    console.error(`Erro: ${err.message}`);
    process.exitCode = 1;
  },
);
