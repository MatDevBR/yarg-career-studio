/**
 * songs.dta (Rock Band / CON), reproduzindo YARG.Core @ 0ddc666
 * (IO/DTA/DTAEntry.LoadData + Song/Entries/RBCON/SongEntry.RBCON.ParseDTA):
 *  - name/artist/author: texto bruto decodificado com a `encoding` da entrada (latin1 | utf8;
 *    sem tag: UTF-8 estrito com fallback Latin-1), depois "\q" → '"'.
 *  - Sem `author`: comentário ";Song authored by X" define o Charter.
 *  - game_origin: "#ifdef CUSTOMSOURCE x" → x; outro #ifdef → "customs"; senão o valor.
 *    ugc/ugc_plus → "customs", exceto se o nó começa com "UGC_" (caixa ignorada).
 *  - song_id → ShortName (texto). Sem game_origin → "Unknown Source".
 */
import { DEFAULT_ARTIST, DEFAULT_CHARTER, DEFAULT_NAME, DEFAULT_SOURCE, type ScannedMetadata } from './ini.ts';
import { decodeLatin1, decodeUtf8OrLatin1 } from './text.ts';

type Token = { kind: 'atom' | 'string' | 'symbol' | 'brace' | 'comment'; text: string };
type Node = { kind: 'node'; items: (Node | Token)[] };

/** Tokeniza preservando bytes (texto em Latin-1 = 1 char por byte). */
function tokenizeToTree(src: string): Node[] {
  const top: Node[] = [];
  const stack: Node[] = [];
  let i = 0;
  const push = (t: Node | Token) => {
    const cur = stack[stack.length - 1];
    if (cur) cur.items.push(t);
    else if (t.kind === 'node') top.push(t);
  };
  while (i < src.length) {
    const c = src[i]!;
    if (c === '(') {
      const n: Node = { kind: 'node', items: [] };
      push(n);
      stack.push(n);
      i++;
    } else if (c === ')') {
      stack.pop();
      i++;
    } else if (c === ';') {
      let j = src.indexOf('\n', i);
      if (j < 0) j = src.length;
      push({ kind: 'comment', text: src.slice(i + 1, j).replace(/\r$/, '') });
      i = j;
    } else if (c === '"' || c === "'") {
      let j = src.indexOf(c, i + 1);
      if (j < 0) j = src.length;
      push({ kind: c === '"' ? 'string' : 'symbol', text: src.slice(i + 1, j) });
      i = j + 1;
    } else if (c === '{') {
      let depth = 0;
      let j = i;
      for (; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) break;
      }
      push({ kind: 'brace', text: src.slice(i + 1, j) });
      i = j + 1;
    } else if (c <= ' ') {
      i++;
    } else {
      let j = i;
      while (j < src.length && src[j]! > ' ' && src[j] !== ')' && src[j] !== '(') j++;
      push({ kind: 'atom', text: src.slice(i, j) });
      i = j;
    }
  }
  return top;
}

const isToken = (x: Node | Token | undefined): x is Token => x !== undefined && x.kind !== 'node';

function bytesOf(latin1Text: string): Uint8Array {
  const out = new Uint8Array(latin1Text.length);
  for (let i = 0; i < latin1Text.length; i++) out[i] = latin1Text.charCodeAt(i) & 0xff;
  return out;
}

function collectComments(node: Node, out: string[]): void {
  for (const it of node.items) {
    if (it.kind === 'comment') out.push(it.text);
    else if (it.kind === 'node') collectComments(it, out);
  }
}

export interface DtaSong extends ScannedMetadata {
  nodeName: string;
}

export function parseSongsDta(bytes: Uint8Array): DtaSong[] {
  const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const src = decodeLatin1(hasBom ? bytes.subarray(3) : bytes);
  const out: DtaSong[] = [];
  for (const node of tokenizeToTree(src)) {
    const head = node.items[0];
    if (!isToken(head) || head.kind === 'comment') continue;
    const nodeName = head.text;
    let name: Uint8Array | null = null;
    let artist: Uint8Array | null = null;
    let author: Uint8Array | null = null;
    let source: string | null = null;
    let songId: string | null = null;
    let encoding: 'latin1' | 'utf8' | null = null;
    for (const child of node.items.slice(1)) {
      if (child.kind !== 'node') continue;
      const key = child.items[0];
      if (!isToken(key)) continue;
      const vals = child.items.slice(1).filter(isToken).filter((t) => t.kind !== 'comment');
      const first = vals[0];
      if (!first) continue;
      const asUtf8 = (t: Token) => decodeUtf8OrLatin1(bytesOf(t.text));
      switch (key.text) {
        case 'name':
          name = bytesOf(first.text);
          break;
        case 'artist':
          artist = bytesOf(first.text);
          break;
        case 'author':
          author = bytesOf(first.text);
          break;
        case 'song_id':
          songId = asUtf8(first);
          break;
        case 'encoding': {
          const e = asUtf8(first).toLowerCase();
          encoding = e === 'latin1' ? 'latin1' : e === 'utf8' || e === 'utf-8' ? 'utf8' : encoding;
          break;
        }
        case 'game_origin': {
          const s = asUtf8(first);
          if (s === '#ifdef') {
            const cond = vals[1] ? asUtf8(vals[1]) : '';
            source = cond === 'CUSTOMSOURCE' && vals[2] ? asUtf8(vals[2]) : 'customs';
          } else source = s;
          break;
        }
      }
    }
    if (!author) {
      const comments: string[] = [];
      collectComments(node, comments);
      const legacy = comments.find((c) => c.startsWith('Song authored by '));
      if (legacy !== undefined) author = bytesOf(legacy.slice('Song authored by '.length));
    }
    const decode = (b: Uint8Array) => (encoding === 'latin1' ? decodeLatin1(b) : decodeUtf8OrLatin1(b)).replace(/\\q/g, '"');
    let mappedSource = DEFAULT_SOURCE;
    if (source !== null) {
      const isUgc = source === 'ugc' || source === 'ugc_plus';
      mappedSource = !nodeName.toUpperCase().startsWith('UGC_') && isUgc ? 'customs' : source;
    }
    const song: DtaSong = {
      nodeName,
      name: name ? decode(name) : DEFAULT_NAME,
      artist: artist ? decode(artist) : DEFAULT_ARTIST,
      charter: author ? decode(author) : DEFAULT_CHARTER,
      source: mappedSource,
      ...(songId !== null ? { songId } : {}),
    };
    if (source === 'beatles') song.uncertain = 'Origem "beatles": o YARG reescreve o artista.';
    if (song.name.length === 0) continue;
    out.push(song);
  }
  return out;
}
