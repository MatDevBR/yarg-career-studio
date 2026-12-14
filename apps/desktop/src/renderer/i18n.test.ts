/**
 * Guarda da tradução: nenhum texto em português pode ficar fora de tx('pt', 'en') nas telas.
 * Remove comentários e o conteúdo das chamadas tx(...) e procura palavras/acentos do português
 * no que sobra (literais de string e texto de JSX).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, 'src');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith('.test.ts') && e.name !== 'i18n.ts' ? [p] : [];
  });
}

/** Troca comentários e chamadas tx(...) por espaços, preservando as quebras de linha. */
function strip(src: string): string {
  let out = '';
  let i = 0;
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  // Avança sobre um literal de string/template a partir de src[i] (aspas de abertura).
  const skipString = (start: number): number => {
    const q = src[start]!;
    let j = start + 1;
    while (j < src.length && src[j] !== q) j += src[j] === '\\' ? 2 : 1;
    return j + 1;
  };
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      const end = src.indexOf('\n', i);
      i = end < 0 ? src.length : end;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2) + 2;
      out += blank(src.slice(i, end));
      i = end;
      continue;
    }
    if (/\btx\($/.test(src.slice(Math.max(0, i - 3), i + 1)) && c === '(') {
      // Dentro de tx(...): pula até o parêntese que fecha, respeitando strings.
      let depth = 1;
      let j = i + 1;
      while (j < src.length && depth > 0) {
        const d = src[j]!;
        if (d === "'" || d === '"' || d === '`') {
          j = skipString(j);
          continue;
        }
        if (d === '(') depth++;
        else if (d === ')') depth--;
        j++;
      }
      out += '(' + blank(src.slice(i + 1, j - 1)) + ')';
      i = j;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const end = skipString(i);
      out += src.slice(i, end);
      i = end;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const PT = /[áéíóúâêôãõçÁÉÍÓÚÂÊÔÃÕÇ]|(?<!\.)\b(não|você|para|com|sem|uma|músicas?|capítulos?|campanhas?|arquivo|pasta|chave|Salvar|Cancelar|Remover|Adicionar|Criar|Copiar|Voltar|Carregando|Buscar|Escolha|Importe)\b/;
// Textos que são iguais nas duas línguas (nomes próprios) ou não são interface.
const ALLOWED = [/^Português \(Brasil\)$/, /^Idioma \/ Language$/];

describe('interface sem português fora de tx()', () => {
  it('todos os textos visíveis passam por tx()', () => {
    const leaks: string[] = [];
    for (const f of files(ROOT)) {
      const lines = strip(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).split('\n');
      lines.forEach((line, idx) => {
        const texts = [
          ...[...line.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]!),
          ...[...line.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]!.trim()),
          // Texto de JSX numa linha própria (sem tags na linha).
          ...(/^\s*[A-Za-zÀ-ú][^<>{}=;()]*$/.test(line) ? [line.trim()] : []),
        ].filter((t) => PT.test(t) && !ALLOWED.some((a) => a.test(t)));
        for (const t of texts) leaks.push(`${relative(ROOT, f)}:${idx + 1}: ${t}`);
      });
    }
    expect(leaks).toEqual([]);
  });

  it('o verificador encontra texto esquecido', () => {
    const sample = strip("const a = tx('Olá', 'Hello');\n// comentário em português\nconst b = 'Não traduzido';\n<b>Cancelar</b>");
    expect(sample).not.toContain('Olá');
    expect(sample).not.toContain('comentário');
    expect(sample).toContain('Não traduzido');
    expect(sample).toContain('Cancelar');
  });
});
