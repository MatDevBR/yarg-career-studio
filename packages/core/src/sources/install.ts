/** Regras puras da instalação: de onde se pode baixar e com que nome o arquivo entra na pasta. */
import { stripRichTextTags } from '../scan/richtext.ts';
import type { RemoteChart } from './types.ts';

/**
 * Downloads permitidos: só o host oficial de arquivos do Encore, no formato documentado
 * `https://files.enchor.us/<md5>.sng` ou `<md5>_novideo.sng`. Nada de outros hosts nem caminhos.
 */
export function isAllowedChartDownload(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  // Só a forma canônica: "/../x.sng" e afins seriam normalizados pelo parser, então são recusados.
  return u.href === url && u.protocol === 'https:' && u.host === 'files.enchor.us' && !u.username && !u.password && !u.search && !u.hash && /^\/[a-f0-9]{32}(_novideo)?\.sng$/.test(u.pathname);
}

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/** Trecho seguro para nome de arquivo no Windows (sem rich text, sem caracteres proibidos). */
export function safeNamePart(s: string, max = 60): string {
  let t = stripRichTextTags(s)
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > max) t = t.slice(0, max).trim();
  t = t.replace(/[. ]+$/, '');
  return RESERVED.test(t) ? `_${t}` : t;
}

/**
 * Nome da subpasta de uma campanha dentro do destino (um único segmento, seguro no Windows).
 * Vazio quando não sobra nada utilizável (aí as charts vão direto para a pasta de destino).
 */
export function campaignFolderName(name: string): string {
  const t = safeNamePart(name ?? '', 80);
  return /^\.*$/.test(t) ? '' : t;
}

/**
 * `Artista - Título [charter] (encore-<chartId>).sng`, com no máximo ~180 caracteres.
 * O sufixo com o chartId evita colisão entre versões diferentes da mesma música.
 */
export function installFileName(chart: Pick<RemoteChart, 'provider' | 'chartId' | 'artist' | 'title' | 'charter'>, copy = 1): string {
  const artist = safeNamePart(chart.artist ?? '');
  const title = safeNamePart(chart.title ?? '', 70) || 'chart';
  const charter = safeNamePart(chart.charter ?? '', 30);
  const base = [artist, title].filter(Boolean).join(' - ');
  const tag = charter ? ` [${charter}]` : '';
  const id = ` (${chart.provider}-${chart.chartId})`;
  const n = copy > 1 ? ` (${copy})` : '';
  return `${base}${tag}${id}${n}.sng`;
}
