// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/**
 * Rich text como no YARG.Core (Utility/RichTextUtils.cs @ 0ddc666).
 *  - ReplaceColorNames: `<color=nome>` (ou `<color="nome">`) → `<color=#rrggbb>`; sensível a caixa.
 *    Aplicado aos valores de song.ini/.sng — é o texto que o jogo compara na SongTuple.
 *  - StripRichTextTags: remove marcações conhecidas — é o texto do export songs.json.
 */

const COLOR_TO_HEX: [string, string][] = [
  ['aqua', '<color=#00ffff>'],
  ['black', '<color=#000000>'],
  ['blue', '<color=#0000ff>'],
  ['brown', '<color=#a52a2a>'],
  ['cyan', '<color=#00ffff>'],
  ['darkblue', '<color=#0000a0>'],
  ['fuchsia', '<color=#ff00ff>'],
  ['green', '<color=#008000>'],
  ['grey', '<color=#808080>'],
  ['lightblue', '<color=#add8e6>'],
  ['lime', '<color=#00ff00>'],
  ['magenta', '<color=#ff00ff>'],
  ['maroon', '<color=#800000>'],
  ['navy', '<color=#000080>'],
  ['olive', '<color=#808000>'],
  ['orange', '<color=#ffa500>'],
  ['purple', '<color=#800080>'],
  ['red', '<color=#ff0000>'],
  ['silver', '<color=#c0c0c0>'],
  ['teal', '<color=#008080>'],
  ['white', '<color=#ffffff>'],
  ['yellow', '<color=#ffff00>'],
];

function bounds(text: string, position: number): { open: number; close: number } | null {
  const open = text.indexOf('<', position);
  if (open < 0) return null;
  const close = text.indexOf('>', open);
  return close < 0 ? null : { open, close };
}

function trimOnce(s: string, ch: string): string {
  let out = s;
  if (out.startsWith(ch)) out = out.slice(1);
  if (out.endsWith(ch)) out = out.slice(0, -1);
  return out;
}

export function replaceColorNames(text: string): string {
  let out = '';
  let position = 0;
  while (position < text.length) {
    const b = bounds(text, position);
    if (!b) {
      if (position === 0) return text;
      out += text.slice(position);
      break;
    }
    const tag = text.slice(b.open + 1, b.close);
    let replaced = false;
    if (tag.startsWith('color=')) {
      const name = trimOnce(tag.slice(6), '"');
      const hit = COLOR_TO_HEX.find(([n]) => n === name);
      if (hit) {
        out += text.slice(position, b.open) + hit[1];
        replaced = true;
      }
    }
    if (!replaced) out += text.slice(position, b.close + 1);
    position = b.close + 1;
  }
  return out;
}

const STRIP_TAGS = [
  'align', 'allcaps', 'alpha', 'b', 'br', 'color', 'cspace', 'font', 'font-weight', 'gradient', 'i', 'indent',
  'line-height', 'line-indent', 'link', 'lowercase', 'margin', 'mark', 'mspace', 'noparse', 'nobr', 'page', 'pos', 'rotate',
  'size', 'smallcaps', 'space', 'sprite', 's', 'style', 'sub', 'sup', 'u', 'uppercase', 'voffset', 'width',
];
const STRIP_PREFIXES = STRIP_TAGS.flatMap((t) => [`<${t}=`, `<${t}>`, `</${t}>`]);

export function stripRichTextTags(text: string): string {
  let out = '';
  let position = 0;
  while (position < text.length) {
    const b = bounds(text, position);
    if (!b) {
      if (position === 0) return text;
      out += text.slice(position);
      break;
    }
    const tag = text.slice(b.open, b.close + 1);
    const strip = STRIP_PREFIXES.some((p) => tag.startsWith(p));
    out += strip ? text.slice(position, b.open) : text.slice(position, b.close + 1);
    position = b.close + 1;
  }
  return out;
}
